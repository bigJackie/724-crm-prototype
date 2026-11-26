/* 线索导入导出 —— 校验逻辑放这里，解析/生成文件放页面层。
 *
 * 为什么这么分：
 *   · 校验规则是业务规则，必须能单元测试（不需要浏览器、不需要真的 xlsx 文件）
 *   · xlsx 库只在页面里用一次，mock 层不依赖它，将来换 CSV 也不用动这里
 *
 * 导入不写库：validateRows 只做校验并返回「可导入 / 不可导入」两堆，
 * 由页面确认后再调 importLeads 落数据。中间这一步是必要的 ——
 * 用户要先看见「哪 3 行错了、错在哪」再决定要不要导。
 */
import { dictOf } from './api.js'
import { leadMobileError } from '../lib/lead-mobile.js'
import { LEAD_STATUS, statusLabel } from './constants.js'
import { now, nextId, stamp } from './engine.js'
import { leads, importRecords } from './data.js'

/* ---------- 列定义：模板与解析共用同一份，避免「模板有 18 列、解析只认 15 列」 ---------- */
/* 必填口径必须与 api.missingFields 对齐（7 项）：客户/公司名称选填 —— 只拿到联系人和电话
   的名单也要能整批导入，不能因为缺公司名把整行判失败。 */
export const IMPORT_FIELDS = [
  { key: 'customerName', label: '客户/公司名称', required: false, example: '星辰智算（北京）科技有限公司', width: 30 },
  { key: 'contactName', label: '联系人', required: true, example: '周立', width: 12 },
  { key: 'contactMobile', label: '联系电话', required: false, example: '13910000101', width: 16 },
  { key: 'contactEmail', label: '邮箱', required: false, example: 'zhouli@demo.com', width: 24 },
  { key: 'wechatId', label: '微信号', required: false, example: 'wx_zl_888', width: 16 },
  { key: 'credit_code', label: '统一社会信用代码', required: false, example: '91110108MA01XXXX2B', width: 22 },
  { key: 'source_l1', label: '一级来源', required: true, example: '线下市场活动', width: 16, dict: 'SOURCE_L1' },
  { key: 'source_l2', label: '二级来源', required: false, example: '行业展会', width: 16, dict: 'SOURCE_L2' },
  { key: 'industry', label: '所属行业', required: true, example: 'AI算力中心', width: 16, dict: 'INDUSTRY' },
  { key: 'province_code', label: '省份', required: true, example: '北京市', width: 12, region: 'province' },
  { key: 'city_code', label: '城市', required: false, example: '北京市', width: 12, region: 'city' },
  { key: 'area', label: '详细地址', required: false, example: '海淀区中关村大街 1 号', width: 28 },
  { key: 'acquisition_time', label: '获取时间', required: true, example: '2026-10-28 10:00:00', width: 20, date: true },
  { key: 'customer_type', label: '客户类型', required: false, example: '新客户', width: 14, dict: 'CUSTOMER_TYPE' },
  { key: 'demand_desc', label: '需求描述', required: true, example: '64 卡集群年度维保，需要季度巡检', width: 36 },
  { key: 'intent_level', label: '意向度', required: false, example: '高', width: 10 },
  { key: 'remark', label: '备注', required: false, example: '', width: 24 },
]

/** 必背的「至少要有一项联系方式」规则不占列，单独判 */
const CONTACT_KEYS = ['contactMobile', 'contactEmail', 'wechatId']

/* ---------- 名称 → 编码 ---------- */
function dictCode(dictType, name) {
  if (!name) return ''
  const hit = dictOf(dictType).find((d) => d.dict_label === String(name).trim())
  return hit ? hit.dict_value : null
}

/**
 * 字典值对不上时的错误文案 —— 所有走字典的列（一级/二级来源、所属行业、客户类型）共用一句。
 *
 * 「不在字典内」这半句对用户没有可操作性 —— 他看到的是「这个词明明是对的」。
 * 最常见原因是字典项在设置页被改过名，而手里的 xlsx 是改名前导出的（文件里固化了旧名）。
 * 这四类字典在设置页都能改名，失败模式完全一样，所以不留「只给来源加提示」的半截口径；
 * 这条会原样渲染在导入页「有问题」页签里，所以必须自带下一步动作。
 */
const RENAMED_HINT = '（该字典项可能已改名，请用当前模板示例值或重新导出）'
const dictMismatchMsg = (field, value) => `${field.label}「${value}」不在字典内${RENAMED_HINT}`

