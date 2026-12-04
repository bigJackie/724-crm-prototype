import { MSG_TYPE, pushMsg } from './messages.js'
import { repairQuoteCost, repairQuoteCosts, quoteMargin } from './quote-cost.js'
import { defaultQuoteServiceYears, quoteOpportunityBasis, quantityDifferences, quoteLineReady, syncQuoteQuantities } from '../lib/quote/opportunity-basis.js'
import { isQuoteAssignee } from './opportunity-pipeline.js'
import { projectStage } from '../lib/opportunity/pipeline.js'
import { nextId } from './engine.js'
import {OPPORTUNITY_SIGNING, opportunityMainQuote} from './opportunity-transaction.js'
/* 报价单（商机与报价 → 报价单页签）—— 单据本体与状态机。
 *
 * 三条硬规矩（违反会让金额或状态悄悄错）：
 *  1. **金额只由取价引擎算**。saveQuote 对每一行重新取价、重算金额，
 *     前端传来的 lineAmountFen / unitPriceStdFen 一律忽略 ——
 *     前端算一套、后端算一套，两套数一定会在某个版本上打架，且没人知道哪个对。
 *  2. **状态只能经 setQuoteStatus 改**。本文件之外不许出现 `quote.status = ...`；
 *     非法流转一律显式报错并带上「当前状态」，不做「尽量往前推」。
 *  3. **取不到价就抛**（pricing.js 的 Q-1001/Q-1004），绝不兜底成 0 元。
 *     0 元报价单能一路发到客户手里，而错误日志里干干净净 —— 这是最坏的失败方式。
 *
 * 报价单不进 clients、不进 opportunities：客户只落**名称快照**（编码选填 —— 报价发生在商机阶段，
 * 客户档案是赢单才建的，报价必然早于建档），商机只存 opportunityId + oppNo 关联。
 * 独立集合 `quotes`，由 src/mock/index.js 注册落盘。
 */
import { now, clone, paginate, pick, operatorNow, staffOf } from './engine.js'
import {appendRepairFaultDefaults,rollbackCancelledRepairCatalog} from './repair-fault-defaults.js'
import {normalizeRepairFault} from '../lib/quote/repair-catalog.js'
import {quoteVersionChanges,groupQuoteVersionChanges} from '../lib/quote/quote-diff.js'
import { ROLE_LABEL, STAFF, demoStaff, QUOTE_REVIEWER_ROLE } from './constants.js'
import { canCap } from '../permissions.js'
import { getMesCustomer } from './mes-customer.js'
import { getMesWorkOrder, sameWorkOrderCustomer } from './mes-work-order.js'
import { opportunities, leads, customerOwnerMap } from './data.js'
import { opportunityInScope } from './api.js'
import {
  QUOTE_TYPES,
  QUOTE_STATUSES,
  QUOTE_LINE_TYPES,
  QUOTE_SERVICE_LEVELS,
  QUOTE_RATE_AXIS,
  QUOTE_TYPE_LINE_TYPES,
  QUOTE_LINE_TYPE_LEVELS,
  QUOTE_AGE_BANDS,
  QUOTE_DEFAULT_TAX_RATE_BP,
  QUOTE_DEFAULT_COEF,
  QUOTE_POLICY,
  QUOTE_MODELS,
  QUOTE_RATE_MATRIX,
  QUOTE_PRICE_LIST,
  QUOTE_REPAIR_CODES,
  quotes,
  QUOTE_SERVICE_CONTENT,
  QUOTE_INSPECTION_STANDARD,
  QUOTE_OPERATION_LOGS,
  QUOTE_COMPANIES,
} from './quote-data.js'
import { quotePriceDb } from './quote-data.js'
import { priceLine, computeLineAmount, deriveAgeBand, summarizeLines, resolvePriceRow, resolveRepairCodeRow, taxSplit } from '../lib/quote/pricing.js'
import { bpToCoef, pctToBp, toSafeNumber, fenToYuan } from '../lib/quote/money.js'
import { AppError } from '../lib/quote/errors.js'
import { beijingTime } from '../date.js'
import { monthlyBuckets, reportMonth } from '../lib/monthly-report.js'
import { serviceTemplate, inspectionTemplate, validateTemplate, modelPartOf } from '../lib/quote/templates.js'
const priceNow = () => beijingTime(new Date())
const VALID_DAYS_BY_TYPE=Object.freeze({MAINT:365,REPAIR:90})

const QUOTE_CONFIG_SEED = {
  models: clone(QUOTE_MODELS), ageBands: clone(QUOTE_AGE_BANDS), levels: clone(QUOTE_SERVICE_LEVELS),
  rates: clone(QUOTE_RATE_MATRIX), prices: clone(QUOTE_PRICE_LIST), repairs: clone(QUOTE_REPAIR_CODES),
  serviceContent: clone(QUOTE_SERVICE_CONTENT), inspectionStandard: clone(QUOTE_INSPECTION_STANDARD), policy: clone(QUOTE_POLICY), companies: clone(QUOTE_COMPANIES),
}

/* ============================================================
 * 状态机（DDL CHECK 七值与之一一对应）
 *
 *   DRAFT ──issue──> ISSUED ──┬──> ACCEPTED ──> CONTRACTED(终态)
 *     └──delete(仅草稿)      ├──> REJECTED (终态)
 *                            └──> EXPIRED ──> VOID
 *   任意非终态 ──void──> VOID (终态)
 *
 * 终态 = REJECTED / CONTRACTED / VOID：没有出边。
 * 本表是**唯一**的流转依据，页面渲染按钮也读它（不要在前端再写一份 if/else）。
 * ============================================================ */
export const QUOTE_TRANSITIONS = Object.freeze({
  DRAFT: Object.freeze(['ISSUED', 'VOID']),
  ISSUED: Object.freeze(['ACCEPTED', 'REJECTED', 'EXPIRED', 'VOID']),
  ACCEPTED: Object.freeze(['CONTRACTED', 'VOID']),
  EXPIRED: Object.freeze(['VOID']),
  REJECTED: Object.freeze([]),
  CONTRACTED: Object.freeze([]),
  VOID: Object.freeze([]),
})

/** 只有草稿可编辑 / 可删 */
const EDITABLE = 'DRAFT'

/** 折扣系数（百分数）允许区间：50（5 折）–100（原价）—— team-lead 裁决的硬边界 */
const COEF_MIN = 10
const COEF_MAX = 200
const defaultCoefficient = () => Number(QUOTE_POLICY.default_coef) || QUOTE_DEFAULT_COEF

/** 一行明细的折扣（百分数）：不传/空 = 100；转不成数字的交给 priceOneLine 报错 */
function lineCoefficient(raw) {
  const v = raw.coefficient
  return v === undefined || v === null || v === '' ? defaultCoefficient() : Number(v)
}
function allowedLevelsFor(lineType) {
  if (lineType === 'SPARE') return QUOTE_SERVICE_LEVELS.some((x) => x.code === 'SPARE') ? ['SPARE'] : []
  if (lineType === 'MAINT_SERVICE') return QUOTE_SERVICE_LEVELS.filter((x) => x.code !== 'SPARE').map((x) => x.code)
  return []
}

const statusLabelOf = (code) => (QUOTE_STATUSES.find((s) => s.value === code) || {}).label || code
const isQuoteType = (code) => QUOTE_TYPES.some((t) => t.value === code)
const isLineType = (code) => QUOTE_LINE_TYPES.some((t) => t.value === code)

/** 能力缺失：403 + 说清是哪个能力（与 api.js 的 denyCap 同一写法） */
function denyCap(me, cap, label) {
  return {
    code: 403,
    msg: `当前角色（${ROLE_LABEL[me && me.role] || (me && me.role) || '未登录'}）没有「${label}」权限`,
    cap,
  }
}

/**
 * 业务错误 → 统一响应。
 * code 固定 500（与 mock 层其余模块 200/403/500 口径一致，页面只判 code!==200），
 * 但**必须带 bizCode + retryable**：参数/配置类错误不可重试，系统类可重试。
 * 一律 500 而不分类，就是让调用方无法决定「重试还是改输入」。
 */
function fail(err) {
  /* extra 里带结构化定位信息（目前是 lineNo）：页面要标红哪一行，不该靠正则去啃中文 msg */
  const repairPriceError=err.bizCode==='Q-1001'&&err.extra?.priceKind==='REPAIR'
  const message=repairPriceError?`维修报价代码未命中，请检查适用型号、启用状态和生效时间${err.detail?'：'+err.detail:''}`:err.message
  return { code: 500, msg: message, bizCode: err.bizCode, retryable: err.retryable, ...(err.extra || {}) }
}

/** 参数错（Q-1004，不可重试）的简写 */
const invalid = (detail) => fail(new AppError('Q-1004', detail))

/** 金额/系数转安全整数：超 2^53 显式报系统错，不静默丢精度 */
function safeFen(v, field) {
  try {
    return toSafeNumber(v)
  } catch (e) {
    throw new AppError('Q-9999', `${field} 超出安全整数范围：${String(v)}`)
  }
}

/* ============================================================
 * 单号：Q + YYYYMM + 4 位流水，按年月独立计数
 *
 * 流水取「同前缀历史最大值 + 1」，**不是条数 + 1**：
 * 按条数算的话，删掉一张单再建一张就会撞上已存在的单号，
 * 而 quoteNo 是业务主键 —— 撞号后列表、跳转、导出全都会指错单。
 * 流水不回收（删除的单仍参与取最大），与原系统同一口径。
 * ============================================================ */
function nextQuoteNo() {
  const prefix = 'Q' + now().slice(0, 7).replace('-', '')
  const max = quotes.reduce((n, q) => {
    const s = String(q.quoteNo || '')
    if (s.indexOf(prefix) !== 0) return n
    const seq = Number(s.slice(prefix.length))
    return Number.isFinite(seq) ? Math.max(n, seq) : n
  }, 0)
  return prefix + String(max + 1).padStart(4, '0')
}

function todayStr() {
  return now().slice(0, 10)
}

/** 'YYYY-MM-DD' + n 天（用本地日期构造，避免 toISOString 的时区偏移差一天） */
function addDays(dateStr, n) {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const p2 = (x) => String(x).padStart(2, '0')
  return `${dt.getFullYear()}-${p2(dt.getMonth() + 1)}-${p2(dt.getDate())}`
}

/* ============================================================
 * 取价 + 算价（一行）
 *
 * 单位在这里**只换一次**：
 *   coefficient 是百分数（85 = 85 折）→ pctToBp → bpToCoef('0.85') → 进 computeLineAmount
 * 之后全链路都是「分」，直到 DTO 出参才转元（页面自己做）。
 * ============================================================ */
function priceOneLine(raw, lineNo, quoteType, asof, defaultTaxRateBp=QUOTE_DEFAULT_TAX_RATE_BP) {
  const taxRateBp=raw.taxRateBp===undefined?Number(defaultTaxRateBp):Number(raw.taxRateBp)
  if(raw.taxRateBp===null || raw.taxRateBp==='' || !Number.isInteger(taxRateBp) || taxRateBp<0 || taxRateBp>10000)throw new AppError('Q-1004',`第 ${lineNo} 行税率必填，范围 0–100%`,{lineNo})
  const lineType = String(raw.lineType || raw.line_type || '').trim()
  if (!isLineType(lineType)) {
    throw new AppError('Q-1004', `第 ${lineNo} 行 lineType 非法：${JSON.stringify(lineType)}（允许 ${QUOTE_LINE_TYPES.map((t) => t.value).join('/')}）`)
  }
  /* 单据类型与行类型的配对：维修单里不许混维保行，维保单里不许混维修行。
     不拦的话会出现「MAINT 单里挂一条维修价」这种既算不对、也没人能解释的明细。
     配对表在 quote-data.js（页面下拉读同一张表，两边不会分叉）。 */
  const allowed = QUOTE_TYPE_LINE_TYPES[quoteType] || []
  if (allowed.indexOf(lineType) < 0) {
    throw new AppError('Q-1004', `第 ${lineNo} 行：${quoteType} 单只能有 ${allowed.join('/')} 行，收到 ${lineType}`)
  }

  const quantity = Number(raw.quantity)
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new AppError('Q-1004', `第 ${lineNo} 行 quantity 必须是正整数，收到 ${JSON.stringify(raw.quantity)}`)
  }

  /* 系数：不传/空 → 默认 100（原型 default_coef）；脏值直接拒，不静默改成 100。
     范围沿用旧报价原型 10–200：折扣率进入审批流，低于 100% 须填写议价理由；高于 100% 表示上浮。
     （旧版「低于 50% 须外部特批」已由经管审批与按毛利加签取代，不再单独拦截。）
     这两条业务规则在旧原型中可见，报价配置页负责维护默认折扣和上浮快捷档。 */
  const rawCoef = lineCoefficient(raw)
  if (!Number.isFinite(rawCoef) || rawCoef < COEF_MIN || rawCoef > COEF_MAX) {
    throw new AppError('Q-1004', `第 ${lineNo} 行折扣应为 ${COEF_MIN}–${COEF_MAX} 的百分数，100 为原价，收到 ${JSON.stringify(raw.coefficient)}`)
  }
  const discountReason = String(raw.discountReason || raw.coefficient_reason || '').trim()
  if (rawCoef < 100 && discountReason.length < 2) {
    throw new AppError('Q-1004', `第 ${lineNo} 行折扣低于 100%，请填写议价理由（至少 2 个字）`)
  }
  let coefficientBp
  try {
    coefficientBp = pctToBp(rawCoef, `第 ${lineNo} 行 coefficient`)
  } catch (e) {
    throw new AppError('Q-1004', e.message)
  }

  const modelCode = String(raw.modelCode || raw.model_code || '').trim()
  const levelCode = String(raw.levelCode || raw.level_code || '').trim()
  const repairCode = String(raw.repairCode || raw.repair_code || '').trim()

  if (lineType === 'REPAIR_ITEM') {
    if (!repairCode) throw new AppError('Q-1004', `第 ${lineNo} 行是维修项，必须给 repairCode`)
  } else {
    if (!modelCode) throw new AppError('Q-1004', `第 ${lineNo} 行必须给 modelCode`)
    if (!levelCode) throw new AppError('Q-1004', `第 ${lineNo} 行必须给 levelCode（${allowedLevelsFor(lineType).join('/')}）`)
    /* 档位与行类型的配对，和页面下拉读同一张表（QUOTE_LINE_TYPE_LEVELS）：
       备件服务档只能配 SPARE 行，维保行只能配 STANDARD/PRO/MAX。 */
    const okLevels = allowedLevelsFor(lineType)
    if (okLevels.indexOf(levelCode) < 0) {
      throw new AppError('Q-1004', `第 ${lineNo} 行：lineType=${lineType} 的档位只能是 ${okLevels.join('/')}，收到 ${JSON.stringify(levelCode)}`)
    }
  }

  /* 维修行不乘年限、也不需要 service_years；维保/备件行必须有（年限区间由它严格派生） */
  let serviceYears = null
  if (lineType !== 'REPAIR_ITEM') {
    serviceYears = Number(raw.serviceYears === undefined ? raw.service_years : raw.serviceYears)
    if (!Number.isInteger(serviceYears)) {
      throw new AppError('Q-1004', `第 ${lineNo} 行 serviceYears 必须是整数，收到 ${JSON.stringify(serviceYears)}`)
    }
  }

  // ① 取价：命中哪条价格版本由引擎决定，本文件不猜
  let p
  try {
    p = priceLine(quotePriceDb(), { lineType, modelCode, serviceYears, levelCode, repairCode, asof })
  } catch (e) {
    /* 引擎只知道自己「取不到」，它不知道是第几行 —— 行号在这里补上。
       编辑页有 8 行时，一句不带行号的「型号不存在或已停用」等于让人逐行排查。 */
    if (e instanceof AppError) {
      const detail = String(e.detail || e.message || '')
      const prefix = `第 ${lineNo} 行：`
      throw new AppError(e.bizCode, detail.indexOf(prefix) === 0 ? detail : prefix + detail,{...e.extra,lineNo})
    }
    throw e
  }

  // ② 算价：round(标准单价 × 系数, 0) × 年限 × 数量（维修不乘年限）
  const amount = computeLineAmount({
    lineType,
    unitPriceStdFen: p.unit_price_std_fen,
    coef: bpToCoef(coefficientBp),
    serviceYears,
    quantity,
  })

  /* 返回 { line, coefficientBp, meta }：
     · line 是要落库/回显的明细（coefficientBp 不进去：一条明细上同时存「85」和「8500」
       就是同一个概念两种写法，迟早有人改一个忘一个）
     · coefficientBp 是**算价中间量**（万分之一，BigInt），只有 summarize 用
     · meta 是命中的价格行/维修代码行原样，只给试算接口拼「费率来源」文案用，不落库 */
  const tax=taxSplit(amount.amountFen,taxRateBp)
  const line = {
    taxRateBp, taxFen:safeFen(tax.taxAmountFen,'行税额'), amountExclTaxFen:safeFen(tax.amountExclTaxFen,'行未税金额'),
    lineNo,
    lineType,
    modelCode,
    serviceYears,
    levelCode: lineType === 'REPAIR_ITEM' ? '' : levelCode,
    repairCode: lineType === 'REPAIR_ITEM' ? repairCode : '',
    quantity,
    /* coefficient 存**百分数**（85 = 85 折）：业务语言就是「85 折」 */
    coefficient: rawCoef,
    discountReason,
    unitPriceStdFen: safeFen(p.unit_price_std_fen, `第 ${lineNo} 行 unitPriceStdFen`),
    unitPriceFinalFen: safeFen(amount.unitPriceFinalFen, `第 ${lineNo} 行 unitPriceFinalFen`),
    lineAmountFen: safeFen(amount.amountFen, `第 ${lineNo} 行 lineAmountFen`),
    // —— 以下快照字段只为「能定位这条金额是怎么来的」，页面不用渲染 ——
    ageBand: p.age_band || '',
    priceAsOfAt: p.price_asof_at, pricedAt:asof,
    priceSourceType: p.price_source_type,
    priceSourceRefId: p.price_source_ref_id,
    marketPriceSnapshotFen: p.market_price_snapshot_fen == null ? null : safeFen(p.market_price_snapshot_fen, `第 ${lineNo} 行 marketPriceSnapshotFen`),
    rateSnapshotE6: p.rate_snapshot_e6 == null ? null : safeFen(p.rate_snapshot_e6, `第 ${lineNo} 行 rateSnapshotE6`),
    serialNo: String(raw.serialNo || '').trim(),
    ...(raw.repairMode && {repairMode:raw.repairMode}),
    ...(raw.workOrderNo && {workOrderNo:raw.workOrderNo,workOrderSnapshot:clone(raw.workOrderSnapshot)}),
    faultSymptom: p.repair_code_row?.fault_symptom || '',
    repairLeadtime: p.repair_code_row ? [p.repair_code_row.work_days_min,p.repair_code_row.work_days_max].filter(Boolean).join('–') : '',
    modelName: QUOTE_MODELS.find(model => model.model_code === modelCode)?.model_name || modelCode,
    levelName: QUOTE_SERVICE_LEVELS.find(level => level.code === levelCode)?.name || levelCode,
    remark: String(raw.remark || '').trim(),
  }
  line.rateText = rateTextOf(line,{rateRow:p.rate_row})
  return {
    line,
    coefficientBp,
    meta: {
      rateRow: p.rate_row || null,
      repairRow: p.repair_code_row || null,
      priceRow: p.price_row || null,
    },
  }
}

/** 整单金额汇总：summarizeLines 只认 snake_case 存储字段，这里做一次形状转换 */
function summarize(priced, taxRateBp) {
  const norm = priced.map(({ line: l, coefficientBp }) => ({
    line_type: l.lineType,
    unit_price_std_fen: l.unitPriceStdFen,
    service_years: l.serviceYears,
    quantity: l.quantity,
    amount_fen: l.lineAmountFen,
    coefficient_bp: coefficientBp, tax_rate_bp:l.taxRateBp,
  }))
  const sum = summarizeLines(norm, taxRateBp)
  return {
    taxRatesBp:[...new Set(priced.map(({line})=>line.taxRateBp))].sort((a,b)=>a-b),
    amountInclTaxFen: safeFen(sum.amountInclTaxFen, '整单含税合计'),
    amountExclTaxFen: safeFen(sum.amountExclTaxFen, '整单未税合计'),
    taxFen: safeFen(sum.taxAmountFen, '整单税额'),
    // 签发时冻结的两个派生值（对齐 q_quote.standard_amount_total_fen / min_coefficient_bp）
    standardAmountTotalFen: safeFen(sum.standardAmountTotalFen, '折扣前标准合计'),
    minCoefficientBp: sum.minCoefficientBp == null ? null : Number(sum.minCoefficientBp),
    minCoefficientLineNo: priced.find(({coefficientBp}) => Number(coefficientBp) === Number(sum.minCoefficientBp))?.line.lineNo || null,
  }
}

/* ============================================================
 * 状态流转的唯一入口
 * 本文件之外不许出现 `quote.status = ...`。
 * ============================================================ */
function assertTransition(q, to) {
  const from = q.status
  const allow = QUOTE_TRANSITIONS[from] || []
  if (allow.indexOf(to) < 0) {
    // 同状态重复动作单独说一句：提示「不允许流转到已发出」等于没提示
    const why = from === to
      ? `该动作已完成，不能重复执行`
      : `不允许流转到「${statusLabelOf(to)}」（允许：${allow.length ? allow.map(statusLabelOf).join('/') : '无，已是终态'}）`
    throw new AppError('Q-2003', `报价单 ${q.quoteNo} 当前状态「${statusLabelOf(from)}」，${why}`)
  }
}