function regionCode(name, level) {
  if (!name) return ''
  const { REGIONS } = regionCache()
  const n = String(name).trim()
  for (const p of REGIONS) {
    if (level === 'province' && p.label === n) return p.value
    if (level === 'city') {
      const c = p.children.find((x) => x.label === n)
      if (c) return c.value
    }
    // 允许省份直接填「北京」「广东」这种省略「省/市」的写法
    if (level === 'province' && p.label.replace(/[省市]$/, '') === n.replace(/[省市]$/, '')) return p.value
  }
  return null
}

/* REGIONS 从 constants 拿，用缓存避免重复 import 的开销 */
let _cache = null
function regionCache() {
  if (!_cache) {
    // 动态导入会变成异步，这里直接静态解构更好；放函数里只是为了延迟取值
    _cache = { REGIONS: REGIONS_REF }
  }
  return _cache
}
// eslint-disable-next-line import/first
import { REGIONS as REGIONS_REF } from './constants.js'

/* ---------- 逐行校验 ---------- */
const DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}([ T]\d{1,2}:\d{1,2}(:\d{1,2})?)?$/

function normalizeDate(v) {
  const s = String(v || '').trim()
  if (!s) return ''
  if (!DATE_RE.test(s)) return null
  const parts = s.replace('T', ' ').split(' ')
  const d = parts[0].split('-')
  const t = (parts[1] || '00:00').split(':')
  const p = (n) => String(n).padStart(2, '0')
  return `${d[0]}-${p(d[1])}-${p(d[2])} ${p(t[0])}:${p(t[1])}:${p(t[2] || 0)}`
}

/**
 * 校验一批二维数据（第一行为表头）。
 * @returns { ok: [{rowNo, data, warnings}], fail: [{rowNo, raw, errors}] }
 */
export function validateRows(aoa) {
  const rows = Array.isArray(aoa) ? aoa : []
  if (rows.length < 2) {
    return { ok: [], fail: [], headerError: '文件里没有数据行（第一行应为表头，第二行起为数据）' }
  }

  const header = rows[0].map((h) => String(h || '').trim())
  /* 按列名定位，不按列序 —— 用户可能调换列顺序或删掉某列。
     表里多出来的列（如旧模板里的「商机判断」）不参与映射，直接忽略、不报错：
     商机判断已改为由跟进结果推导，导入不该也不能覆盖它。 */
  const colIndex = {}
  IMPORT_FIELDS.forEach((f) => {
    const i = header.indexOf(f.label)
    if (i >= 0) colIndex[f.key] = i
  })
  const missingCols = IMPORT_FIELDS.filter((f) => f.required && colIndex[f.key] === undefined).map((f) => f.label)
  if (missingCols.length) {
    return { ok: [], fail: [], headerError: `表头缺少必填列：${missingCols.join('、')}` }
  }

  const ok = []
  const fail = []
  const seen = new Set()

  for (let r = 1; r < rows.length; r++) {
    const raw = rows[r] || []
    // 整行为空视为空行，跳过而不是报错
    if (raw.every((c) => String(c === undefined || c === null ? '' : c).trim() === '')) continue

    const errors = []
    const warnings = []
    const data = {}

    IMPORT_FIELDS.forEach((f) => {
      const idx = colIndex[f.key]
      if (idx === undefined) return
      const cell = raw[idx]
      data[f.key] = cell === undefined || cell === null ? '' : String(cell).trim()
    })

    // 必填
    IMPORT_FIELDS.filter((f) => f.required).forEach((f) => {
      if (!String(data[f.key] || '').trim()) errors.push(`${f.label}为空`)
    })

    // 联系方式至少一项
    if (!CONTACT_KEYS.some((k) => String(data[k] || '').trim())) {
      errors.push('联系方式（电话/邮箱/微信）至少填一项')
    }

    // 电话格式（填了才校验）
    const mobileError = leadMobileError(data.contactMobile)
    if (mobileError) {
      warnings.push(`${data.contactMobile}：${mobileError}`)
    }


    // 字典值：名称 → 编码
    ;['source_l1', 'source_l2', 'industry', 'customer_type'].forEach((k) => {
      const f = IMPORT_FIELDS.find((x) => x.key === k)
      const v = data[k]
      if (!v) return
      const code = dictCode(f.dict, v)
      if (code === null) errors.push(dictMismatchMsg(f, v))
      else data[k] = code
    })

    // 地区
    if (data.province_code) {
      const pc = regionCode(data.province_code, 'province')
      if (pc === null) errors.push(`省份「${data.province_code}」无法识别`)
      else data.province_code = pc
    }
    if (data.city_code) {
      const cc = regionCode(data.city_code, 'city')
      if (cc === null) warnings.push(`城市「${data.city_code}」无法识别，已忽略`)
      else data.city_code = cc
      if (cc === null) data.city_code = ''
    }
    // 有城市无省份：反查补上
    if (!data.province_code && data.city_code) {
      const { REGIONS } = regionCache()
      const hit = REGIONS.find((p) => p.children.some((c) => c.value === data.city_code))
      if (hit) data.province_code = hit.value
    }

    // 日期
    if (data.acquisition_time) {
      const nd = normalizeDate(data.acquisition_time)
      if (nd === null) errors.push(`获取时间「${data.acquisition_time}」格式不对（应为 2026-10-28 或 2026-10-28 10:00:00）`)
      else data.acquisition_time = nd
    }

    // 意向度：中文名 → 数字
    if (data.intent_level) {
      const map = { 低: 1, 中: 2, 高: 3, 强烈: 4 }
      const v = map[String(data.intent_level).trim()]
      if (!v) warnings.push(`意向度「${data.intent_level}」无法识别，已按「中」处理`)
      data.intent_level = v || 2
    } else {
      data.intent_level = null
    }

    // 文件内自身重复（同名 + 同电话）
    const dedupKey = `${data.customerName}|${data.contactMobile || data.contactEmail || data.wechatId || ''}`
    if (seen.has(dedupKey)) warnings.push('与本文件前面的行重复（客户名+联系方式相同）')
    seen.add(dedupKey)

    /* 与库内已有线索重复：只提示不拦截。
       口径与页面登记一致 —— 客户名、手机、邮箱任一命中即提示，
       原来要求「同名且同手机」，导致只撞手机号的重复完全查不出来。 */
    const dup = leads.find(
      (l) =>
        !l.deleted &&
        ((data.customerName && l.customerName === data.customerName) ||
          (data.contactMobile && l.contactMobile === data.contactMobile) ||
          (data.contactEmail && l.contactEmail === data.contactEmail))
    )
    if (dup) warnings.push(`库内已存在相似线索 LD${dup.leadId}（${statusLabel(dup.status)}）`)

    if (errors.length) fail.push({ rowNo: r + 1, customerName: data.customerName || '(未填)', raw: data, errors })
    else ok.push({ rowNo: r + 1, data, warnings })
  }

  return { ok, fail }
}

/* ---------- 确认导入 ---------- */
export function importLeads(rows, meta) {
  const list = Array.isArray(rows) ? rows : []
  if (!list.length) return { code: 500, msg: '没有可导入的数据' }

  const me = meta && meta.operator ? meta.operator : { userId: 1001, name: '贝佳俊' }
  const t = now()
  const created = []

  list.forEach((item) => {
    const d = item.data || item
    const row = {
      leadId: nextId() + 900000,
      customerName: d.customerName || '',
      contactName: d.contactName || '',
      contactMobile: d.contactMobile || '',
      contactEmail: d.contactEmail || '',
      wechatId: d.wechatId || '',
      area: d.area || '',
      businessType: '',
      visitType: 'PHONE',
      leadSource: '',
      /* 审核环节已删除：导入进来的线索资料齐全，直接进待分配。
         这里历史上是硬编码 PENDING_REVIEW，绕过了状态机与审核开关，删审核时必须一起改。 */
      status: 'PENDING_ASSIGN',
      owner_user_id: null,
      ownerName: '',
      accept_status: 0,
      assign_time: '',
      accept_time: '',
      first_follow_deadline: '',
      first_follow_time: '',
      lastFollowTime: '',
      nextFollowTime: '',
      opportunity_flag: null,
      opportunity_id: null,
      close_reason: '',
      close_remark: '',
      incomplete_owner_id: null,
      incomplete_deadline: '',
      company_id: 1,
      dept_id: null,
      acquisition_time: d.acquisition_time || t,
      industry: d.industry || '',
      province_code: d.province_code || '',
      city_code: d.city_code || '',
      source_l1: d.source_l1 || 'UNKNOWN',
      source_l2: d.source_l2 || '',
      activity_id: null,
      demand_desc: d.demand_desc || '',
      credit_code: d.credit_code || '',
      create_by: me.userId,
      create_by_name: me.name,
      createTime: t,
      customer_type: d.customer_type || '',
      reception_no: '',
      intent_level: d.intent_level || null,
      remark: d.remark || '',
      deleted: 0,
      importBatch: meta && meta.batchNo ? meta.batchNo : '',
    }
    leads.unshift(row)
    created.push(row)
  })

  const rec = {
    recordId: nextId(),
    batchNo: (meta && meta.batchNo) || 'IMP' + stamp().replace(/[-: ]/g, '').slice(0, 14),
    fileName: (meta && meta.fileName) || '未命名文件',
    total: (meta && meta.total) || list.length,
    success: created.length,
    failed: (meta && meta.failed) || 0,
    operatorName: me.name,
    createTime: t,
  }
  importRecords.unshift(rec)

  return { code: 200, msg: `成功导入 ${created.length} 条`, data: { created: created.length, record: rec } }
}