function setQuoteStatus(q, to, me) {
  assertTransition(q, to)
  q.status = to
  q.updateTime = now()
  q.updateBy = me.userId
  q.updateByName = me.name
  if (to === 'ISSUED') q.issuedAt = q.updateTime
  if (to === 'ACCEPTED') q.acceptedAt = q.updateTime
  if (to === 'CONTRACTED') q.contractedAt = q.updateTime
}

const aliveQuotes = () => quotes.filter((q) => Number(q.deleted) !== 1)

/** 越界统一响应：读与写用同一句文案，前端只需按 403 分类（不必再猜是「不存在」还是「越权」） */
const denyOutOfScope = () => ({ code: 403, msg: '该报价单不在你的数据范围内，如需查看请联系管理员' })

/**
 * 报价单数据范围 —— 与商机/线索/客户同一套思路，判断口径按团队裁定：
 *
 *   销售        ：本人创建  **或**  所属商机的负责人是我（两个条件取并集）
 *   助理        ：本人创建（代录的单归他）
 *   销售负责人  ：本部门（按**创建人**所属部门）
 *   商务 / 超管 ：全部（商务只读，读取范围与只读权限是两件事）
 *   其余        ：不可见（fail-closed）
 *
 * ★ 为什么销售要取并集而不是只看创建人：助理替销售录的单，创建人是助理、商机是销售的。
 *   只看创建人 → 销售看不到自己商机上的单（"我让助理录的单我自己打不开"）。
 * ★ 不挂商机的单只归创建人 —— 这正是"助理代录未挂商机的单只有他可见"的实现，不是副作用。
 * ★ 只用于**查询出口**，绝不用来过滤 quotes 数组：写路径要靠 findQuote 全量定位
 *   （否则越权的单连"拒绝"都拒绝不了，会变成"不存在"），单号流水也要扫全量。
 */
function quoteInScope(q, me) {
  if (!q) return false
  if (!me) return false
  const uid = Number(me.userId)
  if (me.role === QUOTE_REVIEWER_ROLE) {
    if (assignedReviewer(q, me)) return true
    if ((q.approval?.events || []).some(event => Number(event.byId) === uid)) return true
  }
  const opportunity = linkedQuoteOpportunity(q)
  if (opportunity?.service_company_id) return opportunityInScope(opportunity, me)
  if(['SALES','SALES_DIRECTOR'].includes(me.role)&&Number(quoteSalesOwner(q).id)===uid)return true
  switch (me.role) {
    case 'SUPER_ADMIN':
    case 'BOSS':
      return true
    case 'BIZ_MANAGER':
      return opportunityInScope(opportunity, me)
    case 'SALES': {
      if (Number(q.createBy) === uid) return true
      if (!q.opportunityId) return false
      // 内部引用：商机表不裁范围，这里只是读它的负责人
      const opp = opportunities.find((o) => Number(o.oppId) === Number(q.opportunityId))
      return !!opp && Number(opp.owner_user_id) === uid
    }
    case 'ASSISTANT':
      return Number(q.createBy) === uid
    case 'SALES_DIRECTOR': {
      const creator = staffOf(q.createBy)
      return !!creator && String(creator.dept || '') === String(me.dept || '')
    }
    default:
      return false
  }
}
function quoteKey(ref) {
  const text=String(ref || '').trim(), match=text.match(/^(.*)~v([1-9]\d*)$/)
  return {no:match?match[1]:text,revision:match?Number(match[2]):null}
}
function quoteRoot(ref){const key=quoteKey(ref);return quotes.find(q=>q.quoteNo===key.no&&Number(q.deleted)!==1)||null}
function findQuote(ref){const q=quoteRoot(ref),key=quoteKey(ref);return q&&(!key.revision||key.revision===Number(q.revisionNo||1))?q:null}
function linkedQuoteOpportunity(quote) {
  return opportunities.find(row => !row.deleted && Number(row.oppId) === Number(quote.opportunityId))
}
function quoteLineInputs(raw) {
  const {lineType,modelCode,quantity,serviceYears,levelCode,repairCode,coefficient,taxRateBp,discountReason,remark,repairMode,workOrderNo,serialNo,workOrderSnapshot} = raw
  return {lineType,modelCode,quantity,serviceYears,levelCode,repairCode,coefficient,taxRateBp,discountReason,remark,repairMode,workOrderNo,serialNo,workOrderSnapshot}
}
function quoteChanges(quote, opportunity = linkedQuoteOpportunity(quote)) {
  if (!opportunity?.service_company_id || opportunity.status !== 'OPEN') return null
  const basis = quoteOpportunityBasis(opportunity)
  const saved = quote.opportunityBasis
  const quantities = quantityDifferences(basis.products, quote.lines)
  const fields = ['companyId','projectName','customerCode','customerName','taxRateBp'].filter(key => basis[key] !== (saved || quote)[key])
  return quantities.length || fields.length ? { quantities, fields } : null
}
function quoteSalesOwner(q){
  if (Object.hasOwn(q, 'quoteOwnerId')) return {id:q.quoteOwnerId, name:q.quoteOwnerName || '—'}
  const opp=linkedQuoteOpportunity(q)
  if(opp)return {id:opp.owner_user_id||null,name:staffOf(opp.owner_user_id)?.name||opp.ownerName||'未分配'}
  return {id:q.salesOwnerId||null,name:q.salesOwnerId?(q.salesOwnerName||staffOf(q.salesOwnerId)?.name||'-'):'-'}
}
const approvalMarginMinBp = () => QUOTE_POLICY.approval_margin_min_bp ?? 3000
const initialQuoteApprover = () => demoStaff().find(person => person.role === QUOTE_REVIEWER_ROLE && person.active !== 0)

export function getQuoteApprovalRecipient() {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.issue')) return denyCap(me, 'quote.issue', '提交报价审批')
  const reviewer = initialQuoteApprover()
  return reviewer ? { code:200, data:{ name:reviewer.name, roleLabel:ROLE_LABEL[reviewer.role] } } : invalid('暂无启用的经管审批人，请联系系统管理员配置')
}
function escalationCandidates(q, me) {
  return demoStaff().filter(person => person.active !== 0 && ['SUPER_ADMIN','SALES_DIRECTOR'].includes(person.role)
    && Number(person.userId) !== Number(me.userId) && Number(person.userId) !== Number(q.approval?.submittedBy))
}
export function listQuoteEscalationCandidates(ref) {
  const me = operatorNow(), q = findQuote(ref)
  if (!q || !assignedReviewer(q, me)) return denyOutOfScope()
  if (!approvalView(q, me, false)?.canEscalate) return invalid('当前报价不能提交加签')
  return {code:200, rows:escalationCandidates(q, me).map(person => ({userId:person.userId,name:person.name,roleLabel:ROLE_LABEL[person.role]}))}
}
const approvalPending = q => ['REVIEW', 'ESCALATED'].includes(q?.approval?.status)
const approvalRequired = q => Boolean(q.opportunityBasis || linkedQuoteOpportunity(q)?.service_company_id || q.approval)

function approvalCostChanged(q) {
  return q.approval?.margin?.items.some(item => {
    const cost = repairQuoteCost(item.repairCode)
    return !cost || cost.version !== item.costVersion || cost.unitCostFen !== item.unitCostFen
  }) || false
}

function assignedReviewer(q, me) {
  if (!approvalPending(q) || q.approval.assigneeId !== me.userId) return false
  if (q.approval.status === 'REVIEW' && q.approval.firstReviewerRole) return me.role === q.approval.firstReviewerRole
  const legacyBusinessReview = q.approval.status === 'REVIEW' && !q.approval.firstReviewerRole && me.role === 'BIZ_MANAGER'
  return legacyBusinessReview || canCap(me.role, 'quote.approval.review')
}

function approvalView(q, me, historical) {
  const record = q.approval
  if (!record && (!approvalRequired(q) || q.status !== 'DRAFT')) return null
  const changedCost = approvalCostChanged(q)
  const stale = q.status === 'DRAFT' && record?.status === 'APPROVED' && changedCost
  const maySubmit = !historical && q.status === 'DRAFT' && quoteInScope(q, me) && canCap(me.role, 'quote.issue')
  const mayReview = !historical && q.status === 'DRAFT' && assignedReviewer(q, me)
  const firstReviewer = record ? staffOf(record.firstReviewerId ?? (record.submittedBy === 1007 ? 1009 : 1007)) : initialQuoteApprover()
  return {
    status: stale ? 'STALE' : record?.status || 'UNSUBMITTED',
    assigneeName: staffOf(record?.assigneeId)?.name || '',
    firstReviewerName: firstReviewer?.name || '',
    firstReviewerRole: ROLE_LABEL[record?.firstReviewerRole || firstReviewer?.role] || '',
    needsEscalation: Boolean(record?.needsEscalation),
    marginMinBp: record?.marginMinBp ?? 3000,
    events: clone(record?.events || []),
    canSubmit: maySubmit && (!record || ['RETURNED', 'WITHDRAWN', 'STALE'].includes(record.status) || stale),
    canWithdraw: maySubmit && approvalPending(q) && record.submittedBy === me.userId,
    costChanged: approvalPending(q) && changedCost,
    canApprove: mayReview && !changedCost && (record.status === 'ESCALATED' || !record.needsEscalation),
    canEscalate: mayReview && !changedCost && record.status === 'REVIEW',
    canReturn: mayReview,
    canIssue: !stale && record?.status === 'APPROVED',
  }
}

export function listQuoteApprovals({ scope = 'pending' } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看审批进度')
  if (scope === 'all' && !canCap(me.role, 'quote.approval.all')) return denyCap(me, 'quote.approval.all', '查看全部审批')
  const rows = aliveQuotes().flatMap(root => {
    return [root, ...(root.revisionHistory || [])].flatMap(q => {
      const record = q.approval
      if (!record) return []
      const historical = q !== root
      const inScope = quoteInScope(q, me)
      const pending = !historical && assignedReviewer(q, me)
      const submitted = record.submittedBy === me.userId || (record.attempts || []).some(attempt => attempt.submittedBy === me.userId)
      const handled = record.events?.some(event => ['APPROVED','RETURNED','ESCALATED'].includes(event.status)
        && (event.byId === me.userId || (event.byId == null && event.by === me.name && STAFF.filter(person=>person.name===me.name).length===1)))
      if (!(scope === 'pending' && pending || scope === 'submitted' && submitted || scope === 'handled' && handled
        || scope === 'all' && inScope)) return []
      const view = approvalView(q, me, historical)
      const revisionNo = Number(q.revisionNo || 1)
      return [{
        revisionRef: `${q.quoteNo}~v${revisionNo}`, quoteStatus:q.status,
        approvalStatus:view.status, assigneeName:approvalPending(q) && !historical ? view.assigneeName : '',
        customerName:record.snapshot?.customerName || q.customerName, projectName:record.snapshot?.projectName || q.projectName,
        updatedAt:view.events.at(-1)?.at || record.submittedAt, updatedAtMs:view.events.at(-1)?.atMs, events:view.events, canOpen:inScope || pending,
      }]
    })
  }).sort((a,b)=>String(b.updatedAt).localeCompare(String(a.updatedAt)))
  return { code:200, rows, total:rows.length }
}

export function listRepairQuoteCosts() {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.repair.view')) return denyCap(me, 'quote.repair.view', '维修报价成本')
  const codes = [...new Set(QUOTE_REPAIR_CODES.filter(row => row.status !== 'DELETED').map(row => row.repair_code))]
  return { code: 200, rows: codes.sort().map(code => ({ repairCode: code, ...repairQuoteCost(code) })) }
}

export function saveRepairQuoteCost({ repairCode, unitCostFen, version } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护维修报价成本')
  const versions = QUOTE_REPAIR_CODES.filter(row => row.status !== 'DELETED' && row.repair_code === repairCode)
  if (!versions.length) return invalid('请选择有效的维修报价代码')
  if (versions.some(row => row.status === 'ENABLED')) return invalid('启用中的维修报价代码不可修改，请先停用')
  const cost = validateRepairUnitCost(repairCode, unitCostFen, version)
  if (cost.error) return cost.error
  storeRepairUnitCost(me, repairCode, unitCostFen, cost.previous)
  return { code:200, msg:'已保存未税单位成本' }
}

function validateRepairUnitCost(repairCode, unitCostFen, version) {
  if (!Number.isSafeInteger(unitCostFen) || unitCostFen < 0 || unitCostFen > 99999999999) return {error:invalid('请输入有效的未税单位成本')}
  const previous = repairQuoteCost(repairCode)
  if ((previous?.version ?? null) !== version) return {error:fail(new AppError('Q-2002', '单位成本已变化，请刷新后重试'))}
  return {previous}
}

function storeRepairUnitCost(me, repairCode, unitCostFen, previous) {
  if (previous?.unitCostFen !== unitCostFen) {
    repairQuoteCosts[repairCode] = {unitCostFen, version:(previous?.version || 0)+1, updatedAt:now(), updatedBy:me.userId}
  }
}

function writeApprovalEvent(q, approval, status, me, reason = '') {
  const event = { id: nextId(), status, by: me.name, byId:me.userId, at: now(), atMs:Date.now(), reason }
  q.approval = { ...approval, status, events: [...(approval.events || []), event] }
  q.rowVersion = Number(q.rowVersion || 1) + 1
  q.updateTime = event.at
  q.updateBy = me.userId
  q.updateByName = me.name
  const pending = status === 'REVIEW' || status === 'ESCALATED'
  const recipient = pending || status === 'WITHDRAWN' ? approval.assigneeId : approval.submittedBy
  if (recipient && recipient !== me.userId) {
    const revisionRef = `${q.quoteNo}~v${approval.revisionNo}`
    const title = {REVIEW:'报价待审批',ESCALATED:'报价待加签',APPROVED:'报价审批已通过',RETURNED:'报价已退回修改',WITHDRAWN:'报价审批已撤回'}[status]
    pushMsg(recipient, MSG_TYPE.QUOTE_APPROVAL, {title, content:`${revisionRef}${reason ? ' · '+reason : ''}`,
      quoteRef:revisionRef, dedupKey:`${revisionRef}:${q.rowVersion}`})
  }
  return { code: 200, data: quoteView(q) }
}

function approvalSnapshot(q) {
  const fields = [
    'opportunityId', 'quoteType', 'companyId', 'customerName', 'projectName', 'contactName', 'contactPhone',
    'validFrom', 'validTo', 'remark', 'workOrderNo', 'taxRateBp', 'amountInclTaxFen', 'amountExclTaxFen', 'taxFen',
  ]
  return clone({
    ...Object.fromEntries(fields.map(field => [field, q[field]])),
    lines: q.lines.map(({ pricedAt, ...line }) => line),
  })
}

export function submitQuoteApproval(ref, { rowVersion } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.issue')) return denyCap(me, 'quote.issue', '提交报价审批')
  const q = findQuote(ref)
  if (!q) return missingQuote(ref)
  if (!quoteInScope(q, me)) return denyOutOfScope()
  if (!approvalView(q, me, false)?.canSubmit) return invalid('当前报价不可提交审批')
  if (q.rowVersion !== rowVersion) return fail(new AppError('Q-2002', '报价已变化，请刷新后重试'))
  const validation = validateQuoteForIssue(ref)
  if (validation.code !== 200) return validation
  const margin = quoteMargin(q.quoteType, q.lines)
  if (margin?.costOverflow) return invalid('维修报价总成本超出可计算范围，请核对单位成本和数量')
  if (margin?.missingLines.length) return issueProblemsResult(margin.missingLines.map(lineNo => ({
    lineNo, field: 'repairCode', msg: '缺少维修单位成本，请联系销售负责人或系统管理员配置',
  })))
  const reviewer = initialQuoteApprover()
  if (!reviewer) return invalid('暂无启用的经管审批人，请联系系统管理员配置')
  const previous = q.approval
  const attempts = previous ? [
    ...previous.attempts,
    { ...previous, attempts: undefined, events: undefined },
  ] : []
  return writeApprovalEvent(q, {
    events: previous?.events,
    attempts,
    snapshot: approvalSnapshot(q),
    documents: quoteDocumentSnapshots(q),
    submittedAt: now(),
    margin,
    revisionNo: Number(q.revisionNo || 1),
    submittedBy: me.userId,
    assigneeId: reviewer.userId,
    firstReviewerId: reviewer.userId,
    firstReviewerRole: reviewer.role,
    marginMinBp: approvalMarginMinBp(),
    needsEscalation: margin !== null && margin.grossMargin < approvalMarginMinBp() / 10000,
  }, 'REVIEW', me)
}

export function updateQuoteApproval(ref, { rowVersion, action, reason, assigneeId } = {}) {
  const me = operatorNow()
  const capability = action === 'withdraw' ? 'quote.issue' : 'quote.approval.review'
  const q = findQuote(ref)
  if (!canCap(me.role, capability) && !(action !== 'withdraw' && assignedReviewer(q, me))) return denyCap(me, capability, '处理报价审批')
  if (!q) return missingQuote(ref)
  if (!quoteInScope(q, me) && !assignedReviewer(q, me)) return denyOutOfScope()
  if (q.rowVersion !== rowVersion) return fail(new AppError('Q-2002', '报价已变化，请刷新后重试'))
  const view = approvalView(q, me, false)
  const record = q.approval
  const text = String(reason || '').trim()
  if (action === 'withdraw' && view?.canWithdraw) return writeApprovalEvent(q, record, 'WITHDRAWN', me)
  if (action === 'return' && view?.canReturn && text.length >= 2) return writeApprovalEvent(q, record, 'RETURNED', me, text)
  if (view?.canReturn && view.costChanged) return invalid('成本已更新，请退回报价并重新提交审批')
  if ((action === 'approve' && view?.canApprove) || (action === 'escalate' && view?.canEscalate)) {
    const validation = quoteBindingError(q, me)
    if (validation) return validation
    if (action === 'approve') return writeApprovalEvent(q, record, 'APPROVED', me)
    const recipient = escalationCandidates(q, me).find(person => Number(person.userId) === Number(assigneeId))
    if (!recipient) return invalid('请选择有效的加签人')
    return writeApprovalEvent(q, { ...record, assigneeId:recipient.userId }, 'ESCALATED', me, `加签给 ${recipient.name}${text ? ' · '+text : ''}`)
  }
  return invalid('当前账号或审批状态不允许此操作，退回时须填写原因')
}

function quoteApprovalIssueError(q) {
  if (!approvalRequired(q)) return null
  if (q.approval?.status !== 'APPROVED' || q.approval.revisionNo !== Number(q.revisionNo || 1)) return invalid('请先完成本修订报价的审批')
  if (approvalCostChanged(q)) return invalid('成本已更新，请重新提交审批')
  if (JSON.stringify(q.approval.snapshot) !== JSON.stringify(approvalSnapshot(q))) return invalid('报价内容已变更，请重新提交审批')
  return null
}

function quoteView(q,historical=false){
  const me = operatorNow()
  const data=clone(q);delete data.revisionHistory
  data.approval = approvalView(q, me, historical)
  if (q.status === 'DRAFT' && (approvalPending(q) || data.approval?.canIssue) && q.approval?.documents) {
    Object.assign(data, clone(q.approval.documents))
  }
  if (canCap(me.role, 'quote.cost.view')) {
    data.internalMargin = q.approval?.margin && (q.status !== 'DRAFT' || approvalPending(q) || data.approval?.canIssue)
      ? clone(q.approval.margin)
      : q.status === 'DRAFT' ? quoteMargin(q.quoteType, q.lines) : null
  }
  const owner=historical&&q.opportunitySnapshot&&!Object.hasOwn(q,'quoteOwnerId')?{id:q.opportunitySnapshot.ownerId,name:q.opportunitySnapshot.ownerName}:quoteSalesOwner(q);data.salesOwnerId=owner.id;data.salesOwnerName=owner.name
  data.quoteOwnerId = owner.id
  data.quoteOwnerName = owner.name
  data.opportunityChanges = quoteChanges(q)
  const opportunity = linkedQuoteOpportunity(q)
  data.commercialLocked = opportunity?.status === 'WIN'
  data.requiresOpportunitySetup = Boolean(opportunity && (!opportunity.service_company_id || ![600,1300].includes(Number(opportunity.tax_rate_bp))))
  data.companyName=q.companySnapshot?.name_cn || QUOTE_COMPANIES.list.find(c=>c.id===q.companyId)?.name_cn || ''
  data.revisionNo=Number(q.revisionNo||1);data.revisionId=q.revisionId||`${q.quoteNo}:${data.revisionNo}`
  data.revisionRef=`${q.quoteNo}~v${data.revisionNo}`;data.isHistorical=historical
  return data
}
function missingQuote(ref){
  const root=quoteRoot(ref)
  if(root){if(!quoteInScope(root,operatorNow()))return denyOutOfScope();return fail(new AppError('Q-4004','历史修订版只读，请返回列表打开当前版本'))}
  return fail(new AppError('Q-4001',String(ref)))
}

/* ============================================================
 * 对外方法（菜单/页签用；命名不许改，改前端会静默拿不到）
 * ============================================================ */