export function listImportRecords() {
  return { code: 200, msg: '操作成功', rows: importRecords.slice(), total: importRecords.length }
}

/* ---------- 导出用的行数据 ---------- */
export const EXPORT_FIELDS = [
  { key: 'leadCode', label: '线索编号', width: 12 },
  { key: 'customerName', label: '客户/公司名称', width: 30 },
  { key: 'contactName', label: '联系人', width: 12 },
  { key: 'contactMobile', label: '联系电话', width: 16 },
  { key: 'sourceL1Name', label: '一级来源', width: 16 },
  { key: 'sourceL2Name', label: '二级来源', width: 16 },
  { key: 'activityName', label: '关联活动', width: 24 },
  { key: 'industryName', label: '所属行业', width: 16 },
  { key: 'provinceName', label: '省份', width: 12 },
  { key: 'cityName', label: '城市', width: 12 },
  { key: 'customerTypeName', label: '客户类型', width: 14 },
  { key: 'statusName', label: '状态', width: 12 },
  { key: 'oppFlagName', label: '商机判断', width: 12 },
  { key: 'dealResultName', label: '成交结果', width: 12 },
  { key: 'signedAmount', label: '签约金额（元）', width: 16 },
  { key: 'signDate', label: '签约日期', width: 14 },
  { key: 'ownerName', label: '负责人', width: 10 },
  { key: 'lastFollowTime', label: '最近跟进', width: 20 },
  { key: 'nextFollowTime', label: '下次跟进', width: 20 },
  { key: 'first_follow_deadline', label: '首跟时限', width: 20 },
  { key: 'create_by_name', label: '录入人', width: 10 },
  { key: 'acquisition_time', label: '获取时间', width: 20 },
  { key: 'demand_desc', label: '需求描述', width: 36 },
  { key: 'closeReasonName', label: '关闭原因', width: 14 },
  { key: 'close_remark', label: '关闭说明', width: 24 },
]

/** 转成二维数组（第一行表头），页面层用 xlsx 直接写文件 */
export function toExportAoa(rows) {
  const head = EXPORT_FIELDS.map((f) => f.label)
  const body = (rows || []).map((r) => EXPORT_FIELDS.map((f) => {
    const v = r[f.key]
    return v === null || v === undefined ? '' : String(v)
  }))
  return [head, ...body]
}

/** 模板二维数组：表头 + 两行示例 */
/* 导出成「导入模板格式」：字典与省市都翻成中文名，改完可以直接导回来。
   与 toExportAoa（线索列表格式）不同 —— 那个是给人看的，这个给系统吃。 */
const NAME_KEY = {
  source_l1: 'sourceL1Name',
  source_l2: 'sourceL2Name',
  industry: 'industryName',
  customer_type: 'customerTypeName',
  province_code: 'provinceName',
  city_code: 'cityName',
  intent_level: 'intentLevelName',
}

export function toImportAoa(rows) {
  const head = IMPORT_FIELDS.map((f) => f.label)
  const body = (rows || []).map((r) =>
    IMPORT_FIELDS.map((f) => {
      const nk = NAME_KEY[f.key]
      if (nk && r[nk]) return r[nk]
      const v = r[f.key]
      return v === undefined || v === null ? '' : v
    })
  )
  return [head, ...body]
}

export function toTemplateAoa() {
  const head = IMPORT_FIELDS.map((f) => f.label)
  const sample1 = IMPORT_FIELDS.map((f) => f.example || '')
  const sample2 = IMPORT_FIELDS.map((f, i) => {
    if (i === 0) return '示例客户（此行可删除）'
    return f.required ? (f.label === '获取时间' ? '2026-10-28 10:00:00' : f.example) : ''
  })
  return [head, sample1, sample2]
}

/** 字段说明表（第二个 sheet），导入时对照填 */
export function toTemplateGuideAoa() {
  const head = ['列名', '是否必填', '填写说明', '可选值']
  const body = IMPORT_FIELDS.map((f) => {
    let opts = ''
    if (f.dict) opts = dictOf(f.dict).map((d) => d.dict_label).join(' / ')
    if (f.region === 'province') opts = '北京市 / 上海市 / 广东省 / 浙江省 / 江苏省 / 四川省'
    if (f.date) opts = 'YYYY-MM-DD 或 YYYY-MM-DD HH:mm:ss'
    if (f.key === 'intent_level') opts = '低 / 中 / 高 / 强烈'
    return [f.label, f.required ? '必填' : '选填', f.required ? '不可为空' : '可留空', opts]
  })
  return [head, ...body]
}

/** 状态列表给页面做筛选用 */
export const statusOptions = () => LEAD_STATUS.map((s) => ({ value: s.value, label: s.label }))