/** 枚举与可选项：页面渲染下拉/矩阵用，一次取全，不在页面里写第二份字面量 */
export function quoteEnums() {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看报价单')
  return {
    code: 200,
    msg: '操作成功',
    data: {
      quoteTypes: clone(QUOTE_TYPES),
      statuses: clone(QUOTE_STATUSES),
      lineTypes: clone(QUOTE_LINE_TYPES),
      /* 只有 ENABLED 的型号能报（停用即不可报）；停用型号留在配置里但不出现在下拉 */
      models: QUOTE_MODELS
        .filter((m) => m.status === 'ENABLED')
        .map((m) => ({ modelCode: m.model_code, modelName: m.model_name, seriesFamily: m.series_family })),
      allModels: clone(QUOTE_MODELS.filter(model => model.status !== 'DELETED')).map(model => ({ ...model, model_part: modelPartOf(model), hasOpportunities:opportunityModelReferenced(model.model_code), hasRepairCodes: QUOTE_REPAIR_CODES.some(row => row.status !== 'DELETED' && row.scope === 'MODEL' && row.model_code === model.model_code) })),
      // 费率矩阵的两条轴：行 = 年限区间，列 = 服务档位
      rateAxis: clone(QUOTE_RATE_AXIS),
      /* 三条配对关系（页面渲染下拉直接读，别自己猜哪个档位配哪种行）：
         · quoteTypeLineTypes：MAINT 单可有 MAINT_SERVICE / SPARE 行；REPAIR 单只能有 REPAIR_ITEM 行
         · lineTypeLevels   ：MAINT_SERVICE 行只能配 STANDARD/PRO/MAX；SPARE 行只能配 SPARE；维修行无档位
         · levels[].lineTypes：上面那张表的反查（档位 → 能配哪些行类型），SPARE 档只配 SPARE 行 */
      quoteTypeLineTypes: clone(QUOTE_TYPE_LINE_TYPES),
      lineTypeLevels: {
        MAINT_SERVICE: allowedLevelsFor('MAINT_SERVICE'),
        SPARE: allowedLevelsFor('SPARE'),
        REPAIR_ITEM: [],
      },
      levels: QUOTE_SERVICE_LEVELS.map((l) => ({
        code: l.code,
        name: l.name,
        lineTypes: QUOTE_LINE_TYPES
          .map((t) => t.value)
          .filter((t) => allowedLevelsFor(t).indexOf(l.code) >= 0),
      })),
      /* 维修行下拉：只有 ENABLED 的报价代码可选。
         契约里没有列这一项，但维修单离开代码表就没法录，故一并给出（已在交付说明里点出）。
         demoValue = true 的两条是补样本用的演示值，页面显示灰字「演示值」。 */
      repairCodes: QUOTE_REPAIR_CODES
        .filter((r) => r.status === 'ENABLED' && r.effective_at <= priceNow())
        .map((r) => ({
          repairCode: r.repair_code,
          faultSymptom: r.fault_symptom,
          stdPriceFen: r.std_price_fen,
          workDaysMin: r.work_days_min,
          workDaysMax: r.work_days_max,
          scope: r.scope || 'ALL',
          modelCode: r.model_code || '',
          temporary: r.temporary === true,
          remark: r.remark || '',
          demoValue: r.demoValue === true,
        })),
      /* 含税口径：**行金额是含税价**（纸面「合计金额」），税额由 taxSplit 从含税价倒拆。
         不写进枚举的话，看报表的人会把含税当未税，差一个税率（6%）还看不出来。
         validDays = 报价单默认有效期（天），页面算 validTo 默认值时读它，
         **不要在页面写死 30** —— 那是同一个业务规则的第二个事实来源。 */
      caliber: {
        lineAmountIsTaxInclusive: true,
        defaultTaxRateBp: QUOTE_DEFAULT_TAX_RATE_BP,
        validDays: VALID_DAYS_BY_TYPE.MAINT,
        validDaysByType: VALID_DAYS_BY_TYPE,
        defaultCoefficient: defaultCoefficient(),
      },
      policy: clone(QUOTE_POLICY),
      serviceAppendix: QUOTE_SERVICE_CONTENT.map(group => serviceTemplate(group, QUOTE_SERVICE_LEVELS.find(level => level.code === group.levelCode)?.name)),
      inspectionStandard: clone(QUOTE_INSPECTION_STANDARD),
      inspectionTemplate: inspectionTemplate(QUOTE_POLICY.inspection_template, QUOTE_INSPECTION_STANDARD),
      appendixNotice: '以下内容迁移自原报价系统示例种子，尚未业务签核，不构成正式服务承诺。',
      companies: clone(QUOTE_COMPANIES),
    },
  }
}

/** 报价绑定用的最小商机目录；保留助理代录他人商机的既有契约，不开放商机详情。 */
export function listQuoteOpportunities(){
  const me=operatorNow()
  if(!canCap(me.role,'quote.create')&&!canCap(me.role,'quote.edit'))return denyCap(me,'quote.create','选择报价关联商机')
  const rows = opportunities.filter(o => !o.deleted && !o.is_draft && o.status === 'OPEN'
    && ((me.role === 'ASSISTANT' && !o.service_company_id) || opportunityInScope(o, me))).flatMap(o => {
    const main = opportunityMainQuote(quotes, o)
    if (main && !quoteInScope(main, me)) return []
    return [{
      oppId:o.oppId, opp_no:o.opp_no, opp_name:o.opp_name,
      ownerId:o.owner_user_id || null, ownerName:staffOf(o.owner_user_id)?.name || o.ownerName || '未分配',
      quoteType:{维修:'REPAIR',维保:'MAINT'}[o.project_type], existingQuoteRef:main ? quoteView(main).revisionRef : '',
    }]
  })
  return {code:200,rows}
}

/** 报价负责销售最小目录，供代录指定归属，不返回联系方式等人员详情。 */
export function listQuoteSalesOwners(){
 const me=operatorNow()
 if(!canCap(me.role,'quote.create')&&!canCap(me.role,'quote.edit'))return denyCap(me,'quote.edit','选择报价销售负责人')
 return {code:200,rows:demoStaff().filter(person=>['SALES','SALES_DIRECTOR'].includes(person.role)).map(person=>({userId:person.userId,name:person.name}))}
}

export function saveQuoteCompanies(input) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护服务主体')
  const d = clone(input || {})
  const rows = Array.isArray(d.rows) ? d.rows : []
  if (!rows.length || rows.some(row => ['id','name_cn','name_en','address','phone'].some(key => !String(row[key] || '').trim()))) return invalid('服务主体至少保留一条，编码、名称、地址、电话均必填')
  const ids = rows.map((x) => String(x.id).trim())
  if (new Set(ids).size !== ids.length) return invalid('服务主体编码不能重复')
  const defaultId = String(d.defaultId || '')
  if (!rows.some(row => String(row.id).trim() === defaultId && row.enabled !== false)) return invalid('默认服务主体必须在启用主体中')
  for (const current of QUOTE_COMPANIES.list.filter(row => row.enabled !== false)) {
    const proposed = rows.find(row => String(row.id).trim() === current.id)
    if (!proposed || ['name_cn','name_en','address','phone'].some(key => String(proposed[key] || '').trim() !== current[key])) return invalid('启用中的服务主体不可修改或删除，请先停用')
  }
  for (const current of QUOTE_COMPANIES.list.filter(row => row.enabled === false)) {
    const proposed = rows.find(row => String(row.id).trim() === current.id)
    if (proposed && proposed.enabled !== false && ['name_cn','name_en','address','phone'].some(key => String(proposed[key] || '').trim() !== current[key])) return invalid('修改停用主体时须保持停用，请单独开启启用开关')
  }
  QUOTE_COMPANIES.list.splice(0, QUOTE_COMPANIES.list.length, ...rows.map((x) => ({
    id: String(x.id).trim(), name_cn: String(x.name_cn || '').trim(), name_en: String(x.name_en || '').trim(),
    address: String(x.address || '').trim(), phone: String(x.phone || '').trim(), enabled: x.enabled !== false,
  })))
  QUOTE_COMPANIES.defaultId = defaultId
  return { code: 200, msg: '服务主体已保存', data: clone(QUOTE_COMPANIES) }
}

function companyRecord(input) {
  const row = {}
  for (const [key, label] of Object.entries({ id:'编码', name_cn:'中文名称', name_en:'英文名称', address:'地址', phone:'客服电话' })) {
    row[key] = String(input[key] || '').trim()
    if (!row[key]) throw Object.assign(new Error(`${label}必填`), { field: key })
  }
  row.enabled = input.enabled !== false
  return row
}
export function saveQuoteCompany(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护服务主体')
  let row
  try { row = companyRecord(input || {}) } catch (error) { return { ...invalid(error.message), field: error.field } }
  const previous = QUOTE_COMPANIES.list.find(item => item.id === (input.originalId || row.id))
  if (input.createNew && QUOTE_COMPANIES.list.some(item => item.id === row.id)) return { ...invalid('服务主体编码已存在'), field:'id' }
  if (input.originalId && (!previous || previous.id !== row.id)) return { ...invalid('已有服务主体的编码不能修改'), field:'id' }
  if (previous && !input.createNew && previous.enabled !== false) return invalid('启用中的服务主体不可修改，请先停用')
  if (previous && !input.createNew && row.enabled !== previous.enabled) return invalid('请通过启用列的开关单独切换状态')
  if (row.id === QUOTE_COMPANIES.defaultId && !row.enabled) return invalid('默认服务主体不能停用')
  if (previous && !input.createNew) Object.assign(previous, row)
  else QUOTE_COMPANIES.list.push(row)
  return { code:200, msg:'服务主体已保存', data:clone(row) }
}
export function setDefaultQuoteCompany({ id } = {}) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '设置默认服务主体')
  if (!QUOTE_COMPANIES.list.some(row => row.id === id && row.enabled !== false)) return invalid('默认服务主体必须启用')
  QUOTE_COMPANIES.defaultId = id
  return { code:200, msg:'默认服务主体已更新' }
}
export function setQuoteCompanyStatus({ id, enabled } = {}) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护服务主体状态')
  const row = QUOTE_COMPANIES.list.find(item => item.id === id)
  if (!row) return invalid('服务主体不存在')
  if (id === QUOTE_COMPANIES.defaultId && enabled === false) return invalid('默认服务主体不能停用')
  row.enabled = enabled !== false
  return { code:200, msg:row.enabled ? '服务主体已启用' : '服务主体已停用' }
}
export function deleteQuoteCompany({ id } = {}) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '删除服务主体')
  const index = QUOTE_COMPANIES.list.findIndex(row => row.id === id)
  if (index < 0) return invalid('服务主体不存在')
  if (QUOTE_COMPANIES.list[index].enabled !== false) return invalid('启用中的服务主体不可删除，请先停用')
  if (id === QUOTE_COMPANIES.defaultId || QUOTE_COMPANIES.list.length <= 1) return invalid('默认或最后一个服务主体不能删除')
  QUOTE_COMPANIES.list.splice(index, 1)
  return { code:200, msg:'服务主体已删除，已发报价快照保留' }
}

/** 记录客户打印/另存报价件的动作；与当前演示身份和单据范围保持一致。 */
export function addQuoteExportLog(quoteNo) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '打印报价单')
  const result=getQuote(quoteNo)
  if(result.code!==200)return result
  const q=result.data
  const row = {
    id: QUOTE_OPERATION_LOGS.reduce((m, x) => Math.max(m, Number(x.id) || 0), 0) + 1,
    action: 'EXPORT', quoteNo: q.quoteNo, revisionNo:q.revisionNo, amountInclTaxFen: q.amountInclTaxFen,
    actorId: me.userId, actorName: me.name, actorRole: me.role, createdAt: now(),
  }
  QUOTE_OPERATION_LOGS.push(row)
  return { code: 200, msg: '已记录报价件打印/导出', data: clone(row) }
}

/** 报价配置页的本地/共享操作留痕（写入口由组合根统一追加）。 */
export function quoteOperationLogs() {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return []
  return clone(QUOTE_OPERATION_LOGS)
}

function canEditQuoteConfig(me) {
  return canCap(me.role, 'quote.config')
}

const opportunityModelReferenced=code=>opportunities.some(o=>!o.deleted&&(o.model===code||o.products?.some(p=>p.model===code)))

export function saveQuoteModel(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护报价型号')
  const d = clone(input || {}), bad = (field, message) => ({ ...invalid(message), field })
  const existing = d.id ? QUOTE_MODELS.find(model => Number(model.id) === Number(d.id) && model.status !== 'DELETED') : null
  if (d.id && !existing) return invalid('型号不存在或已删除')
  if (existing?.status === 'ENABLED') return invalid('启用中的型号不可修改，请先停用')
  const series = String(d.seriesFamily || '').trim().toUpperCase()
  const part = String(d.modelPart ?? (existing ? modelPartOf(existing) : '')).trim().toUpperCase()
  const name = String(d.modelName || '').trim()
  if (!/^[A-Z0-9]{1,4}$/.test(series)) return bad('seriesFamily', '系列用 1–4 位大写字母或数字')
  if (!/^[A-Z0-9]{1,12}$/.test(part)) return bad('modelPart', '型号用 1–12 位大写字母或数字')
  if (name.length < 2) return bad('modelName', '型号名称至少 2 个字')
  const code = existing && series === existing.series_family && part === modelPartOf(existing) ? existing.model_code : series + part
  if (QUOTE_MODELS.some(model => model.model_code === code && model.id !== existing?.id)) return bad('modelPart', '型号码已存在或被历史数据占用')
  if (existing && code !== existing.model_code) {
    const referenced = opportunityModelReferenced(existing.model_code) || QUOTE_RATE_MATRIX.some(row => Number(row.model_id) === existing.id) || QUOTE_PRICE_LIST.some(row => Number(row.model_id) === existing.id) || QUOTE_REPAIR_CODES.some(row => row.model_code === existing.model_code) || quotes.some(q => q.lines?.some(line => line.modelCode === existing.model_code))
    if (referenced) return bad('modelPart', '该型号已有价格或报价关联，不能变更系列和型号；仍可修改名称')
  }
  if (existing) Object.assign(existing, { model_name: name, series_family: series, model_part: part, model_code: code })
  else QUOTE_MODELS.push({ id: QUOTE_MODELS.reduce((max, model) => Math.max(max, Number(model.id) || 0), 0) + 1, model_code: code, model_part: part, model_name: name, series_family: series, status: 'ENABLED' })
  return { code: 200, msg: existing ? `已保存型号 ${code}` : `已新增型号 ${code}`, data: clone(existing || QUOTE_MODELS.at(-1)) }
}

export function setQuoteModelStatus(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护报价型号')
  const d = clone(input || {})
  const model = QUOTE_MODELS.find(model => model.status !== 'DELETED' && (Number(model.id) === Number(d.id) || model.model_code === d.modelCode))
  if (!model) return invalid('型号不存在或已删除')
  model.status = d.status === 'DISABLED' ? 'DISABLED' : 'ENABLED'
  return { code: 200, msg: model.status === 'ENABLED' ? `已启用 ${model.model_code}` : `已停用 ${model.model_code}`, data: clone(model) }
}

export function deleteQuoteModel({ id } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.model.delete')) return denyCap(me, 'quote.model.delete', '删除报价型号')
  const model = QUOTE_MODELS.find(row => Number(row.id) === Number(id) && row.status !== 'DELETED')
  if (!model) return invalid('型号不存在或已删除')
  if (model.status !== 'DISABLED') return invalid('启用中的型号不可删除，请先停用')
  if (QUOTE_REPAIR_CODES.some(row => row.status !== 'DELETED' && row.scope === 'MODEL' && row.model_code === model.model_code)) return invalid('该型号已设置维修报价代码，不可删除')
  if(opportunityModelReferenced(model.model_code))return invalid('该型号已被商机引用，不可删除')
  model.status = 'DELETED'; model.deleted_at = priceNow(); model.deleted_by = me.name
  return { code: 200, msg: `已删除型号 ${model.model_code}`, data: clone(model) }
}

/** 新轴只补全局默认费率；不覆盖既有格或型号例外，不修改历史版本。 */
function fillNewAxisRates(previousBands, previousLevels) {
  const at = priceNow(), me = operatorNow()
  const sourceRows = QUOTE_RATE_MATRIX.filter(row => Number(row.model_id) === 0 && row.status === 'ACTIVE' && row.price_mode === 'RATE_OF_LIST' && Number(row.rate_e6) > 0 && row.effective_at <= at).slice().sort(byEffectiveDesc)
  let nextId = QUOTE_RATE_MATRIX.reduce((max,row) => Math.max(max,Number(row.id)||0),0)
  let count = 0
  for (const band of QUOTE_AGE_BANDS) for (const level of QUOTE_SERVICE_LEVELS) {
    const history = rateRowsOfCell({modelId:0,ageBand:band.code,levelCode:level.code})
    if (history.length && previousBands.some(item => item.code === band.code) && previousLevels.some(item => item.code === level.code)) continue
    if (history.some(row => row.status === 'ACTIVE' && row.effective_at <= at)) continue
    const candidates = previousBands.slice().sort((a,b) => Math.abs(a.min-band.min)-Math.abs(b.min-band.min) || a.min-b.min)
    let source = sourceRows.find(row => row.age_band === band.code && row.service_level_code === level.code)
    for (const old of candidates) {
      if (source) break
      source = sourceRows.find(row => row.age_band === old.code && row.service_level_code === level.code)
    }
    // 新档位采用当前区间基础费率；无基础配置时使用明确的 1% 初值，绝不以零兜底。
    source ||= sourceRows.find(row => row.age_band === band.code && row.service_level_code === 'STANDARD')
    if (!source) for (const old of candidates) {
      source = sourceRows.find(row => row.age_band === old.code && row.service_level_code === 'STANDARD')
      if (source) break
    }
    QUOTE_RATE_MATRIX.push({id:++nextId,model_id:0,model_code:'',age_band:band.code,service_level_code:level.code,
      price_mode:'RATE_OF_LIST',rate_e6:source?.rate_e6 || 10000,fixed_unit_price_fen:null,exception_flag:0,exception_reason:null,
      effective_at:at,version_no:Math.max(0,...history.map(row=>Number(row.version_no)||0))+1,status:'ACTIVE',
      created_by:me.name,created_at:now(),default_source_id:source?.id || null,auto_default:true})
    count++
  }
  return count
}

export function saveQuoteAgeBands(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护使用年限区间')
  const rows = clone(input && input.rows || [])
  if (!rows.length) return invalid('至少保留一个使用年限区间')
  const normalized = rows.map((r) => ({
    code: `AGE_${Number(r.min)}_${Number(r.max)}`,
    label: `${Number(r.min)}–${Number(r.max)} 年`, min: Number(r.min), max: Number(r.max),
  })).sort((a, b) => a.min - b.min)
  for (let i = 0; i < normalized.length; i += 1) {
    const r = normalized[i]
    if (!Number.isInteger(r.min) || !Number.isInteger(r.max) || r.min < 1 || r.max < r.min) return invalid('年限起止必须为正整数，且起始年不能大于结束年')
    if (i && r.min <= normalized[i - 1].max) return invalid(`年限区间 ${normalized[i - 1].label} 与 ${r.label} 重叠`)
  }
  const previousBands = clone(QUOTE_AGE_BANDS)
  QUOTE_AGE_BANDS.splice(0, QUOTE_AGE_BANDS.length, ...normalized)
  const defaultsAdded = fillNewAxisRates(previousBands, QUOTE_SERVICE_LEVELS)
  return { code: 200, msg: defaultsAdded ? `使用年限区间已保存，已补充 ${defaultsAdded} 格默认费率，请检查` : '使用年限区间已保存', defaultsAdded, rows: clone(QUOTE_AGE_BANDS) }
}

function validatedLevels(input) {
  const rows = clone(input || []), seen = new Set()
  if (!rows.length) throw new Error('至少保留一个服务档位')
  for (const row of rows) {
    row.code = String(row.code || '').trim().toUpperCase(); row.name = String(row.name || '').trim()
    if (!/^[A-Z0-9_]{2,16}$/.test(row.code) || !row.name) throw new Error('档位编码须为 2–16 位大写字母/数字/下划线，且名称不能为空')
    if (seen.has(row.code)) throw new Error(`档位编码重复：${row.code}`)
    seen.add(row.code)
  }
  return rows
}
function validatedServices(input, levels = QUOTE_SERVICE_LEVELS) {
  const seen = new Set()
  return (input || []).map(group => {
    if (!levels.some(level => level.code === group.levelCode) || seen.has(group.levelCode)) throw new Error('服务模板档位不存在或重复')
    seen.add(group.levelCode)
    return validateTemplate(serviceTemplate(group, levels.find(level => level.code === group.levelCode)?.name))
  })
}
export function saveQuoteServiceLevels(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护服务档位')
  try {
    const rows = validatedLevels(input?.rows)
    const previousLevels = clone(QUOTE_SERVICE_LEVELS)
    QUOTE_SERVICE_LEVELS.splice(0, QUOTE_SERVICE_LEVELS.length, ...rows)
    const defaultsAdded = fillNewAxisRates(QUOTE_AGE_BANDS, previousLevels)
    return { code: 200, msg: defaultsAdded ? `服务档位已保存，已补充 ${defaultsAdded} 格默认费率，请检查` : '服务档位已保存', defaultsAdded, rows: clone(rows) }
  } catch (error) { return invalid(error.message) }
}
export function saveQuoteMaintenance(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护维保档位与服务内容')
  let levels, services
  try { levels = validatedLevels(input?.levels); services = validatedServices(input?.serviceContent, levels) }
  catch (error) { return invalid(error.message) }
  const previousLevels = clone(QUOTE_SERVICE_LEVELS)
  QUOTE_SERVICE_LEVELS.splice(0, QUOTE_SERVICE_LEVELS.length, ...levels)
  const defaultsAdded = fillNewAxisRates(QUOTE_AGE_BANDS, previousLevels)
  QUOTE_SERVICE_CONTENT.splice(0, QUOTE_SERVICE_CONTENT.length, ...services)
  return { code: 200, msg: defaultsAdded ? `维保设置已保存，已补充 ${defaultsAdded} 格默认费率，请检查` : '维保档位与服务内容模板已保存', defaultsAdded }
}
export function saveQuoteAppendix(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护服务内容与验机标准')
  const d = clone(input || {})
  let services, inspection
  try {
    if (Array.isArray(d.serviceContent)) services = validatedServices(d.serviceContent)
    if (Array.isArray(d.inspectionStandard) || d.inspectionTemplate) inspection = validateTemplate(inspectionTemplate(d.inspectionTemplate || QUOTE_POLICY.inspection_template, d.inspectionStandard || QUOTE_INSPECTION_STANDARD), 'inspection')
  } catch (error) { return invalid(error.message) }
  if (services) QUOTE_SERVICE_CONTENT.splice(0, QUOTE_SERVICE_CONTENT.length, ...services)
  if (inspection) {
    QUOTE_INSPECTION_STANDARD.splice(0, QUOTE_INSPECTION_STANDARD.length, ...inspection.items)
    QUOTE_POLICY.inspection_template = { title: inspection.title, columns: inspection.columns }
  }
  return { code: 200, msg: '服务内容与验机标准已保存' }
}

export function saveQuotePolicy(input) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '维护倍率与折扣策略')
  const d = clone(input || {})
  const defaultCoef = Number(d.defaultCoef ?? QUOTE_POLICY.default_coef)
  const tiers = (d.markupTiers ?? QUOTE_POLICY.markup_tiers).map(Number).sort((a, b) => a - b)
  if (!Number.isFinite(defaultCoef) || defaultCoef < 10 || defaultCoef > 200) return invalid('默认折扣系数须在 10%–200% 之间')
  if (tiers.some((x) => !Number.isInteger(x) || x <= 100 || x > 200) || new Set(tiers).size !== tiers.length) return invalid('上浮档须为 101%–200% 的唯一整数')
  const marginMinBp = d.approvalMarginMinBp ?? approvalMarginMinBp()
  if (!Number.isInteger(marginMinBp) || marginMinBp < 0 || marginMinBp > 10000) return invalid('加签毛利率阈值须在 0%–100% 之间，最多两位小数')
  QUOTE_POLICY.default_coef = defaultCoef
  QUOTE_POLICY.markup_tiers = tiers
  QUOTE_POLICY.approval_margin_min_bp = marginMinBp
  return { code: 200, msg: '倍率与折扣策略已保存', data: clone(QUOTE_POLICY) }
}

export function addQuoteMarkupTier({ coefficient } = {}) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me,'quote.config','添加上浮档')
  const value = Number(coefficient)
  if (!Number.isInteger(value) || value <= 100 || value > 200) return invalid('上浮幅度须为 1%–100% 的整数')
  if (QUOTE_POLICY.markup_tiers.includes(value)) return invalid('该上浮档已存在')
  QUOTE_POLICY.markup_tiers.push(value); QUOTE_POLICY.markup_tiers.sort((a,b)=>a-b)
  return { code:200, msg:'上浮档已添加并保存', data:clone(QUOTE_POLICY) }
}
export function deleteQuoteMarkupTier({ coefficient } = {}) {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me,'quote.config','删除上浮档')
  const index = QUOTE_POLICY.markup_tiers.indexOf(Number(coefficient))
  if (index < 0) return invalid('上浮档不存在，请刷新后重试')
  QUOTE_POLICY.markup_tiers.splice(index,1)
  return { code:200, msg:'上浮档已删除并保存', data:clone(QUOTE_POLICY) }
}

/** 配置页共用的「恢复默认配置」；只恢复报价配置，已有报价单和留痕保留。 */
export function restoreQuoteDefaults() {
  const me = operatorNow()
  if (!canEditQuoteConfig(me)) return denyCap(me, 'quote.config', '恢复报价默认配置')
  const replace = (target, seed) => target.splice(0, target.length, ...clone(seed))
  replace(QUOTE_MODELS, QUOTE_CONFIG_SEED.models)
  replace(QUOTE_AGE_BANDS, QUOTE_CONFIG_SEED.ageBands)
  replace(QUOTE_SERVICE_LEVELS, QUOTE_CONFIG_SEED.levels)
  replace(QUOTE_RATE_MATRIX, QUOTE_CONFIG_SEED.rates)
  replace(QUOTE_PRICE_LIST, QUOTE_CONFIG_SEED.prices)
  replace(QUOTE_REPAIR_CODES, QUOTE_CONFIG_SEED.repairs)
  replace(QUOTE_SERVICE_CONTENT, QUOTE_CONFIG_SEED.serviceContent)
  replace(QUOTE_INSPECTION_STANDARD, QUOTE_CONFIG_SEED.inspectionStandard)
  QUOTE_COMPANIES.defaultId = QUOTE_CONFIG_SEED.companies.defaultId
  QUOTE_COMPANIES.list.splice(0, QUOTE_COMPANIES.list.length, ...clone(QUOTE_CONFIG_SEED.companies.list))
  Object.keys(QUOTE_POLICY).forEach((key) => delete QUOTE_POLICY[key])
  Object.assign(QUOTE_POLICY, clone(QUOTE_CONFIG_SEED.policy))
  appendRepairFaultDefaults({codes:QUOTE_REPAIR_CODES,policy:QUOTE_POLICY})
  return { code: 200, msg: '报价配置已恢复默认，现有报价单与操作留痕未受影响' }
}

/**
 * 试算：**只算不存**。编辑页每敲一个格子就调它 —— 不落库、不占单号、不改任何状态。
 *
 * 为什么必须复用 priceOneLine / summarize 而不是另写一套：
 * 预览与落库是两条调用路径、同一套公式。写成两套的那天起，页面显示的金额和存下来的金额
 * 就开始各走各的，而两边都「看着合理」，没人能第一时间发现。
 *
 * 与 saveQuote 的两处**故意不同**：
 *   · 折扣权限：没 `quote.price` 且某行 coefficient≠100 → 该行按 100 算并回写 coefficient，
 *     同时给 `priceNotice`；预览阶段直接 500 会让页面一直弹红字（权限该由 UI 禁用输入框解决）。
 *   · 不做「客户/商机」校验：试算跟报给谁没关系，先让页面把价格算出来。
 *
 * @param {object} payload { quoteType, taxRateBp, lines:[...] }
 */
export function priceQuoteLines(payload) {
  const d = payload || {}
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '报价试算')

  const rawLines = d.lines === undefined || d.lines === null ? [] : d.lines
  if (!Array.isArray(rawLines)) return invalid('lines 必须是数组')

  const taxRateBp = d.taxRateBp === undefined || d.taxRateBp === null || d.taxRateBp === ''
    ? QUOTE_DEFAULT_TAX_RATE_BP
    : Number(d.taxRateBp)
  if (!Number.isInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 10000) {
    return invalid(`taxRateBp 必须是 0–10000 的整数（基点），收到 ${JSON.stringify(d.taxRateBp)}`)
  }

  const quoteType = String(pick(d, 'quoteType', 'quote_type') || '').trim()
  // 空明细不校验单据类型：新建页刚打开就是空表，默认值不该报错
  if (rawLines.length > 0 && !isQuoteType(quoteType)) {
    return invalid(`quoteType 必须是 ${QUOTE_TYPES.map((t) => t.value).join('/')}，收到 ${JSON.stringify(quoteType)}`)
  }

  const mayDiscount = canCap(me.role, 'quote.price')
  let discountBlocked = false

  const asof = priceNow()
  const priced = []
  const outLines = []
  try {
    rawLines.forEach((raw, i) => {
      const input = raw && typeof raw === 'object' ? clone(raw) : null
      if (!input) throw new AppError('Q-1004', `第 ${i + 1} 行：明细行为空`, { lineNo: i + 1 })
      const lineNo = Number(input.lineNo) > 0 ? Number(input.lineNo) : i + 1

      // 无折扣权 → 该行按原价算（不改用户输入的其他任何东西）
      if (!mayDiscount && lineCoefficient(input) !== defaultCoefficient()) {
        input.coefficient = defaultCoefficient()
        discountBlocked = true
      }

      /* 行号既写进 msg（给人看），也放进 extra.lineNo（给页面标红第几行用）。
         页面要定位「哪一行错了」不该靠解析中文句子。 */
      let one
      try {
        one = priceOneLine(input, lineNo, quoteType, asof,taxRateBp)
      } catch (e) {
        if (e instanceof AppError) throw new AppError(e.bizCode, e.detail, { ...(e.extra || {}), lineNo })
        throw e
      }
      priced.push(one)

      const l = one.line
      const model = QUOTE_MODELS.find((m) => m.model_code === l.modelCode) || null
      const level = QUOTE_SERVICE_LEVELS.find((x) => x.code === l.levelCode) || null
      const rc = one.meta.repairRow
      outLines.push({
        taxRateBp:l.taxRateBp,taxFen:l.taxFen,amountExclTaxFen:l.amountExclTaxFen,
        priceAsOfAt:l.priceAsOfAt,pricedAt:asof,
        lineNo: l.lineNo,
        lineType: l.lineType,
        modelCode: l.modelCode,
        modelName: model ? model.model_name : '',
        serviceYears: l.serviceYears,
        ageBand: l.ageBand,
        levelCode: l.levelCode,
        levelName: level ? level.name : '',
        repairCode: l.repairCode,
        // 维修行才有故障现象与演示值标记；维保/备件行给空/false，别让页面出现 undefined
        faultSymptom: rc ? rc.fault_symptom : '',
        demoValue: rc ? rc.demoValue === true : false,
        quantity: l.quantity,
        coefficient: l.coefficient,
        discountReason: String(input.discountReason || input.coefficient_reason || ''),
        unitPriceStdFen: l.unitPriceStdFen,
        unitPriceFinalFen: l.unitPriceFinalFen,
        lineAmountFen: l.lineAmountFen,
        rateText: rateTextOf(l, one.meta),
        remark: l.remark,
      })
    })
    const totals = summarize(priced, taxRateBp)
    const discountAmountFen = totals.standardAmountTotalFen - totals.amountInclTaxFen
    const data = {
      lines: outLines,
      summary: {
        minCoefficientBp: totals.minCoefficientBp, minCoefficientLineNo:totals.minCoefficientLineNo,
        standardAmountTotalFen: totals.standardAmountTotalFen,
        discountAmountFen,
        amountExclTaxFen: totals.amountExclTaxFen,
        taxFen: totals.taxFen,
        amountInclTaxFen: totals.amountInclTaxFen,
        taxRateBp, taxRatesBp:totals.taxRatesBp,
      },
    }
    if (canCap(me.role, 'quote.cost.view')) data.internalMargin = quoteMargin(quoteType, outLines)
    if (discountBlocked) data.priceNotice = '当前角色无改折扣权限，已按原价计算'
    return { code: 200, msg: '操作成功', data }
  } catch (e) {
    // 取不到价（Q-1001）与字段非法（Q-1004）都带 bizCode + 第 N 行，页面能直接定位；不返回任何金额
    if (e instanceof AppError) return fail(e)
    throw e
  }
}

/**
 * 试算行的「费率来源」文案。给页面一个能直接显示的说法，不用它自己换算。
 *
 * ★ 费率单位（这里最容易读错，务必看成对的两行）：
 *   rate_e6 = 10000  →  倍数 rate_e6 / 1e6 = 0.01   →  整机价 × 0.01 = **整机价的 1%**
 *   rate_e6 =  3000  →  倍数 rate_e6 / 1e6 = 0.003  →  整机价 × 0.003 = **整机价的 0.3%**
 *   也就是：**倍数 = rate_e6 / 1e6，百分数 = rate_e6 / 1e4**，两者差 100 倍，别混。
 *   （实测 H100 整机价 360 万：×0.01 = 3.6 万/台/年 ✓；×0.003 = 1.08 万 ✓。
 *     若把 1.000 当"倍数"，会算成 360 万 —— 差 100 倍，而且金额看着也"像个数"。）
 *
 * 所以文案**同时给倍数与百分数**，并把基准写成「整机价」：
 *   `全局费率档 · 整机价 × 0.01（1.000%）`
 * 只写 `1.000%` 时，读的人不知道"百分之几的对象是整机价"，容易理解成 1.000 倍；
 * 只写 `× 0.01` 又没人愿意心算百分比。两个都给，谁都不用换算。
 */
function rateTextOf(line, meta) {
  if (line.lineType === 'REPAIR_ITEM') return '报价代码'
  const row = meta.rateRow
  if (!row) return ''
  if (row.price_mode === 'FIXED_UNIT_PRICE') return '固定单价'
  const e6 = Number(row.rate_e6)
  const ratio = ratioTextOf(e6)
  // 百分数固定 3 位小数（价目表精度就是 3 位，多了是假的精确）
  const pct = (e6 / 10000).toFixed(3)
  return `${Number(row.model_id) === 0 ? '全局费率档' : '型号例外'} · 整机价 × ${ratio}（${pct}%）`
}

/** rate_e6 → 倍数文本（去掉末尾 0）：10000 → '0.01'，3000 → '0.003'，100000 → '1' */
function ratioTextOf(e6) {
  const s = String(Math.abs(e6)).padStart(7, '0')
  const intPart = s.slice(0, s.length - 6)
  const frac = s.slice(-6).replace(/0+$/, '')
  return (e6 < 0 ? '-' : '') + (frac ? `${intPart}.${frac}` : intPart)
}

function filterQuoteRows(rows, query) {
  const status = pick(query, 'status')
  if (status) {
    const want = String(status).split(',').map((s) => s.trim()).filter(Boolean)
    rows = rows.filter((x) => want.indexOf(x.status) >= 0)
  }
  const customerCode = pick(query, 'customerCode', 'customer_code')
  if (customerCode) rows = rows.filter((x) => String(x.customerCode).toUpperCase() === String(customerCode).trim().toUpperCase())
  const opportunityId = pick(query, 'opportunityId', 'opportunity_id')
  if (opportunityId) rows = rows.filter((x) => Number(x.opportunityId) === Number(opportunityId))
  const quoteType = pick(query, 'quoteType', 'quote_type')
  if (quoteType) rows = rows.filter((x) => x.quoteType === quoteType)
  const approvalStatus = pick(query, 'approvalStatus', 'approval_status')
  if (approvalStatus) rows = rows.filter((x) => approvalView(x, operatorNow(), false)?.status === approvalStatus)

  const fuzzy=(value,needle)=>String(value||'').toLowerCase().includes(String(needle||'').trim().toLowerCase())
  if(query.quoteNo)rows=rows.filter(x=>fuzzy(x.quoteNo,query.quoteNo))
  if(query.project)rows=rows.filter(x=>fuzzy(x.projectName,query.project))
  if(query.salesOwner)rows=rows.filter(x=>fuzzy(quoteSalesOwner(x).name,query.salesOwner))
  if (query.customer) rows = rows.filter(x => fuzzy(x.customerName,query.customer))
  if (query.createdFrom) rows = rows.filter(x => String(x.createTime).slice(0,10) >= query.createdFrom)
  if (query.createdTo) rows = rows.filter(x => String(x.createTime).slice(0,10) <= query.createdTo)
  const kw = pick(query, 'keyword')
  if (kw) {
    const k = String(kw).toLowerCase().trim()
    rows = rows.filter((x) =>
      [x.quoteNo, x.customerName, x.projectName, x.oppNo, x.contactName, x.createByName]
        .some((v) => String(v || '').toLowerCase().indexOf(k) >= 0))
  }
  if (query.salesOwnerId != null && query.salesOwnerId !== '') {
    rows = rows.filter(row => String(quoteSalesOwner(row).id ?? 0) === String(query.salesOwnerId))
  }
  return rows
}

/**
 * 报价单列表。
 * @param {object} q keyword / status / customerCode / opportunityId / quoteType / pageNum / pageSize
 */
export function listQuotes(q) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看报价单')
  const query = q || {}
  // 范围裁剪在查询出口：数组保持全量，写路径与单号流水不受影响
  const scoped = aliveQuotes().filter(row => quoteInScope(row, me) || assignedReviewer(row, me))
  let rows = filterQuoteRows(scoped, query)

  /* 新的在前：createTime 降序，同秒再按单号降序（保证翻页顺序稳定） */
  rows = rows.slice().sort((a, b) =>
    String(b.updateTime || b.createTime).localeCompare(String(a.updateTime || a.createTime)) || String(b.quoteNo).localeCompare(String(a.quoteNo)))

  const page = paginate(rows, query)
  const stats = {currentTotal:scoped.length,total:scoped.reduce((sum,q)=>sum+1+(q.revisionHistory?.length||0),0),issued:scoped.filter(x=>x.status==='ISSUED').length,accepted:scoped.filter(x=>x.status==='ACCEPTED').length,
    inFlightAmountFen:scoped.filter(x=>['DRAFT','ISSUED','ACCEPTED'].includes(x.status)).reduce((sum,x)=>sum+Number(x.amountInclTaxFen || 0),0)}
  const out = { code: 200, msg: '操作成功', rows: page.rows.map(q=>quoteView(q)), total: page.total, stats, filterOptions:{salesOwners:[...new Set(scoped.map(q=>quoteSalesOwner(q).name).filter(name=>!['未分配','-'].includes(name)))]} }
  /* 空态原因（与 listOpportunities 同一套三态规则）：
     只有「范围内一条都没有」时才给字段 —— 页面据此区分「系统真没有」与「不归你看」。
     筛选把结果筛空属于第三种情况（换条件），不给字段，否则页面会把"你搜不到"说成"你没权限"。 */
  if (page.total === 0) {
    const alive = aliveQuotes()
    const scoped = alive.filter((x) => quoteInScope(x, me))
    if (scoped.length === 0 && !alive.some(x => assignedReviewer(x, me))) out.emptyReason = alive.length === 0 ? 'NO_DATA' : 'OUT_OF_SCOPE'
  }
  return out
}

export function reportQuotes(query = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.report')) return denyCap(me, 'quote.report', '查看报价分析')
  const scoped = aliveQuotes().filter(row => quoteInScope(row, me))
  const rows = filterQuoteRows(scoped, query)
  const salesOwners = new Map()
  for (const row of scoped) {
    const owner = quoteSalesOwner(row)
    salesOwners.set(String(owner.id ?? 0), owner.id ? owner.name : '未分配')
  }
  if (query.trend) {
    const months = monthlyBuckets(query, { created: 0, firstIssued: 0 })
    for (const row of rows) {
      const created = months.get(reportMonth(row.createTime))
      if (created) created.created++
      // Include the archived versions when the current one is a draft or was issued again.
      const issued = [row, ...(row.revisionHistory || [])].map(item => reportMonth(item.issuedAt)).filter(Boolean).sort()[0]
      const firstIssued = months.get(issued)
      if (firstIssued) firstIssued.firstIssued++
    }
    return { code: 200, data: { trend: [...months.values()], salesOwners: Array.from(salesOwners, ([value, label]) => ({ value, label })) } }
  }
  const dimensions = {
    byStatus: row => [row.status, statusLabelOf(row.status)],
    byType: row => [row.quoteType, QUOTE_TYPES.find(type => type.value === row.quoteType)?.label || '—'],
    byOwner: row => {
      const value = String(quoteSalesOwner(row).id ?? 0)
      return [value, salesOwners.get(value)]
    },
    byMonth: row => {
      const value = String(row.createTime || '').slice(0, 7)
      return [value || '-', value || '—']
    },
  }
  const total = { count: 0, issued: 0, accepted: 0, inFlightFen: 0, contractedFen: 0 }
  const groups = Object.fromEntries(Object.keys(dimensions).map(key => [key, new Map()]))
  for (const row of rows) {
    const amount = Number(row.amountInclTaxFen || 0)
    const inFlightFen = ['DRAFT', 'ISSUED', 'ACCEPTED'].includes(row.status) ? amount : 0
    const contractedFen = row.status === 'CONTRACTED' ? amount : 0
    total.count++
    total.issued += Number(row.status === 'ISSUED')
    total.accepted += Number(row.status === 'ACCEPTED')
    total.inFlightFen += inFlightFen
    total.contractedFen += contractedFen
    for (const [key, groupBy] of Object.entries(dimensions)) {
      const [value, label] = groupBy(row)
      const bucket = groups[key].get(value) || { value, label, count: 0, inFlightFen: 0, contractedFen: 0 }
      bucket.count++
      bucket.inFlightFen += inFlightFen
      bucket.contractedFen += contractedFen
      groups[key].set(value, bucket)
    }
  }
  const statusOrder = QUOTE_STATUSES.map(status => status.value)
  const sorted = {
    byStatus: [...groups.byStatus.values()].sort((a, b) => statusOrder.indexOf(a.value) - statusOrder.indexOf(b.value)),
    byType: [...groups.byType.values()].sort((a, b) => a.value.localeCompare(b.value)),
    byOwner: [...groups.byOwner.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'zh-CN')),
    byMonth: [...groups.byMonth.values()].sort((a, b) => a.value.localeCompare(b.value)),
  }
  return { code: 200, data: { ...total, ...sorted, salesOwners: Array.from(salesOwners, ([value, label]) => ({ value, label })) } }
}

/** 报价单详情。返回副本：页面改表单不等于改库，只有 saveQuote 才落盘 */
export function getQuote(quoteNo) {
  const me=operatorNow()
  if(!canCap(me.role,'quote.view'))return denyCap(me,'quote.view','查看报价单')
  const root=quoteRoot(quoteNo)
  if(!root)return missingQuote(quoteNo)
  if(!quoteInScope(root,me) && !assignedReviewer(root,me))return denyOutOfScope()
  const key=quoteKey(quoteNo),historical=!!key.revision&&key.revision!==Number(root.revisionNo||1)
  if (historical && !quoteInScope(root, me)) return denyOutOfScope()
  const q=historical?(root.revisionHistory||[]).find(item=>Number(item.revisionNo||1)===key.revision):root
  if(!q)return fail(new AppError('Q-4001','该修订版不存在'))
  return {code:200,msg:'操作成功',data:quoteView(q,historical)}
}

export function listQuoteVersions(quoteNo){
  const me=operatorNow()
  if(!canCap(me.role,'quote.view'))return denyCap(me,'quote.view','查看报价历史版本')
  const root=quoteRoot(quoteNo)
  if(!root)return missingQuote(quoteNo)
  if(!quoteInScope(root,me) && !assignedReviewer(root,me))return denyOutOfScope()
  const history = quoteInScope(root, me) ? root.revisionHistory || [] : []
  return {code:200,rows:[...history.map(item=>quoteView(item,true)),quoteView(root)].sort((a,b)=>b.revisionNo-a.revisionNo)}
}

/** 同一主单号内对比两个已保存版本，沿用详情的范围检查。 */
export function compareQuoteVersions({fromRef,toRef}={}){
 const from=getQuote(fromRef);if(from.code!==200)return from
 const to=getQuote(toRef);if(to.code!==200)return to
 if(from.data.quoteNo!==to.data.quoteNo)return invalid('只能比较同一报价单的修订版本')
 if(from.data.revisionNo===to.data.revisionNo)return invalid('请选择两个不同的修订版本')
 const changes=quoteVersionChanges(from.data,to.data,quoteEnums().data)
 return {code:200,data:{from:from.data.revisionRef,to:to.data.revisionRef,changes,groups:groupQuoteVersionChanges(changes,from.data,to.data,quoteEnums().data)}}
}

/** 草稿反复编辑不增修订；发出后改价追加草稿版，原版内容、金额与附页永久归档。 */
export function createQuoteRevision(quoteNo,{reason,rowVersion,sourceRevisionRef,confirmRemovedModels=false}={}){
  const me=operatorNow()
  if(!canCap(me.role,'quote.revise'))return denyCap(me,'quote.revise','修订报价单')
  const q=findQuote(quoteNo)
  if(!q)return missingQuote(quoteNo)
  if(!quoteInScope(q,me))return denyOutOfScope()
  const bindingError = quoteBindingError(q, me)
  if (bindingError) return bindingError
  const opportunity = linkedQuoteOpportunity(q)
  const basis = opportunity.service_company_id ? quoteOpportunityBasis(opportunity) : null
  const source = sourceRevisionRef && q.revisionHistory?.find(item => quoteKey(sourceRevisionRef).no === q.quoteNo && quoteKey(sourceRevisionRef).revision === item.revisionNo)
  if (source && source.quoteType !== q.quoteType) return invalid('历史版本的报价类型与当前主单不同')
  if (sourceRevisionRef && (!source || !source.issuedAt)) return invalid('请选择本报价单已发出的历史修订')
  if (source && !canCap(me.role, 'quote.price') && source.lines.some(line => lineCoefficient(line) !== defaultCoefficient())) return denyCap(me, 'quote.price', '复用历史折扣')
  if (!(q.status === 'DRAFT' && (source || q.restoredFromRevision)) && !['ISSUED','ACCEPTED','REJECTED','EXPIRED','VOID'].includes(q.status))return invalid('普通草稿直接编辑，已转合同的报价不可修订')
  if(Number(rowVersion)!==Number(q.rowVersion))return fail(new AppError('Q-2002','报价单已变化，请刷新后重试'))
  const text=String(reason||'').trim()
  if(text.length<2)return invalid('修订原因至少 2 个字')
  const seedLines = source ? source.lines : q.lines
  if (basis && !confirmRemovedModels) {
    const models = new Set(basis.products.map(product => product.model))
    if (seedLines.some(line => !models.has(line.modelCode) && (line.repairCode || line.levelCode || line.workOrderNo || line.remark))) {
      return {...invalid('新修订将移除商机已经删除的型号，请确认后继续'),confirmQuoteChange:true}
    }
  }
  let lines, totals, needsPricingRefresh=false
  const inputs = basis ? syncQuoteQuantities(basis.products, seedLines, (modelCode, quantity) => ({
    modelCode, quantity, lineType:q.quoteType === 'REPAIR' ? 'REPAIR_ITEM' : 'MAINT_SERVICE', coefficient:defaultCoefficient(),
    ...(q.quoteType==='MAINT' && {serviceYears:defaultQuoteServiceYears(QUOTE_AGE_BANDS)}),
  }), {dropRemoved:true}) : seedLines
  try {
    const tax = basis?.taxRateBp ?? q.taxRateBp
    const priced = inputs.map((line,index) => basis && !quoteLineReady(line,q.quoteType)
      ? {line:{...quoteLineInputs(line),lineNo:index+1,taxRateBp:tax}}
      : priceOneLine(basis ? {...line,taxRateBp:tax} : line,index+1,q.quoteType,priceNow(),tax))
    lines=priced.map(item=>item.line)
    totals=summarize(priced.filter(item=>item.line.lineAmountFen != null),tax)
    needsPricingRefresh=Boolean(basis && (lines.some(line=>!quoteLineReady(line,q.quoteType)) || quantityDifferences(basis.products,lines).length))
  } catch(error) {
    if (!(error instanceof AppError)) throw error
    lines=basis ? inputs.map(quoteLineInputs) : clone(inputs);totals=basis ? summarize([],basis.taxRateBp) : {};needsPricingRefresh=true
  }
  const previous = quoteView(q)
  delete previous.isHistorical
  delete previous.internalMargin
  if (q.approval) previous.approval = clone(q.approval)
  q.revisionHistory=[...(q.revisionHistory||[]),previous]
  q.revisionNo=Number(q.revisionNo||1)+1;q.revisionId=`${q.quoteNo}:${q.revisionNo}`
  q.revisionReason=text;q.revisionCreatedAt=now();q.revisionBy=me.userId;q.revisionByName=me.name
  // 新修订记录从草稿开始；不修改归档版状态，不借状态机改变旧版。
  q.status='DRAFT';q.rowVersion=Number(q.rowVersion||1)+1;q.updateTime=now();q.updateBy=me.userId;q.updateByName=me.name
  q.lines=lines;Object.assign(q,totals);q.needsPricingRefresh=needsPricingRefresh
  for(const field of ['appendixSnapshot','companySnapshot','rejectReason','voidReason','issuedAt','acceptedAt','contractedAt'])delete q[field]
  delete q.restoredFromRevision
  delete q.approval
  if (source) {
    q.remark = source.remark || ''
    if (source.contactName) q.contactName = source.contactName
    if (source.contactPhone) q.contactPhone = source.contactPhone
  }
  const currentCompany = QUOTE_COMPANIES.list.find(item => item.id === q.companyId && item.enabled !== false)
  q.companyId = currentCompany?.id || QUOTE_COMPANIES.defaultId
  if (basis) {
    const {products, ...fields} = basis
    Object.assign(q,fields,{opportunityBasis:basis})
    const customer=fields.customerCode && getMesCustomer(fields.customerCode).data
    if (customer && !source) Object.assign(q,{contactName:customer.contactName || '',contactPhone:customer.contactPhone || ''})
  }
  q.validFrom = todayStr()
  q.validTo = addDays(q.validFrom, VALID_DAYS_BY_TYPE[q.quoteType])
  return {code:200,msg:`已生成 ${q.quoteNo} · v${q.revisionNo} 草稿，原版只读保留`,data:quoteView(q)}
}

function quoteBindingError(quote, me) {
  const opportunity = opportunities.find(row => !row.deleted && Number(row.oppId) === Number(quote.opportunityId))
  if (!opportunity || opportunity.is_draft) return invalid('请先关联正式商机')
  const expectedType = {维修:'REPAIR',维保:'MAINT'}[opportunity.project_type]
  if (expectedType && quote.quoteType !== expectedType) return invalid('报价类型须与商机项目类别一致')
  const main = opportunityMainQuote(quotes, opportunity)
  if (main && main !== quote) {
    if (!quoteInScope(main, me)) return denyOutOfScope()
    return { ...invalid('该商机已有报价主单，请在主单上继续操作'), existingQuoteRef: quoteView(main).revisionRef }
  }
  if (opportunity.status !== 'OPEN') return invalid('仅进行中的商机可以继续报价')
  return null
}

function registerMainQuote(opportunity, quote, operator) {
  if (opportunity.main_quote_no === quote.quoteNo && projectStage(opportunity) !== 'VERIFY') return
  const before = clone({ ...opportunity, pipeline_logs: undefined })
  opportunity.main_quote_no = quote.quoteNo
  if (projectStage(opportunity) === 'VERIFY') {
    opportunity.project_stage = 'QUOTE'
    opportunity.stage = 'QUOTE'
  }
  const at = now()
  opportunity.rowVersion = Number(opportunity.rowVersion || 1) + 1
  opportunity.updateTime = at
  opportunity.update_by = operator.userId
  opportunity.pipeline_logs = [...(opportunity.pipeline_logs || []), {
    id: nextId(), action: 'QUOTE', at, actorId: operator.userId, actorName: operator.name,
    before, after: clone({ ...opportunity, pipeline_logs: undefined }),
  }]
}

/**
 * 新建 / 更新报价单。
 * 无 quoteNo = 新建（要 quote.create）；有 quoteNo = 更新（要 quote.edit，且仅草稿）。
 *
 * ★ 整单覆盖语义：传了哪些就按传的算，没传的行=不要了（不是「合并」）。
 * ★ 金额、状态、单号、创建人一律后端生成：payload 里同名字段**不认**。
 */
export function saveQuote(payload) {
  return persistQuote(payload)
}

export function issueEditedQuote(payload) {
  return persistQuote(payload,true)
}

function persistQuote(payload, issue = false) {
  const d = clone(payload || {})
  const me = operatorNow()
  const quoteNo = String(d.quoteNo || '').trim()
  const isCreate = !quoteNo
  const cap = isCreate ? 'quote.create' : 'quote.edit'
  if (!canCap(me.role, cap)) return denyCap(me, cap, isCreate ? '新建报价单' : '修改报价单')

  /* 更新的前置校验放在取价**之前**：单子不存在或已发出，就不该先花一趟取价再报错，
     更不该算出新金额后才发现不让改（那时错误提示已经跑偏了）。 */
  const cur = isCreate ? null : findQuote(quoteNo)
  if (!isCreate) {
    if (!cur) return missingQuote(quoteNo)
    /* 范围门：读被挡住、写也必须挡 —— 否则「看不到却能改」，用户以为没成功、实际数据已经动了。
       顺序是 能力（上面）→ 范围（这里）→ 业务规则（状态/乐观锁）。 */
    if (!quoteInScope(cur, me)) return denyOutOfScope()
    if (approvalPending(cur)) return invalid('审批中，请撤回或退回后再编辑')
    if (cur.restoredFromRevision) return invalid('历史快照草稿可直接发出，修改请生成按最新配置取价的修订')
    if (cur.status !== EDITABLE) {
      return fail(new AppError('Q-4004',
        `报价单 ${cur.quoteNo} 当前状态「${statusLabelOf(cur.status)}」，`
        + `${cur.status === 'ISSUED' ? '已发出不可修改' : '非草稿不可修改'}（只有草稿可以编辑）`))
    }
    /* 乐观锁：**必传**（team-lead 裁决 A）。
       留成"不传就不校验"的后果很具体：两个人同时改同一张草稿，后保存的静默覆盖前者，
       而且没有任何痕迹——报价单上有金额和折扣，这种覆盖是要出事的。
       缺参用 Q-1004（调用方问题，改代码即可）；版本不符用 Q-2002（并发问题，重新加载即可）——
       两者处置不同，不能混成一个码。 */
    const rowVersion = pick(d, 'rowVersion', 'row_version')
    if (rowVersion === undefined) {
      return invalid(`更新必须携带 rowVersion（当前版本 ${cur.rowVersion}）：请用 getQuote 取最新版本号后再提交`)
    }
    if (Number(rowVersion) !== Number(cur.rowVersion)) {
      return fail(new AppError('Q-2002', `报价单 ${cur.quoteNo}（当前版本 ${cur.rowVersion}，你提交的是 ${rowVersion}）`))
    }
  }

  // 报价须绑定正式商机，已有绑定不可更换或清空。
  const hasOppKey='opportunityId' in d || 'opportunity_id' in d
  const rawOpp=hasOppKey?pick(d,'opportunityId','opportunity_id'):cur?.opportunityId
  const opportunityId=rawOpp==null||rawOpp===''?null:Number(rawOpp)
  if(cur?.opportunityId && Number(cur.opportunityId)!==opportunityId)return invalid('报价已绑定商机，不可更换或清空')
  if(rawOpp!=null&&rawOpp!==''&&(!Number.isSafeInteger(opportunityId)||opportunityId<=0))return invalid('关联商机编号无效')
  const linkedOpp=opportunityId?opportunities.find(o=>Number(o.oppId)===opportunityId&&!o.deleted):null
  if (!linkedOpp || linkedOpp.is_draft) return { ...invalid('请先关联正式商机'), field: 'opportunityId' }
  if (linkedOpp.status !== 'OPEN') return invalid('仅进行中的商机可以继续报价')
  if ((linkedOpp.service_company_id || me.role !== 'ASSISTANT') && !opportunityInScope(linkedOpp, me)) return denyOutOfScope()
  const main = opportunityMainQuote(quotes, linkedOpp)
  if (main && main !== cur) {
    if (!quoteInScope(main, me)) return denyOutOfScope()
    return { ...invalid('该商机已有报价主单，请在主单上继续操作'), existingQuoteRef: quoteView(main).revisionRef }
  }
  const basis = linkedOpp.service_company_id ? quoteOpportunityBasis(linkedOpp) : null
  if ((d.enforceOpportunityBasis || basis) && (!basis || ![600,1300].includes(Number(linkedOpp.tax_rate_bp)))) {
    return invalid('请先在商机补齐服务主体和 6% 或 13% 税率')
  }

  /* —— 客户：**编码选填，名称必填** ——
     口径（team-lead 裁决）：客户档案是「赢单转客户」才产生的，而报价发生在商机阶段，
     报价必然早于建档。把编码做成必填，等于逼人先造一个客户档案才能报价，顺序是反的。
     所以：
       · 不传编码 → 用调用方给的客户名（手输，≥2 字），只落名称快照
       · 传了编码 → 必须存在且有效；**名称一律取档案里的**，避免同一单上两个客户名
       · 更新时两个客户字段都没传 → 沿用原值（与商机字段同一口径：不传则保留，传空才清），
         否则「只改数量」这种更新会因为「客户名没了」被拦下，属误伤 */
  const hasCustomerKey = 'customerCode' in d || 'customer_code' in d
    || 'customerName' in d || 'customer_name' in d
  const rawCode = String(basis ? basis.customerCode : pick(d, 'customerCode', 'customer_code') || '').trim()
  let customerCode = ''
  let customerName = ''
  let archive = null
  if (!basis && !hasCustomerKey && cur) {
    customerCode = String(cur.customerCode || '')
    customerName = String(cur.customerName || '')
  } else if (rawCode) {
    const cust = getMesCustomer(rawCode)
    if (cust.code !== 200) return fail(new AppError('Q-4002', rawCode))
    if (Number(cust.data.valid) !== 1) return fail(new AppError('Q-4003', rawCode))
    archive = cust.data
    customerCode = archive.customerCode
    customerName = basis?.customerName || archive.customerName
  } else {
    customerName = String(basis ? basis.customerName : pick(d, 'customerName', 'customer_name') || '').trim()
    if (customerName.length < (basis ? 1 : 2)) {
      return invalid(`客户名称必填（至少 2 个字）；也可改传 customerCode 从客户档案带出。收到 ${JSON.stringify(customerName)}`)
    }
  }

  const oppNo=linkedOpp?.opp_no || ''
  const sourceLead=leads.find(lead=>Number(lead.leadId)===Number(linkedOpp?.lead_id))
  const owner=customerOwnerMap[customerCode]
  const opportunitySnapshot=cur?.opportunitySnapshot || (linkedOpp?{
    opportunityId:linkedOpp.oppId,opportunityNo:linkedOpp.opp_no,opportunityName:linkedOpp.opp_name,
    ownerId:linkedOpp.owner_user_id||null,ownerName:staffOf(linkedOpp.owner_user_id)?.name||linkedOpp.ownerName||'未分配',
    leadId:linkedOpp.lead_id||null,sourceClientId:linkedOpp.client_id||null,leadCode:sourceLead?.leadCode||'',
    customerCode:customerCode||'',followOwnerId:owner?.followOwnerId||null,signOwnerId:owner?.signOwnerId||null,
    boundAt:now(),boundBy:me.userId
  }:null)

  const defaultAssignee = [staffOf(linkedOpp.business_owner_id), staffOf(me.userId)].find(person => isQuoteAssignee(linkedOpp, person))
  if (basis && d.quoteOwnerId != null && d.quoteOwnerId !== '' && (!Number.isSafeInteger(Number(d.quoteOwnerId)) || Number(d.quoteOwnerId)<1)) return {...invalid('报价负责人无效'),field:'quoteOwnerId'}
  const quoteOwnerId = basis ? (Object.hasOwn(d,'quoteOwnerId') ? Number(d.quoteOwnerId) || null : cur ? quoteSalesOwner(cur).id : defaultAssignee?.userId ?? null) : null
  if (basis && !isQuoteAssignee(linkedOpp,staffOf(quoteOwnerId))) return {...invalid('请选择有权经办此商机的报价负责人'),field:'quoteOwnerId'}
  const salesOwnerId = basis ? quoteOwnerId : linkedOpp.owner_user_id || null
  const salesOwnerName = staffOf(salesOwnerId)?.name || (basis ? '—' : linkedOpp.ownerName || '未分配')

  /* 单据类型：新建必须给；更新不给就沿用库里的 —— 后面「行类型与单据类型配对」要用它，
     所以必须在取价之前定好，不能等落库时再兜。 */
  const inputType = String(pick(d, 'quoteType', 'quote_type') || '').trim()
  if (inputType && !isQuoteType(inputType)) {
    return invalid(`quoteType 必须是 ${QUOTE_TYPES.map((t) => t.value).join('/')}，收到 ${JSON.stringify(inputType)}`)
  }
  const quoteType = inputType || (cur ? cur.quoteType : '')
  const expectedType = {维修:'REPAIR',维保:'MAINT'}[linkedOpp.project_type]
  if (expectedType && quoteType !== expectedType) return invalid('报价类型须与商机项目类别一致')
  if (!quoteType) return invalid(`quoteType 必须是 ${QUOTE_TYPES.map((t) => t.value).join('/')}`)

  const taxRateBp = basis?.taxRateBp ?? (d.taxRateBp === undefined || d.taxRateBp === null || d.taxRateBp === ''
    ? QUOTE_DEFAULT_TAX_RATE_BP
    : Number(d.taxRateBp))
  if (!Number.isInteger(taxRateBp) || taxRateBp < 0 || taxRateBp > 10000) {
    return invalid(`taxRateBp 必须是 0–10000 的整数（基点），收到 ${JSON.stringify(d.taxRateBp)}`)
  }

  const validFrom = String(pick(d, 'validFrom', 'valid_from') || cur?.validFrom || todayStr())
  const validTo = String(pick(d, 'validTo', 'valid_to') || cur?.validTo || addDays(validFrom, VALID_DAYS_BY_TYPE[quoteType]))
  if (validTo < validFrom) return invalid(`validTo（${validTo}）不能早于 validFrom（${validFrom}）`)

  // —— 取价 + 算价：整单在这里一次算完，任何一行取不到价就整单失败（不留半张单） ——
  let rawLines = d.lines === undefined || d.lines === null ? [] : d.lines
  if (!Array.isArray(rawLines)) return invalid('lines 必须是数组')
  if (issue) {
    const validation = validateQuoteIssue({...d,opportunityId,quoteOwnerId,quoteType,taxRateBp,lines:rawLines})
    if (validation.code!==200) return validation
  }

  if (basis) {
    const allowedModels = new Set(basis.products.map(item => item.model))
    const usedWorkOrders = new Set()
    const usedSerials = new Set()
    const normalized = []
    for (const [index, raw] of rawLines.entries()) {
      const modelCode = String(raw?.modelCode || '').trim().toUpperCase()
      const quantity = Number(raw?.quantity)
      const badLine = msg => ({ ...invalid(msg), lineNo:index+1 })
      if (!allowedModels.has(modelCode)) return badLine('请选择商机需求中的型号')
      if (!Number.isSafeInteger(quantity) || quantity < 1) return badLine('数量须为正整数')
      const line = {...quoteLineInputs(raw),modelCode,quantity,taxRateBp}
      if (quoteType !== 'REPAIR') {
        for (const field of ['repairMode','workOrderNo','workOrderSnapshot','serialNo']) delete line[field]
      } else {
        line.serialNo = ''
        line.workOrderNo = String(raw.workOrderNo || '').trim().toUpperCase()
        if (line.workOrderNo) {
          line.repairMode='ORDER'
          const found = getMesWorkOrder(line.workOrderNo)
          if (found.code !== 200) return badLine(found.msg)
          const order = found.data
          const customerMatches = sameWorkOrderCustomer(order,customerCode,customerName)
          if (quantity !== 1 || modelCode !== order.modelCode || !customerMatches) return badLine('工单须与当前客户和型号一致，数量为 1')
          if (usedWorkOrders.has(line.workOrderNo)) return badLine('同一工单只能关联一条明细')
          const serialKey = String(order.serialNo || '').trim().toUpperCase()
          if (serialKey && usedSerials.has(serialKey)) return badLine(`序列号 ${order.serialNo} 已关联，同一 SN 不能重复`)
          if (!order.repairCode) return badLine('该工单没有有效的单一报价代码，请先补工单或维修代码配置')
          try {
            resolveRepairCodeRow(quotePriceDb(),{repairCode:order.repairCode,modelCode,asof:priceNow()})
          } catch (error) {
            if (!(error instanceof AppError)) throw error
            return badLine('工单的报价代码未生效或已停用，请先补工单或维修代码配置')
          }
          usedWorkOrders.add(line.workOrderNo)
          if (serialKey) usedSerials.add(serialKey)
          Object.assign(line,{repairCode:order.repairCode,serialNo:order.serialNo || '',workOrderSnapshot:order})
        } else {
          line.repairMode='CODE'
          delete line.workOrderSnapshot
        }
      }
      normalized.push(line)
    }
    rawLines = syncQuoteQuantities(basis.products,normalized,(modelCode,quantity) => ({
      modelCode,quantity,lineType:quoteType === 'REPAIR' ? 'REPAIR_ITEM' : 'MAINT_SERVICE',taxRateBp,coefficient:defaultCoefficient(),
      ...(quoteType==='MAINT' && {serviceYears:defaultQuoteServiceYears(QUOTE_AGE_BANDS)}),
    }))
  } else if (quoteType === 'REPAIR') {
    const seenSerials = new Set()
    for (const [index, raw] of rawLines.entries()) {
      const sn = String(raw?.serialNo || '').trim().toUpperCase()
      if (!sn) continue
      if (seenSerials.has(sn)) return { ...invalid(`序列号 ${raw.serialNo} 重复，同一 SN 不能重复`), lineNo: index + 1 }
      seenSerials.add(sn)
    }
  }

  /* 改折扣的权限闸门放在取价之前：没有 quote.price 的角色只要有一行系数 ≠ 100 就整单拒。
     助理能建单、能录明细，但只能按原价 —— 否则他能造一张低价单让销售发出。
     闸门先于「折扣范围」校验：没权限的人不该看到「折扣超范围」这种误导性提示。 */
  if (!canCap(me.role, 'quote.price')) {
    const discounted = rawLines.findIndex((raw) => lineCoefficient(raw || {}) !== defaultCoefficient())
    if (discounted >= 0) {
      const r = denyCap(me, 'quote.price', '改折扣')
      return { ...r, msg: `${r.msg}：第 ${discounted + 1} 行折扣为 ${lineCoefficient(rawLines[discounted] || {})}，非原价（100）需由销售或负责人录入` }
    }
  }

  const asof = priceNow() // 取价基准时点 = 保存时点（原系统 D16 口径）
  let lines
  let totals
  try {
    const priced = rawLines.map((raw, i) => basis && !quoteLineReady(raw,quoteType)
      ? {line:{...raw,lineNo:i+1}}
      : priceOneLine(clone(raw || {}), i + 1, quoteType, asof,taxRateBp))
    lines = priced.map((p) => p.line)
    totals = summarize(priced.filter(item=>item.line.lineAmountFen != null), taxRateBp)
  } catch (e) {
    // 分类错误的异常 → 带 bizCode 的响应；非业务异常继续抛，不吞
    if (e instanceof AppError) return fail(e)
    throw e
  }

  /* 联系人/电话：页面填了就用页面的；没填才回落到客户档案（没传编码时没有档案可回落，
     就留空 —— 不拿客户名去猜联系人） */
  const contactName = String(pick(d, 'contactName', 'contact_name') || (archive && archive.contactName) || '').trim()
  const contactPhone = String(pick(d, 'contactPhone', 'contact_phone') || (archive && archive.contactPhone) || '').trim()
  const projectName = String(basis?.projectName ?? d.projectName ?? cur?.projectName ?? '').trim()
  if ('projectName' in d && !projectName) return invalid('项目名称必填')
  if (contactPhone && !/^[0-9-]{7,20}$/.test(contactPhone)) return invalid('电话须为 7–20 位数字或横线')
  const workOrderNo = !basis && quoteType==='REPAIR'?String(d.workOrderNo ?? cur?.workOrderNo ?? '').trim():''
  let workOrderSnapshot=null
  if(workOrderNo){
    const result=getMesWorkOrder(workOrderNo)
    if(cur?.workOrderNo===workOrderNo)workOrderSnapshot=cur.workOrderSnapshot || (result.code===200?result.data:{workOrderNo,source:'LEGACY'})
    else if(result.code!==200)return result
    else workOrderSnapshot=result.data
    if(customerCode&&workOrderSnapshot.customerCode&&customerCode!==workOrderSnapshot.customerCode)return {...invalid('工单客户与报价客户不一致，请重新选择工单'),field:'workOrderNo'}
  }
  const remark = String(d.remark || '').trim()
  const companyId = String(basis?.companyId || pick(d, 'companyId', 'company_id') || (cur && cur.companyId) || QUOTE_COMPANIES.defaultId || '')
  const company = QUOTE_COMPANIES.list.find((x) => x.id === companyId && x.enabled !== false)
  if (!company) return invalid(`请选择有效服务主体：${companyId || '未选择'}`)
  if (issue && !(Number(totals.amountInclTaxFen)>0)) return issueProblemsResult([{field:'amount',msg:'含税合计须大于 0 元'}])

  if (issue && basis) return invalid('请先保存并完成本修订报价的审批，再发出已保存版本')

  if (isCreate) {
    const no = nextQuoteNo()
    if (quotes.some((x) => String(x.quoteNo) === no)) {
      /* 理论上不可达（流水取最大值 +1）；真撞上说明并发或数据被手工改过 —— 这是**系统错**，
         不是「版本冲突」（后者是两个人正常编辑同一张单）。用 Q-9999 才不会把
         「单据被别人改过」和「单号撞了」混成同一个码，两者的处置也不同。 */
      return fail(new AppError('Q-9999', `单号 ${no} 已存在（流水冲突，疑似数据被手工修改），请刷新后重试`))
    }
    const rec = {
      quoteNo: no,
      quoteType,
      status: 'DRAFT', // 新建只能是草稿：状态不接受前端指定
      customerCode,
      customerName,
      companyId,
      opportunityId,
      oppNo, opportunitySnapshot, salesOwnerId, salesOwnerName,
      ...(basis && {opportunityBasis:basis, quoteOwnerId, quoteOwnerName:salesOwnerName}),
      contactName,
      contactPhone,
      projectName, workOrderNo, workOrderSnapshot,
      validFrom,
      validTo,
      taxRateBp,
      ...totals,
      lines,
      remark,
      rowVersion: 1,
      createBy: me.userId,
      createByName: me.name,
      createTime: now(),
      updateTime: now(),
      updateBy: me.userId,
      updateByName: me.name,
      deleted: 0,
    }
    quotes.unshift(rec)
    registerMainQuote(linkedOpp, rec, me)
    if (issue) {
      freezeIssuedQuote(rec,me)
      return {code:200,msg:`已发出 ${no}`,data:quoteView(rec)}
    }
    return { code: 200, msg: `已创建 ${no}`, data: quoteView(rec) }
  }

  // —— 更新（cur 已在前置校验里取到且确认是草稿）——
  const q = cur
  if (basis) Object.assign(q,{opportunityBasis:basis,quoteOwnerId,quoteOwnerName:salesOwnerName})
  q.opportunitySnapshot=opportunitySnapshot
  q.salesOwnerId=salesOwnerId
  q.salesOwnerName=salesOwnerName
  q.companyId = companyId

  /* 草稿金额变化提示：**只在「输入没变、钱变了」时才给** —— 那说明是费率/价格版本被改过，
     不是用户自己动了数量或折扣。
     场景：销售昨天报 21.6 万给客户，今天管理员调了费率；他打开草稿改个备注再保存，
     金额自己变成 23 万——客户那边有口头承诺，单子对不上。所以必须让他看见。
     为什么不用「合计变了就提示」：用户改数量时合计也会变，那时弹「费率已更新」就是喊狼来了，
     喊几次之后真正的那次也没人看。 */
  const prevLines = Array.isArray(cur.lines) ? cur.lines : []
  const sameInputs = (a, b) => String(a.lineType) === String(b.lineType)
    && String(a.modelCode || '') === String(b.modelCode || '')
    && (a.serviceYears == null ? null : Number(a.serviceYears)) === (b.serviceYears == null ? null : Number(b.serviceYears))
    && String(a.levelCode || '') === String(b.levelCode || '')
    && String(a.repairCode || '') === String(b.repairCode || '')
    && Number(a.quantity) === Number(b.quantity)
    && Number(a.coefficient) === Number(b.coefficient)
  const priceChangedLines = lines.map((l) => {
    const prev = prevLines.find((x) => Number(x.lineNo) === Number(l.lineNo))
    if (!prev || !sameInputs(l, prev)) return null
    if (Number(prev.lineAmountFen) === Number(l.lineAmountFen)) return null
    return { lineNo: l.lineNo, fromLineAmountFen: prev.lineAmountFen, toLineAmountFen: l.lineAmountFen }
  }).filter(Boolean)
  const priceChangeNotice = priceChangedLines.length
    ? {
      message: `费率已更新：本单含税合计由 ¥${fenToYuan(cur.amountInclTaxFen)} 变为 ¥${fenToYuan(totals.amountInclTaxFen)}`
        + `（取价时点 ${asof}）；请确认是否仍按此价报给客户`,
      fromAmountInclTaxFen: cur.amountInclTaxFen,
      toAmountInclTaxFen: totals.amountInclTaxFen,
      priceAsOfAt: asof,
      lines: priceChangedLines,
    }
    : null

  q.quoteType = quoteType
  q.customerCode = customerCode
  q.customerName = customerName
  if (hasOppKey) {
    q.opportunityId = opportunityId
    q.oppNo = oppNo
  }
  q.projectName = projectName
  q.workOrderNo = workOrderNo
  q.workOrderSnapshot = workOrderSnapshot
  q.contactName = contactName
  q.contactPhone = contactPhone
  q.validFrom = validFrom
  q.validTo = validTo
  q.taxRateBp = taxRateBp
  Object.keys(totals).forEach((k) => { q[k] = totals[k] })
  q.lines = lines
  q.remark = remark
  if (q.approval?.status === 'APPROVED' && JSON.stringify(q.approval.snapshot) !== JSON.stringify(approvalSnapshot(q))) {
    q.approval.status = 'STALE'
    q.approval.events.push({ id: nextId(), status: 'STALE', by: me.name, at: now(), reason: '报价内容已变更' })
  }
  q.rowVersion = Number(q.rowVersion || 1) + 1
  q.updateTime = now()
  q.updateBy = me.userId
  q.updateByName = me.name
  delete q.needsPricingRefresh
  registerMainQuote(linkedOpp, q, me)
  if (issue) {
    freezeIssuedQuote(q,me)
    return {code:200,msg:`已发出 ${q.quoteNo}`,data:quoteView(q)}
  }
  const saved = quoteView(q)
  // 提示挂在响应上，不落库：它描述的是「这一次保存发生了什么」，不是单据属性
  if (priceChangeNotice) saved.priceChangeNotice = priceChangeNotice
  return { code: 200, msg: `已保存 ${q.quoteNo}`, data: saved }
}

/** 发出：DRAFT → ISSUED。校验至少有 1 行明细且金额非零（空单不许发给客户） */
function collectQuoteIssueProblems(input, { basis, me, reprice = false } = {}) {
  const problems = []
  const add = (field,msg,lineNo) => problems.push({field,msg,...(lineNo && {lineNo})})
  const lines = Array.isArray(input.lines) ? input.lines : []
  if (!lines.length) add('lines','请至少添加一条报价明细')
  if (basis && lines.length) {
    for (const difference of quantityDifferences(basis.products,lines.filter(Boolean))) {
      add('quantity',`${difference.model}：商机需求 ${difference.requested} 台，报价明细 ${difference.quoted} 台`)
    }
  }
  const asof = priceNow()
  const orderRows = new Map()
  const serialRows = new Map()
  let amount = 0
  lines.forEach((line,index) => {
    const no = index + 1
    const rowIssue = (field,msg) => add(field,msg,no)
    if (!line || typeof line!=='object') return rowIssue('lines','明细为空')
    const start = problems.length
    let pricingLine = line
    const quantity = Number(line.quantity)
    if (!line.modelCode && (basis || input.quoteType!=='REPAIR')) rowIssue('modelCode','请选择型号')
    if (!Number.isSafeInteger(quantity) || quantity < 1) rowIssue('quantity','数量须为正整数')
    if (basis && line.modelCode && !basis.products.some(item=>item.model===line.modelCode)) rowIssue('modelCode','该型号已不在商机需求中')
    const coefficient = lineCoefficient(line)
    if (!Number.isFinite(coefficient) || coefficient<COEF_MIN || coefficient>COEF_MAX) {
      rowIssue('coefficient',`折扣率须为 ${COEF_MIN}%–${COEF_MAX}%`)
    }
    if (coefficient<100 && String(line.discountReason||'').trim().length<2) rowIssue('discountReason','请填写议价理由（至少 2 个字）')
    if (reprice && !canCap(me.role,'quote.price') && coefficient!==defaultCoefficient()) rowIssue('coefficient','当前账号无权调整折扣率')
    if (reprice && !basis && line.taxRateBp!==undefined && (line.taxRateBp===null || line.taxRateBp==='' || !Number.isInteger(Number(line.taxRateBp)) || Number(line.taxRateBp)<0 || Number(line.taxRateBp)>10000)) {
      rowIssue('taxRateBp','税率须为 0%–100%，最多保留两位小数')
    }
    if (input.quoteType==='REPAIR') {
      let repairCode = String(line.repairCode||'').trim()
      const orderNo = String(line.workOrderNo||'').trim().toUpperCase()
      if (basis && orderNo) {
        const entries = orderRows.get(orderNo) || []
        entries.push(no)
        orderRows.set(orderNo,entries)
        const found = getMesWorkOrder(orderNo)
        if (found.code!==200) rowIssue('workOrderNo',found.msg)
        else {
          const order = found.data
          if (!sameWorkOrderCustomer(order,basis.customerCode,basis.customerName)) rowIssue('workOrderNo','所选工单与商机客户不一致')
          if (order.modelCode!==line.modelCode) rowIssue('workOrderNo','所选工单与本行型号不一致')
          if (quantity!==1) rowIssue('quantity','按工单报价时数量须为 1 台')
          const serialNo = String(order.serialNo || '').trim()
          if (serialNo) {
            const snKey = serialNo.toUpperCase()
            serialRows.set(snKey, [...(serialRows.get(snKey) || []), no])
          }
          if ((!reprice || line.serialNo != null) && String(line.serialNo || '').trim()!==serialNo) rowIssue('serialNo','工单序列号（SN）不一致，请重新选择工单')
          if (!order.repairCode) rowIssue('repairCode','该工单缺少报价代码，请重新选择工单')
          else {
            if ((!reprice || line.repairCode != null) && repairCode!==order.repairCode) rowIssue('repairCode','未带出正确的报价代码，请重新选择工单')
            repairCode = order.repairCode
            pricingLine = {...line,repairCode,serialNo}
          }
        }
      } else {
        const manualSn = String(line.serialNo || '').trim()
        if (manualSn) {
          const snKey = manualSn.toUpperCase()
          serialRows.set(snKey, [...(serialRows.get(snKey) || []), no])
        }
        if (!repairCode) rowIssue('repairCode','请选择维修报价代码')
      }
      if (repairCode && line.modelCode && !input.restoredFromRevision) {
        try { resolveRepairCodeRow(quotePriceDb(),{repairCode,modelCode:line.modelCode,asof}) }
        catch (error) {
          if (!(error instanceof AppError)) throw error
          rowIssue('repairCode','维修报价代码未生效、已停用或不适用该型号，请检查报价配置')
        }
      }
    } else if (input.quoteType==='MAINT' && !input.restoredFromRevision) {
      if (!line.levelCode) rowIssue('levelCode','请选择服务档位')
      try { deriveAgeBand(Number(line.serviceYears),QUOTE_AGE_BANDS) }
      catch (error) {
        if (!(error instanceof AppError)) throw error
        rowIssue('serviceYears','使用年限不在配置区间内')
      }
    }
    if (reprice && problems.length===start) {
      try {
        const pricedInput = basis ? {...pricingLine,taxRateBp:basis.taxRateBp} : pricingLine
        amount += priceOneLine(pricedInput,no,input.quoteType,asof,input.taxRateBp).line.lineAmountFen
      }
      catch (error) {
        if (!(error instanceof AppError)) throw error
        const failure = fail(error)
        rowIssue(failure.field || 'pricing',failure.msg.replace(new RegExp(`第 ${no} 行[：:] *`),''))
      }
    }
  })
  for (const [orderNo, entries] of orderRows) {
    if (entries.length<2) continue
    entries.forEach(no=>add('workOrderNo',`工单 ${orderNo} 重复关联，同一工单只能使用一次`,no))
  }
  for (const [sn, entries] of serialRows) {
    if (entries.length<2) continue
    entries.forEach(no=>add('serialNo',`序列号 ${sn} 重复关联，同一 SN 不能重复`,no))
  }
  if (!problems.length && !(Number(reprice ? amount : input.amountInclTaxFen)>0)) add('amount','含税合计须大于 0 元')
  return problems
}

function issueProblemsResult(problems) {
  if (!problems.length) return {code:200}
  const first=problems[0]
  return {...fail(new AppError('Q-2004',first.msg)),...first,issues:problems}
}

export function validateQuoteIssue(input) {
  const validation = validateQuoteForIssue(input)
  if (validation.code !== 200 || typeof input !== 'string') return validation
  return quoteApprovalIssueError(findQuote(input)) || validation
}

function validateQuoteForIssue(input) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.issue')) return denyCap(me, 'quote.issue', '发出报价单')
  if (typeof input !== 'string') {
    if (!input || typeof input!=='object') return invalid('请提供要发出的报价')
    const opportunity = opportunities.find(row=>!row.deleted && Number(row.oppId)===Number(input.opportunityId))
    if (opportunity && !opportunityInScope(opportunity,me) && (opportunity.service_company_id || me.role!=='ASSISTANT')) return denyOutOfScope()
    const basis = opportunity?.service_company_id ? quoteOpportunityBasis(opportunity) : null
    const problems = []
    if (!opportunity || opportunity.is_draft || opportunity.status!=='OPEN') problems.push({field:'opportunityId',msg:'请选择进行中的正式商机'})
    if (opportunity && (!basis || ![600,1300].includes(Number(opportunity.tax_rate_bp))) && input.enforceOpportunityBasis) {
      problems.push({field:'companyId',msg:'请先在商机补齐服务主体，并确认税率为 6% 或 13%'})
    } else if (basis && !QUOTE_COMPANIES.list.some(company=>company.id===basis.companyId && company.enabled!==false)) {
      problems.push({field:'companyId',msg:'商机的服务主体已停用或不存在，请回商机更新'})
    }
    if (basis && !isQuoteAssignee(opportunity,staffOf(input.quoteOwnerId))) problems.push({field:'quoteOwnerId',msg:'请选择有权经办此商机的报价负责人'})
    if (input.contactPhone && !/^[0-9-]{7,20}$/.test(input.contactPhone)) problems.push({field:'contactPhone',msg:'电话须为 7–20 位数字或横线'})
    if ('validFrom' in input || 'validTo' in input) {
      if (!input.validFrom || !input.validTo) problems.push({field:'validTo',msg:'请选择报价的开始日期和结束日期'})
      else if (input.validTo<input.validFrom) problems.push({field:'validTo',msg:'报价结束日期不能早于开始日期'})
    }
    return issueProblemsResult([...problems,...collectQuoteIssueProblems(input,{basis,me,reprice:true})])
  }
  const q = findQuote(input)
  if (!q) return missingQuote(input)
  if (!quoteInScope(q, me)) return denyOutOfScope()

  const bindingError = quoteBindingError(q, me)
  if (bindingError) return bindingError

  /* 顺序：状态 → 明细 → 金额，全部通过才落状态。
     先落状态再校验就得回滚，而 mock 里没有事务 —— 宁可不写，也不写一半。 */
  try {
    assertTransition(q, 'ISSUED')
  } catch (e) {
    if (e instanceof AppError) return fail(e)
    throw e
  }
  const opportunity = linkedQuoteOpportunity(q)
  const basis = opportunity.service_company_id ? quoteOpportunityBasis(opportunity) : null
  const problems = []
  if (basis) {
    if (![600,1300].includes(Number(opportunity.tax_rate_bp))) problems.push({field:'taxRateBp',msg:'请先在商机补齐 6% 或 13% 税率'})
    if (!isQuoteAssignee(opportunity,staffOf(q.quoteOwnerId))) problems.push({field:'quoteOwnerId',msg:'请选择有权经办此商机的报价负责人'})
    const differences = quoteChanges(q,opportunity)
    if (differences?.fields.length) problems.push({field:'opportunityId',msg:'商机基础资料已变更，请打开报价编辑页同步'})
  }
  const lineProblems = collectQuoteIssueProblems(q,{basis})
  if (q.needsPricingRefresh && !lineProblems.some(problem=>problem.lineNo)) problems.push({field:'pricing',msg:'请编辑并重新保存本修订版明细后再发出'})
  return issueProblemsResult([...problems,...lineProblems])
}

export function issueQuote(quoteNo, { rowVersion } = {}) {
  const validation = validateQuoteIssue(quoteNo)
  if (validation.code!==200) return validation
  const q = findQuote(quoteNo)
  if (rowVersion != null && rowVersion !== q.rowVersion) return fail(new AppError('Q-2002', '报价已变化，请刷新后重试'))
  const me = operatorNow()
  freezeIssuedQuote(q,me)
  return { code: 200, msg: `已发出 ${q.quoteNo}`, data: { quoteNo: q.quoteNo, status: q.status, issuedAt: q.issuedAt } }
}

function quoteDocumentSnapshots(q) {
  if (q.restoredFromRevision) return clone({ companySnapshot: q.companySnapshot, appendixSnapshot: q.appendixSnapshot })
  return {
    appendixSnapshot: {
      serviceAppendix: QUOTE_SERVICE_CONTENT.map(group => serviceTemplate(group, QUOTE_SERVICE_LEVELS.find(level => level.code === group.levelCode)?.name)),
      inspectionTemplate: inspectionTemplate(QUOTE_POLICY.inspection_template, QUOTE_INSPECTION_STANDARD),
      inspectionStandard: clone(QUOTE_INSPECTION_STANDARD),
    },
    companySnapshot: clone(QUOTE_COMPANIES.list.find(x => x.id === q.companyId) || QUOTE_COMPANIES.list.find(x => x.id === QUOTE_COMPANIES.defaultId) || {}),
  }
}

function freezeIssuedQuote(q,me) {
  const documents = q.approval?.documents || quoteDocumentSnapshots(q)
  setQuoteStatus(q, 'ISSUED', me)
  Object.assign(q, clone(documents))
}

/**
 * 客户反馈类流转（接受 / 拒绝 / 转合同 / 作废）的公共实现。
 *
 * 为什么要一个公共实现：四个动作的骨架完全一样（权限 → 单据存在 → 状态机 → 落状态），
 * 各写一遍就一定会有一处忘了 assertTransition，那一处就能把已拒绝的单再「接受」回来。
 * 差异只有三处：目标状态、能力键、是否必填原因。
 *
 * @param {object} opts { to, cap, label, reasonKey, needReason, missingCode }
 */
function moveQuote(quoteNo, opts) {
  const me = operatorNow()
  if (!canCap(me.role, opts.cap)) return denyCap(me, opts.cap, opts.label)

  const q = findQuote(quoteNo)
  if (!q) return missingQuote(quoteNo)

  if (!quoteInScope(q,me)) return denyOutOfScope()
  if (approvalPending(q)) return invalid('请撤回或退回审批后再操作')
  if (opts.to !== 'CONTRACTED' && linkedQuoteOpportunity(q)?.status === 'WIN') return invalid('关联商机已签约，报价已锁定')
  // 状态先判：状态不允许时，说「原因没填」是误导（先让人看到真正拦住他的那句）
  try {
    assertTransition(q, opts.to)
  } catch (e) {
    if (e instanceof AppError) return fail(e)
    throw e
  }

  let reason = ''
  if (opts.needReason) {
    reason = String(pick(opts.payload || {}, 'reason', opts.reasonKey) || '').trim()
    if (reason.length < 2) {
      return fail(new AppError(opts.missingCode || 'Q-1004',
        `${opts.label}必须填写原因（至少 2 个字），收到 ${JSON.stringify(reason)}`))
    }
  }

  setQuoteStatus(q, opts.to, me)
  if (reason) q[opts.reasonKey] = reason
  return { code: 200, msg: `${opts.label}已登记 ${q.quoteNo}`, data: { quoteNo: q.quoteNo, status: q.status, [opts.reasonKey]: q[opts.reasonKey] || '' } }
}

/** 客户接受：ISSUED → ACCEPTED */
export function acceptQuote(quoteNo) {
  const res = moveQuote(quoteNo, { to: 'ACCEPTED', cap: 'quote.accept', label: '客户接受' })
  if (res.code === 200) {
    const q = findQuote(quoteNo)
    if (q?.quoteType === 'REPAIR') {
      q.mesRepairStartedAt = q.acceptedAt
      res.msg = `${res.msg}（已通知 MES 开始维修并启动 SLA 时效计时）`
      res.data.mesRepairStartedAt = q.mesRepairStartedAt
    }
  }
  return res
}

/** 客户拒绝：ISSUED → REJECTED，必填原因（丢单分析要用，Q-2005 就是为它定义的） */
export function rejectQuote(quoteNo, payload) {
  return moveQuote(quoteNo, {
    to: 'REJECTED', cap: 'quote.reject', label: '客户拒绝', reasonKey: 'rejectReason', needReason: true, missingCode: 'Q-2005', payload,
  })
}

/** 转合同：ACCEPTED → CONTRACTED（只有客户接受过的单能进） */
export function contractQuote(quoteNo, transaction) {
  if (transaction !== OPPORTUNITY_SIGNING) {
    const found = getQuote(quoteNo)
    if (found.code !== 200) return found
    return invalid('请在关联商机中登记签约')
  }
  return moveQuote(quoteNo, { to: 'CONTRACTED', cap: 'quote.contract', label: '转合同' })
}

/** 作废：任意非终态 → VOID，必填原因（DDL 对 VOID 强制要求 void_reason） */
export function voidQuote(quoteNo, payload) {
  return moveQuote(quoteNo, {
    to: 'VOID', cap: 'quote.void', label: '作废', reasonKey: 'voidReason', needReason: true, payload,
  })
}

/** 删除：仅草稿。软删 —— 单据留档，流水不回收，删错了还能查出来 */
export function deleteQuote(quoteNo) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.delete')) return denyCap(me, 'quote.delete', '删除报价单')
  const q = findQuote(quoteNo)
  if (!q) return missingQuote(quoteNo)
  if (!quoteInScope(q, me)) return denyOutOfScope()
  if (linkedQuoteOpportunity(q)?.status === 'WIN') return invalid('关联商机已签约，报价已锁定')
  if (approvalPending(q)) return invalid('请撤回或退回审批后再删除')
  if(q.revisionHistory?.length)return invalid('已有已发历史版本的报价不可整单删除，请作废当前修订草稿，历史版本将继续保留')
  if (q.status !== EDITABLE) {
    return fail(new AppError('Q-4005',
      `报价单 ${q.quoteNo} 当前状态「${statusLabelOf(q.status)}」（已发出的请走作废）`))
  }
  q.deleted = 1
  q.deletedAt = now()
  q.deletedBy = me.userId
  q.deletedByName = me.name
  q.updateTime = q.deletedAt
  return { code: 200, msg: `已删除 ${q.quoteNo}`, data: { quoteNo: q.quoteNo } }
}

/** 某商机下的全部报价单（商机详情页签用） */
export function listQuotesByOpportunity(oppId) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看报价单')
  const allRows = aliveQuotes().filter((q) => Number(q.opportunityId) === Number(oppId))
  const rows = allRows
    .filter((x) => quoteInScope(x, me)) // 商机详情的报价记录也不能越界看到不属于自己的单
    .sort((a, b) => String(b.updateTime || b.createTime).localeCompare(String(a.updateTime || a.createTime))
      || String(b.quoteNo).localeCompare(String(a.quoteNo)))
  return {
    code: 200,
    msg: '操作成功',
    rows: rows.map(q => ({
      ...getQuote(q.quoteNo).data,
      isOpportunityMain: opportunityMainQuote(quotes, opportunities.find(o => Number(o.oppId) === Number(oppId)) || {oppId}) === q,
    })),
    ...(rows.length ? {} : { emptyReason: allRows.length ? 'OUT_OF_SCOPE' : 'NO_DATA' }),
  }
}

/* 供页面渲染按钮用：某状态下能做什么（前端不许自己再写一份流转表） */
export function quoteActions(status) {
  const to = QUOTE_TRANSITIONS[String(status || '')] || []
  return {
    canEdit: status === EDITABLE,
    canDelete: status === EDITABLE,
    canIssue: to.indexOf('ISSUED') >= 0,
    canAccept: to.indexOf('ACCEPTED') >= 0,
    canReject: to.indexOf('REJECTED') >= 0,
    canContract: to.indexOf('CONTRACTED') >= 0,
    canVoid: to.indexOf('VOID') >= 0,
    next: to.slice(),
  }
}

/* ============================================================
 * 报价配置（费率矩阵 / 维修报价代码）—— 写入口
 *
 * ★ 铁律：**改配置只能「追加生效版本」或「停用」，永远不 UPDATE 数值、永远不 DELETE。**
 *   理由不是洁癖：报价单行上存着 priceAsOfAt / priceSourceRefId / rateSnapshotE6，
 *   `priceSourceRefId` 正指着被改的那条 id。改掉 id 里的内容 = 篡改留痕，
 *   「当时按什么价算的」就失去物证。所以本文件**只导出 insert / retire 两个写入口**，
 *   没有 update/delete —— 不是忘了写，是故意不提供。
 *
 * ★ 历史单金额为什么不会跟着变：行金额（unitPriceStdFen/lineAmountFen）落库即冻结，
 *   任何配置变更都不回写它们。这是既有事实，不需要新机制保护。
 *   唯一会「变」的是**未发出的草稿**——它重新保存时会按新价重算，这正确但需要提示，
 *   见 saveQuote 里的 priceChangeNotice。
 *
 * ★ 配置页显示什么：一律以 asof=当前时刻调 `resolveRateRow`（与报价取价**同一个函数**）
 *   命中那一行。配置页与报价页不可能各显示一个价 —— 这是本模块最想保住的一致性。
 * ============================================================ */

/** DDL CHECK 同源：费率上限 10%（100000 e-6） */
const RATE_E6_MAX = 100000
/** 表格展示口径：一天内多次调价时按 生效时点 desc、id desc（与取价排序同序） */
const byEffectiveDesc = (a, b) => (String(a.effective_at) === String(b.effective_at)
  ? Number(b.id) - Number(a.id)
  : (String(a.effective_at) > String(b.effective_at) ? -1 : 1))

const normalizeEffectiveAt = (v) => {
  const s = String(v || '').trim()
  if (!s) return priceNow()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return `${s} 00:00:00`
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) return s
  return null
}

/** 市场价版本列表：配置页按型号展示，报价引擎仍统一从同一张价目表取价。 */
export function listPriceVersions(modelId, options = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看整机市场价')
  const rows = QUOTE_PRICE_LIST
    .filter((r) => r.status !== 'DELETED' && (modelId === undefined || modelId === null || modelId === '' || Number(r.model_id) === Number(modelId)))
    .slice().sort(byEffectiveDesc)
  const asof = normalizeEffectiveAt(options.asof || priceNow())
  if (!asof) return invalid('取价时点格式不正确')
  // 与报价取价使用同一个 resolver；未来版本不会参与当前市场价。
  const current = Number(modelId) > 0 && rows.some(r => r.status === 'ACTIVE' && r.effective_at <= asof)
    ? resolvePriceRow(quotePriceDb(), { modelId, asof }) : null
  const latestPending = rows.find(r => r.status === 'ACTIVE' && r.effective_at > asof)
  return { code: 200, msg: '操作成功', data: { asof, currentPrice: current ? clone(current) : null }, rows: rows.map(row => {
    const priceState = row.status !== 'ACTIVE' ? 'DISABLED' : row.id === current?.id ? 'CURRENT' : row.effective_at > asof ? 'PENDING' : 'HISTORY'
    const isLatestPending = row.id === latestPending?.id
    return { ...clone(row), priceState, isLatestPending, priceStateLabel: isLatestPending ? '最新 · 待生效' : ({ DISABLED: '已停用', CURRENT: '当前生效', PENDING: '待生效', HISTORY: '历史版本' })[priceState] }
  }) }
}

/** 按旧报价原型的交互新增市场价版本（不设置“停用”按钮，旧版本留作历史）。 */
export function savePriceVersion(p) {
  const d = clone(p || {})
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护整机市场价')
  const modelId = Number(pick(d, 'modelId', 'model_id'))
  const model = QUOTE_MODELS.find((m) => Number(m.id) === modelId)
  if (!model) return invalid(`型号不存在：modelId=${JSON.stringify(pick(d, 'modelId', 'model_id'))}`)
  const marketPriceFen = Number(pick(d, 'marketPriceFen', 'market_price_fen'))
  if (!Number.isSafeInteger(marketPriceFen) || marketPriceFen <= 0) return { ...invalid('整机市场价必须大于 0 元且精确到分'), field: 'marketPriceFen' }
  const requestedAt = normalizeEffectiveAt(pick(d, 'effectiveAt', 'effective_at'))
  if (!requestedAt) return { ...invalid("生效时点格式应为 'YYYY-MM-DD' 或 'YYYY-MM-DD HH:MM:SS'"), field: 'effectiveAt' }
  const currentAt = priceNow()
  const effectiveAt = requestedAt < currentAt ? currentAt : requestedAt
  const history = QUOTE_PRICE_LIST.filter(r => Number(r.model_id) === modelId && r.status !== 'DELETED').slice().sort(byEffectiveDesc)
  const current = history.find(r => r.status === 'ACTIVE' && r.effective_at <= currentAt)
  const hasEarlierPending = history.some(r => r.status === 'ACTIVE' && r.effective_at > currentAt && r.effective_at < effectiveAt)
  if (current && !hasEarlierPending && Number(current.market_price_fen) === marketPriceFen) {
    return { ...invalid('距当前最近的价格版本不能与当前生效市场价相同'), field: 'marketPriceFen' }
  }
  if (history.some((r) => String(r.effective_at) === effectiveAt)) {
    return { ...fail(new AppError('Q-2002', `该型号在 ${effectiveAt} 已有市场价版本`)), field: 'effectiveAt' }
  }
  const row = {
    id: QUOTE_PRICE_LIST.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0) + 1,
    model_id: modelId, model_code: model.model_code, market_price_fen: marketPriceFen,
    effective_at: effectiveAt, status: 'ACTIVE', created_by: me.name, created_at: priceNow(),
  }
  QUOTE_PRICE_LIST.push(row)
  return { code: 200, msg: `已新增价格版本：${model.model_code}（${effectiveAt}）`, data: clone(row), adjustedToNow: requestedAt < currentAt }
}

/** 仅未来启用版本允许删除；执行时再次校验，避免弹窗期间版本已生效。 */
export function deletePriceVersion(id) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '删除待生效价格版本')
  const row = QUOTE_PRICE_LIST.find(r => Number(r.id) === Number(id) && r.status !== 'DELETED')
  if (!row) return invalid('价格版本不存在或已删除')
  if (row.status !== 'ACTIVE' || row.effective_at <= priceNow()) return invalid('只能删除待生效价格版本，当前及历史版本不可删除')
  row.status = 'DELETED'
  row.deleted_at = priceNow()
  row.deleted_by = me.name
  return { code: 200, msg: '已删除待生效价格版本', data: clone(row) }
}

/** 导出使用同一时点的费率和市场价，并复用报价引擎生成单价。 */
export function getRateMatrixExport({ modelId, asof = priceNow() } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '导出费率矩阵')
  const model = QUOTE_MODELS.find(m => Number(m.id) === Number(modelId))
  if (!model) return invalid('请选择已有型号')
  const db = quotePriceDb()
  const priceResult = listPriceVersions(modelId, { asof })
  if (priceResult.code !== 200) return priceResult
  const rows = []
  QUOTE_AGE_BANDS.forEach(band => QUOTE_SERVICE_LEVELS.forEach(level => {
    const base = { modelCode: model.model_code, ageBand: band.label, levelName: level.name }
    try {
      const lineType = level.code === 'SPARE' ? 'SPARE' : 'MAINT_SERVICE'
      const priced = priceLine(db, { modelCode: model.model_code, serviceYears: Number(band.min), levelCode: level.code, lineType, asof })
      const rate = priced.rate_row
      const unit = computeLineAmount({ lineType, unitPriceStdFen: priced.unit_price_std_fen, coef: '1', serviceYears: 1, quantity: 1 })
      rows.push({ ...base, priceMode: rate.price_mode, rateE6: rate.rate_e6, fixedUnitPriceFen: rate.fixed_unit_price_fen,
        unitPriceFen: safeFen(unit.unitPriceFinalFen, '导出单价'), rateEffectiveAt: rate.effective_at, priceEffectiveAt: priced.price_asof_at,
        rateText: rateTextOf({ lineType }, { rateRow: rate }), error: '' })
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      rows.push({ ...base, error: error.detail || error.message })
    }
  }))
  return { code: 200, msg: '操作成功', data: { asof, modelCode: model.model_code, currentPrice: priceResult.data.currentPrice, effectivePrices: priceResult.rows.filter(row => row.status === 'ACTIVE' && row.effective_at <= asof), rows } }
}

function rateRowsOfCell({ modelId, ageBand, levelCode }) {
  return QUOTE_RATE_MATRIX
    .filter((r) => Number(r.model_id) === Number(modelId)
      && r.age_band === ageBand
      && r.service_level_code === levelCode)
    .slice()
    .sort(byEffectiveDesc)
}

/** 费率矩阵当前视图：每格给出「此刻生效的那一行」+ 历史版本（页面照读，不许自己算） */
export function listRateMatrix(q) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看费率矩阵')
  const asof = String(pick(q || {}, 'asof') || priceNow())
  const cells = []
  const pushCell = (modelId, modelCode, ageBand, levelCode) => {
    const history = rateRowsOfCell({ modelId, ageBand, levelCode })
    const effective = history.find((r) => r.status === 'ACTIVE' && String(r.effective_at) <= asof) || null
    const model = QUOTE_MODELS.find((m) => Number(m.id) === Number(modelId)) || null
    cells.push({
      modelId, modelCode: modelCode || (model ? model.model_code : ''),
      ageBand, levelCode,
      // 没有命中也照样给出这一格（页面要能看出来「这格是空的」而不是少一行）
      effective: effective ? { ...clone(effective), rateText: rateTextOf({ lineType: 'MAINT_SERVICE' }, { rateRow: effective }) } : null,
      versionCount: history.length,
      /* 历史版本也带 rateText：口径只能有一处实现（rateTextOf），
         页面自己拼「整机价 × N（M%）」就是第二份文案，迟早和报价单上的说法不一致。 */
      history: history.map((r) => ({
        ...clone(r),
        rateText: rateTextOf({ lineType: 'MAINT_SERVICE' }, { rateRow: r }),
      })),
    })
  }
  // 全局默认格：全部年限区间 × 全部档位
  QUOTE_AGE_BANDS.forEach((b) => QUOTE_SERVICE_LEVELS.forEach((l) => pushCell(0, '', b.code, l.code)))
  // 型号级例外格（只列真存在的，不铺空表）
  QUOTE_MODELS.forEach((m) => QUOTE_AGE_BANDS.forEach((b) => QUOTE_SERVICE_LEVELS.forEach((l) => {
    if (rateRowsOfCell({ modelId: m.id, ageBand: b.code, levelCode: l.code }).length) {
      pushCell(m.id, m.model_code, b.code, l.code)
    }
  })))
  return { code: 200, msg: '操作成功', data: { asof, cells } }
}

/**
 * 追加一版费率（改价 = 插新行，不是改旧行）。
 * @param {object} p { modelId(0=全局), ageBand, levelCode, priceMode, rateE6|fixedUnitPriceFen,
 *                     exceptionReason, effectiveAt? }
 */
export function saveRateCell(p) {
  const d = clone(p || {})
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护费率矩阵')

  // ① 归属格
  const modelId = d.modelId === undefined || d.modelId === null || d.modelId === '' ? 0 : Number(d.modelId)
  if (!Number.isInteger(modelId) || modelId < 0) return invalid(`modelId 必须是 0（全局默认）或已有型号 id，收到 ${JSON.stringify(d.modelId)}`)
  const model = modelId === 0 ? null : QUOTE_MODELS.find((m) => Number(m.id) === modelId)
  if (modelId !== 0 && !model) return invalid(`型号不存在：modelId=${modelId}`)
  const ageBand = String(pick(d, 'ageBand', 'age_band') || '').trim()
  if (!QUOTE_AGE_BANDS.some((x) => x.code === ageBand)) {
    return invalid(`ageBand 必须是 ${QUOTE_AGE_BANDS.map((x) => x.code).join('/')}，收到 ${JSON.stringify(ageBand)}`)
  }
  const levelCode = String(pick(d, 'levelCode', 'level_code') || '').trim()
  if (!QUOTE_SERVICE_LEVELS.some((x) => x.code === levelCode)) {
    return invalid(`levelCode 必须是 ${QUOTE_SERVICE_LEVELS.map((x) => x.code).join('/')}，收到 ${JSON.stringify(levelCode)}`)
  }

  // ② 价格形态与范围（DDL CHECK 同源）
  const priceMode = String(pick(d, 'priceMode', 'price_mode') || 'RATE_OF_LIST').trim()
  if (['RATE_OF_LIST', 'FIXED_UNIT_PRICE'].indexOf(priceMode) < 0) {
    return invalid(`priceMode 必须是 RATE_OF_LIST / FIXED_UNIT_PRICE，收到 ${JSON.stringify(priceMode)}`)
  }
  let rateE6 = null
  let fixedFen = null
  if (priceMode === 'RATE_OF_LIST') {
    rateE6 = Number(pick(d, 'rateE6', 'rate_e6'))
    if (!Number.isInteger(rateE6) || rateE6 <= 0 || rateE6 > RATE_E6_MAX) {
      return invalid(`费率必须是 1–${RATE_E6_MAX} 的整数（1e-6 单位：10000 = 整机价的 1%，上限 10%），收到 ${JSON.stringify(pick(d, 'rateE6', 'rate_e6'))}`)
    }
    if (Number(pick(d, 'fixedUnitPriceFen', 'fixed_unit_price_fen')) > 0) {
      return invalid('priceMode=RATE_OF_LIST 时不能同时给固定单价')
    }
  } else {
    fixedFen = Number(pick(d, 'fixedUnitPriceFen', 'fixed_unit_price_fen'))
    if (!Number.isInteger(fixedFen) || fixedFen <= 0) {
      return invalid(`固定单价必须 > 0（单位：分），收到 ${JSON.stringify(pick(d, 'fixedUnitPriceFen', 'fixed_unit_price_fen'))}`)
    }
    if (Number(pick(d, 'rateE6', 'rate_e6')) > 0) return invalid('priceMode=FIXED_UNIT_PRICE 时不能同时给费率')
  }

  // ③ 型号级行 = 型号例外，必须写清原因（DDL CHECK：exception_flag=1 时 reason 必填）
  let exceptionFlag = 0
  let exceptionReason = null
  if (modelId !== 0) {
    exceptionReason = String(pick(d, 'exceptionReason', 'exception_reason') || '').trim()
    if (exceptionReason.length < 2) {
      return invalid(`型号级费率必须填写「例外原因」（至少 2 个字）：说明为什么这个型号不走全局费率，收到 ${JSON.stringify(exceptionReason)}`)
    }
    exceptionFlag = 1
  }

  // ④ 生效时点：只支持「保存即生效」，不许早于该格上一条（防版本倒挂）
  const eff = normalizeEffectiveAt(pick(d, 'effectiveAt', 'effective_at'))
  if (!eff) return invalid(`effectiveAt 必须是 'YYYY-MM-DD' 或 'YYYY-MM-DD HH:MM:SS'，收到 ${JSON.stringify(pick(d, 'effectiveAt', 'effective_at'))}`)
  const history = rateRowsOfCell({ modelId, ageBand, levelCode })
  const latest = history[0] || null
  if (latest && eff < String(latest.effective_at)) {
    return invalid(`生效时点不能早于该格上一条（${latest.effective_at}），否则版本顺序倒挂、取价会取到旧值`)
  }

  // ⑤ 同一格同一时点只允许一条（唯一索引同源）
  if (history.some((r) => String(r.effective_at) === eff)) {
    return fail(new AppError('Q-2002', `该格在 ${eff} 已有一条费率；请换一个生效时点`))
  }

  // ⑥ 落库：追加，version_no 递增，记操作人
  const id = QUOTE_RATE_MATRIX.reduce((n, r) => Math.max(n, Number(r.id) || 0), 0) + 1
  const versionNo = latest ? Number(latest.version_no || 1) + 1 : 1
  const row = {
    id,
    model_id: modelId,
    model_code: model ? model.model_code : '',
    age_band: ageBand,
    service_level_code: levelCode,
    price_mode: priceMode,
    rate_e6: rateE6,
    fixed_unit_price_fen: fixedFen,
    exception_flag: exceptionFlag,
    exception_reason: exceptionReason,
    effective_at: eff,
    version_no: versionNo,
    status: 'ACTIVE',
    created_by: me.name,
    created_at: now(),
  }
  QUOTE_RATE_MATRIX.push(row)
  return {
    code: 200,
    msg: `已追加费率版本 v${versionNo}（${eff} 起生效）`,
    data: { ...clone(row), rateText: rateTextOf({ lineType: 'MAINT_SERVICE' }, { rateRow: row }) },
  }
}

/* ---------- 维修报价代码：同一套规则（追加版本 / 停用，不删不改） ---------- */

/** Internal fixed-data initializer; composition root invokes through the normal write wrapper. */
export function saveBuiltinRepairFaults(){const reverted=rollbackCancelledRepairCatalog({models:QUOTE_MODELS,codes:QUOTE_REPAIR_CODES,policy:QUOTE_POLICY,quotes,protectedModels:[...QUOTE_PRICE_LIST,...QUOTE_RATE_MATRIX].map(row=>row.model_code)});return {code:200,...reverted,...appendRepairFaultDefaults({codes:QUOTE_REPAIR_CODES,policy:QUOTE_POLICY})}}
function repairCodeReferencesFault(code, fault) {
  if (Array.isArray(code.fault_catalog_ids)) return code.fault_catalog_ids.includes(fault.id)
  return code.fault_catalog_id === fault.id || normalizeRepairFault(code.fault_symptom) === fault.name
}

export function listQuoteRepairFaults(){
 const me=operatorNow();if(!canCap(me.role,'quote.view'))return denyCap(me,'quote.view','查看故障现象')
 return {code:200,rows:(QUOTE_POLICY.repair_faults||[]).filter(f=>f.status!=='DELETED').map(f=>({...clone(f),references:QUOTE_REPAIR_CODES.filter(row=>row.status!=='DELETED'&&repairCodeReferencesFault(row,f)).length}))}
}
export function saveQuoteRepairFault({id,name}={}){
 const me=operatorNow();if(!canCap(me.role,'quote.config'))return denyCap(me,'quote.config','维护故障现象')
 const row=id?(QUOTE_POLICY.repair_faults||[]).find(f=>f.id===Number(id)&&f.status!=='DELETED'):null
 if(id&&!row)return invalid('故障现象不存在')
 if(row?.status==='ENABLED')return invalid('请先停用故障现象，再修改')
 const label=normalizeRepairFault(name);if(label.length<2)return invalid('故障现象至少两个字')
 if((QUOTE_POLICY.repair_faults||[]).some(f=>f.id!==row?.id&&f.status!=='DELETED'&&f.name.toLowerCase()===label.toLowerCase()))return invalid('故障现象已存在')
 if(row)row.name=label
 else{QUOTE_POLICY.repair_faults??=[];QUOTE_POLICY.repair_faults.push({id:Math.max(0,...QUOTE_POLICY.repair_faults.map(f=>f.id))+1,name:label,status:'ENABLED'})}
 return {code:200,msg:'已保存故障现象'}
}
export function setQuoteRepairFaultStatus({id,enabled}={}){
 const me=operatorNow();if(!canCap(me.role,'quote.config'))return denyCap(me,'quote.config','启停故障现象')
 if(typeof enabled!=='boolean')return invalid('启用状态无效')
 const row=(QUOTE_POLICY.repair_faults||[]).find(f=>f.id===Number(id)&&f.status!=='DELETED');if(!row)return invalid('故障现象不存在')
 row.status=enabled?'ENABLED':'DISABLED';return {code:200,msg:enabled?'已启用':'已停用'}
}
export function deleteQuoteRepairFault({id}={}){
 const me=operatorNow();if(!canCap(me.role,'quote.repair.delete'))return denyCap(me,'quote.repair.delete','删除故障现象')
 const row=(QUOTE_POLICY.repair_faults||[]).find(f=>f.id===Number(id)&&f.status!=='DELETED');if(!row)return invalid('故障现象不存在')
 if(row.status==='ENABLED')return invalid('请先停用故障现象，再删除')
 if(QUOTE_REPAIR_CODES.some(code=>code.status!=='DELETED'&&repairCodeReferencesFault(code,row)))return invalid('故障现象已被维修代码引用，不能删除')
 row.status='DELETED';return {code:200,msg:'已删除故障现象'}
}

export function listRepairCodes({ includeHistory = false, includeCost = false } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.repair.view')) return denyCap(me, 'quote.repair.view', '查看维修报价代码')
  const history = QUOTE_REPAIR_CODES.filter(row => row.status !== 'DELETED').slice().sort((a,b) => a.repair_code === b.repair_code ? byEffectiveDesc(a,b) : a.repair_code.localeCompare(b.repair_code))
  if (includeHistory) return { code:200, msg:'操作成功', rows:history.map(clone) }
  const groups = new Map()
  history.forEach(row => { if (!groups.has(row.repair_code)) groups.set(row.repair_code,[]); groups.get(row.repair_code).push(row) })
  const rows = [...groups.values()].map(versions => ({ ...clone(versions[0]), status: versions.some(row => row.status === 'ENABLED') ? 'ENABLED' : 'DISABLED', versionCount: versions.length }))
  if (includeCost) rows.forEach(row => { row.cost = clone(repairQuoteCost(row.repair_code)) })
  return { code:200, msg:'操作成功', rows }
}

/** 状态切换不追加价格版本，只修改指定代码；停用仍覆盖全部启用版本。 */
export function setRepairCodeStatus({ repairCode, status, reason } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me,'quote.config','切换维修报价代码状态')
  if (status === 'DISABLED') return retireRepairCode({repairCode,reason})
  if (status !== 'ENABLED') return invalid('状态必须为启用或停用')
  const history = QUOTE_REPAIR_CODES.filter(row => row.repair_code === repairCode && row.status !== 'DELETED').slice().sort(byEffectiveDesc)
  if (!history.length) return invalid('维修报价代码不存在或已删除')
  if (history.some(row => row.status === 'ENABLED')) return invalid('该维修报价代码已启用')
  const latest = history[0]
  latest.status = 'ENABLED'; latest.enabled_at = priceNow(); latest.enabled_by = me.name
  return { code:200, msg:`已启用 ${repairCode}`, data:clone(latest) }
}

function nextRepairCode(scope, model) {
  const prefix = scope === 'MODEL' ? `AXNV-${model.series_family}-${modelPartOf(model)}-` : 'AXNV-ALL-'
  const oldPrefix = scope === 'MODEL' ? `AXNV-${model.series_family}-${model.model_code}-` : prefix
  const max = QUOTE_REPAIR_CODES.reduce((value, row) => {
    if (row.temporary) return value
    const code = String(row.repair_code || '')
    const suffix = code.startsWith(prefix) ? code.slice(prefix.length) : code.startsWith(oldPrefix) ? code.slice(oldPrefix.length) : ''
    return /^\d{3,4}$/.test(suffix) ? Math.max(value, Number(suffix)) : value
  }, 0)
  return max >= 999 ? null : prefix + String(max + 1).padStart(3, '0')
}

/** 编号预览只读；提交时组合根 reload 后重新生成，预览不占号。 */
export function previewRepairCode({ scope = 'ALL', modelCode = '' } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.view')) return denyCap(me, 'quote.view', '查看维修代码预览')
  const model = QUOTE_MODELS.find(m => m.model_code === modelCode && m.status === 'ENABLED')
  if (scope === 'MODEL' && (!model || !model.series_family)) return { ...invalid('请选择有系列的启用型号'), field: 'modelCode' }
  const code = nextRepairCode(scope, model)
  if (!code) return invalid('该前缀的三位流水已用尽')
  return { code: 200, data: { repairCode: code } }
}

/** 新建自动编号，改价保留原代码并追加版本。历史旧格式继续可改价。 */
export function saveRepairCode(p) {
  const d = clone(p || {})
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护维修报价代码')
  const bad = (field, message) => ({ ...invalid(message), field })
  const suppliedCode = String(pick(d, 'repairCode', 'repair_code') || '').trim()
  const prior = QUOTE_REPAIR_CODES.filter(row => row.repair_code === suppliedCode).slice().sort(byEffectiveDesc)
  const isNew = d.createNew === true || !prior.length
  const latest = isNew ? null : prior[0]
  if (latest?.temporary) return invalid('临时代码不支持追加版本，请删除后重新新增')
  if (latest?.status === 'DELETED') return invalid('该维修代码已删除，不能追加版本')
  if (!isNew && prior.some(row => row.status === 'ENABLED')) return invalid('启用中的维修报价代码不可修改，请先停用')
  const scope = String(d.scope || latest?.scope || 'ALL') === 'MODEL' ? 'MODEL' : 'ALL'
  const modelCode = String(d.modelCode || d.model_code || latest?.model_code || '').trim().toUpperCase()
  const model = scope === 'MODEL' ? QUOTE_MODELS.find(m => m.model_code === modelCode) : null
  if (scope === 'MODEL' && (!model || (isNew && model.status !== 'ENABLED') || !model.series_family)) return bad('modelCode', '请选择有系列的启用型号')
  if (latest && (scope !== (latest.scope || 'ALL') || (scope === 'MODEL' && modelCode !== latest.model_code))) return bad('modelCode', '追加版本不能改变原代码的适用范围或型号')
  const repairCode = latest ? suppliedCode : nextRepairCode(scope, model)
  if (!repairCode) return invalid('该前缀的三位流水已用尽')
  const faultCatalog = QUOTE_POLICY.repair_faults || []
  const previousFaultIds = latest?.fault_catalog_ids ?? [latest?.fault_catalog_id].filter(Boolean)
  let faultIds = null
  let faultSymptom
  if (Object.hasOwn(d, 'faultIds') || (Array.isArray(latest?.fault_catalog_ids) && !Object.hasOwn(d, 'faultSymptom') && !Object.hasOwn(d, 'fault_symptom'))) {
    const selected = Object.hasOwn(d, 'faultIds') ? d.faultIds : previousFaultIds
    if (!Array.isArray(selected) || !selected.length) return bad('faultIds', '请至少选择一个故障现象')
    faultIds = [...new Set(selected)]
    const faults = faultIds.map(id => faultCatalog.find(fault => fault.id === id && fault.status !== 'DELETED'))
    if (faults.some((fault, index) => !fault || (fault.status !== 'ENABLED' && !previousFaultIds.includes(faultIds[index])))) {
      return bad('faultIds', '请选择启用的故障现象')
    }
    faultSymptom = faults.map(fault => fault.name).join('、')
  } else {
    // 兼容已有的单故障调用；多选版本只能通过稳定 ID 更新。
    if (Array.isArray(latest?.fault_catalog_ids)) return bad('faultIds', '请通过故障现象选项保存')
    faultSymptom = String(pick(d, 'faultSymptom', 'fault_symptom') ?? latest?.fault_symptom ?? '').trim()
    if (faultSymptom.length < 2) return bad('faultIds', '故障现象必填，至少 2 个字')
  }
  const stdPriceFen = Number(pick(d, 'stdPriceFen', 'std_price_fen') ?? (isNew ? 100000 : latest.std_price_fen))
  if (!Number.isSafeInteger(stdPriceFen) || stdPriceFen <= 0) return bad('priceYuan', '标准报价必须大于 0 且精确到分')
  const daysMin = d.workDaysMin === undefined ? latest?.work_days_min : d.workDaysMin
  const daysMax = d.workDaysMax === undefined ? latest?.work_days_max : d.workDaysMax
  if (daysMin == null || daysMin === '' || daysMax == null || daysMax === '' || !Number.isInteger(Number(daysMin)) || !Number.isInteger(Number(daysMax)) || Number(daysMin) < 1 || Number(daysMax) > 365 || Number(daysMax) < Number(daysMin)) return bad('workDays', '维修时限必填：请输入 1–365 天的整数，结束天数不得小于开始天数')
  const eff = normalizeEffectiveAt(pick(d, 'effectiveAt', 'effective_at'))
  if (!eff) return bad('effectiveAt', '请选择有效的生效时间')
  if (latest && eff < String(latest.effective_at)) return bad('effectiveAt', `生效时点不能早于该代码上一条（${latest.effective_at}）`)
  if (!isNew && prior.some(row => row.effective_at === eff)) return { ...fail(new AppError('Q-2002', `该代码在 ${eff} 已有报价版本，请选择新的生效时间`)), field: 'effectiveAt' }
  const row = {
    id: QUOTE_REPAIR_CODES.reduce((value, r) => Math.max(value, Number(r.id) || 0), 0) + 1,
    repair_code: repairCode,
    series_code: scope === 'MODEL' ? model.series_family : (latest?.series_code || 'ALL'),
    subsystem_code: latest?.subsystem_code || '', scope, model_code: scope === 'MODEL' ? modelCode : '',
    ...(faultIds ? { fault_catalog_ids: faultIds } : {}),
    fault_catalog_id:faultIds?.[0] ?? (faultCatalog.find(f=>f.status==='ENABLED'&&f.name===normalizeRepairFault(faultSymptom))?.id||(latest&&normalizeRepairFault(latest.fault_symptom)===normalizeRepairFault(faultSymptom)?latest.fault_catalog_id:null)||null),
    fault_symptom: faultSymptom, work_days_min: Number(daysMin), work_days_max: Number(daysMax),
    std_price_fen: stdPriceFen, effective_at: eff, status: isNew ? 'ENABLED' : 'DISABLED', created_by: me.name, created_at: priceNow(),
  }
  if (Object.hasOwn(d, 'unitCostFen')) {
    const cost = validateRepairUnitCost(repairCode, d.unitCostFen, d.costVersion ?? null)
    if (cost.error) return {...cost.error, field:'costYuan'}
    storeRepairUnitCost(me, repairCode, d.unitCostFen, cost.previous)
  }
  QUOTE_REPAIR_CODES.push(row)
  return { code: 200, msg: `${isNew ? '已新增维修报价代码' : '已追加维修报价版本'}：${repairCode}`, data: clone(row) }
}

/** 临时代码：MES 侧已配置的罕见特例，只在 CRM 反映；不进入常规编号序列，不保存版本历史。 */
export function saveTemporaryRepairCode(p) {
  const d = clone(p || {})
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护临时代码')
  const bad = (field, message) => ({ ...invalid(message), field })
  const repairCode = String(pick(d, 'repairCode', 'repair_code') || '').trim().toUpperCase()
  if (repairCode.length < 2) return bad('repairCode', '请输入临时代码')
  if (repairCode.length > 40) return bad('repairCode', '临时代码不能超过 40 个字符')
  if (QUOTE_REPAIR_CODES.some(row => row.status !== 'DELETED' && String(row.repair_code).toUpperCase() === repairCode)) {
    return bad('repairCode', '该代码已存在；临时代码不保存历史版本')
  }
  const remark = String(d.remark || '').trim()
  if (remark.length < 2) return bad('remark', '请填写备注，至少 2 个字')
  if (remark.length > 200) return bad('remark', '备注不能超过 200 个字')
  const faultCatalog = QUOTE_POLICY.repair_faults || []
  const selected = Array.isArray(d.faultIds) ? [...new Set(d.faultIds)] : []
  if (!selected.length) return bad('faultIds', '请至少选择一个故障现象')
  const faults = selected.map(id => faultCatalog.find(fault => fault.id === id && fault.status === 'ENABLED'))
  if (faults.some(fault => !fault)) return bad('faultIds', '请选择启用的故障现象')
  const stdPriceFen = Number(pick(d, 'stdPriceFen', 'std_price_fen'))
  if (!Number.isSafeInteger(stdPriceFen) || stdPriceFen <= 0) return bad('priceYuan', '标准报价必须大于 0 且精确到分')
  const daysMin = d.workDaysMin, daysMax = d.workDaysMax
  if (daysMin == null || daysMin === '' || daysMax == null || daysMax === '' || !Number.isInteger(Number(daysMin))
    || !Number.isInteger(Number(daysMax)) || Number(daysMin) < 1 || Number(daysMax) > 365 || Number(daysMax) < Number(daysMin)) {
    return bad('workDays', '维修时限必填：请输入 1–365 天的整数，结束天数不得小于开始天数')
  }
  if (d.unitCostFen === undefined || d.unitCostFen === null) return bad('costYuan', '请输入未税单位成本')
  const cost = validateRepairUnitCost(repairCode, d.unitCostFen, null)
  if (cost.error) return { ...cost.error, field: 'costYuan' }
  const row = {
    id: QUOTE_REPAIR_CODES.reduce((value, r) => Math.max(value, Number(r.id) || 0), 0) + 1,
    repair_code: repairCode,
    series_code: 'ALL',
    subsystem_code: '',
    scope: 'ALL',
    model_code: '',
    fault_catalog_ids: selected,
    fault_catalog_id: selected[0],
    fault_symptom: faults.map(fault => fault.name).join('、'),
    work_days_min: Number(daysMin),
    work_days_max: Number(daysMax),
    std_price_fen: stdPriceFen,
    effective_at: priceNow(),
    status: 'ENABLED',
    temporary: true,
    remark,
    created_by: me.name,
    created_at: priceNow(),
  }
  storeRepairUnitCost(me, repairCode, d.unitCostFen, cost.previous)
  QUOTE_REPAIR_CODES.push(row)
  return { code: 200, msg: `已新增临时代码：${repairCode}`, data: clone(row) }
}

export function saveRepairCodeCopy({ sourceId, targetModelCode, workDaysMin, workDaysMax, effectiveAt, unitCostFen } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '复制维修报价代码')
  const source = QUOTE_REPAIR_CODES.find(row => Number(row.id) === Number(sourceId) && row.status !== 'DELETED')
  if (!source) return invalid('源维修报价版本不存在或已删除')
  if (source.temporary) return invalid('临时代码不能复制到型号')
  const targetCode = String(targetModelCode || '').trim().toUpperCase()
  if (source.scope === 'MODEL' && source.model_code === targetCode) return { ...invalid('不能复制到源代码适用的型号'), field: 'modelCode' }
  return saveRepairCode({ createNew: true, scope: 'MODEL', modelCode: targetCode,
    ...(source.fault_catalog_ids ? { faultIds:source.fault_catalog_ids } : { faultSymptom:source.fault_symptom }),
    stdPriceFen: source.std_price_fen,
    ...(unitCostFen !== undefined ? {unitCostFen, costVersion:null} : {}),
    workDaysMin: workDaysMin ?? source.work_days_min, workDaysMax: workDaysMax ?? source.work_days_max,
    effectiveAt: effectiveAt || priceNow() })
}

/** 整个代码及其所有版本软删除，保留已发报价的快照与来源记录。 */
export function deleteRepairCode({ repairCode } = {}) {
  const me = operatorNow()
  if (!canCap(me.role, 'quote.repair.delete')) return denyCap(me, 'quote.repair.delete', '删除维修报价代码')
  const history = QUOTE_REPAIR_CODES.filter(row => row.repair_code === repairCode && row.status !== 'DELETED')
  if (!history.length) return invalid('维修报价代码不存在或已删除')
  if (history.some(row => row.status === 'ENABLED')) return invalid('启用中的维修报价代码不可删除，请先停用')
  history.forEach(row => { row.status = 'DELETED'; row.deleted_at = priceNow(); row.deleted_by = me.name })
  return { code: 200, msg: `已删除维修报价代码 ${repairCode}（全部 ${history.length} 个版本）`, data: clone(history[0]) }
}

/** 停用维修报价代码（status=DISABLED，不删行） */
export function retireRepairCode(p) {
  const d = clone(p || {})
  const me = operatorNow()
  if (!canCap(me.role, 'quote.config')) return denyCap(me, 'quote.config', '维护维修报价代码')
  const repairCode = String(pick(d, 'repairCode', 'repair_code') || '').trim()
  const reason = String(pick(d, 'reason') || '').trim()
  if (reason.length < 2) return invalid(`停用必须填写原因（至少 2 个字），收到 ${JSON.stringify(reason)}`)
  /* 同费率：停用要停掉该代码**所有** ENABLED 版本，否则会静默回落到上一版价格。 */
  const actives = QUOTE_REPAIR_CODES.filter((r) => r.repair_code === repairCode && r.status === 'ENABLED')
    .slice().sort(byEffectiveDesc)
  if (!actives.length) {
    return fail(new AppError('Q-1001', `该代码没有 ENABLED 版本可停用：repair_code=${repairCode}`))
  }
  const stamp = now()
  actives.forEach((r) => {
    r.status = 'DISABLED'
    r.retired_by = me.name
    r.retired_at = stamp
    r.retire_reason = reason
  })
  return {
    code: 200,
    msg: `已停用 ${repairCode} 的全部 ${actives.length} 个启用版本，此后报价将报 Q-1001（不兜底）`,
    data: clone(actives[0]),
  }
}
