/* MES 客户主数据接口 —— **模拟**，不是 CRM 自己的表。
 *
 * 为什么要单独一个文件：客户主数据的主库在 MES，CRM 只是入口。
 * 客户编码由 MES 生成（XN-xxx 递增），CRM 不允许自己造号；
 * 信用代码查重、名称权威性也由 MES 判定。
 * 所以这里的函数签名刻意写成「远程接口」的形状（同步返回 + code/msg），
 * 将来换成 axios 调 MES 的真接口时，调用方（api.js 的 listCustomers 等）不用改。
 *
 * 五条硬规则（违反会让客户主数据出现重复档案）：
 *  1. customerCode 只能由 createMesCustomer 生成，任何函数都不接受外部传入的新编码
 *  2. creditCode 非空即唯一 —— 同一信用代码只允许一条客户档案
 *  3. valid=0（作废）的客户默认不参与列表查询，避免已作废客户被再次挂单
 *  4. 作废不可重复执行（幂等：状态不满足即拒，与线索状态机同一口径）
 *  5. 不静默兜底：编码不存在、名称空、类型不在枚举内，一律 500 显式报错
 *
 * 与 CRM 的分界：
 *   本文件只管「客户是谁」（名称/信用代码/联系人/等级/来源）；
 *   「谁在跟进、谁签单、谁录入」是 CRM 的业务事实，存在 data.customerOwnerMap，
 *   由 api.js 的 listCustomers / createCustomer / transferCustomer 维护。
 */
import { now, clone, paginate } from './engine.js'
import { mesCustomers } from './data.js'

/* ============================================================
 * 枚举：集中在这里定义，不许在页面或 api.js 里再写一遍字面量
 * ============================================================ */

/** 客户主体类型：与线索上的「客户类型」（新客户/存量客户，CUSTOMER_TYPE）**不是一回事**，不要混用 */
export const CUSTOMER_ENTITY_TYPE = [
  { value: 'ENTERPRISE', label: '企业客户' },
  { value: 'INDIVIDUAL', label: '个人客户' },
]

/** 客户等级：A 最高，L 默认（L = 待定级，新客户建档时先给 L，跟进后由销售定级） */
export const CUSTOMER_LEVEL = [
  { value: 'A', label: 'A 类（战略）' },
  { value: 'B', label: 'B 类（重点）' },
  { value: 'C', label: 'C 类（普通）' },
  { value: 'L', label: 'L 类（待定级）' },
]

/** MES 客户档案允许的字段全集 —— 白名单，多传的键一律丢弃（不落库、不报错） */
const MES_FIELDS = [
  'customerName', 'creditCode', 'contactName', 'contactPhone', 'contactEmail',
  'address', 'customerType', 'customerLevel', 'source', 'sourceLeadCode', 'valid', 'remark',
]

const CODE_PREFIX = 'XN-'
const codeLabel = (codes) => codes.map((x) => x.value).join(' / ')

/** 信用代码比较口径：去空格 + 转大写。存的时候保留原样，比的时候不区分大小写 */
const normCredit = (v) => String(v || '').trim().toUpperCase()

/* ============================================================
 * 客户编码：XN-A → XN-B → … → XN-Z → XN-AA
 * 沿用截图里的样式（单字母递增），不自己发明第二种编码规则。
 * 序号以「历史最大值 + 1」推导，不落计数器 —— 计数器丢一次就会撞号。
 * ============================================================ */
function codeSeq(code) {
  const m = /^XN-([A-Z]+)$/.exec(String(code || '').trim().toUpperCase())
  if (!m) return 0
  return m[1].split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0)
}

function seqToCode(n) {
  let s = ''
  let x = Math.max(1, Number(n) || 1)
  while (x > 0) {
    const r = (x - 1) % 26
    s = String.fromCharCode(65 + r) + s
    x = Math.floor((x - 1) / 26)
  }
  return CODE_PREFIX + s
}

function nextCustomerCode() {
  const max = mesCustomers.reduce((n, c) => Math.max(n, codeSeq(c.customerCode)), 0)
  return seqToCode(max + 1)
}

/* ============================================================
 * 内部工具
 * ============================================================ */

const alive = (c) => c && Number(c.valid) === 1

/** 按编码找客户（含已作废的，详情/校验需要） */
const byCode = (customerCode) =>
  mesCustomers.find((c) => String(c.customerCode).toUpperCase() === String(customerCode || '').trim().toUpperCase()) || null

/**
 * 按信用代码查客户 —— 供 api.js 的 convertToClient 判「客户已存在」用。
 * 已作废的客户不参与占位判定：作废意味着该档案不再承接新单，
 * 但它仍占着信用代码唯一性（所以 createMesCustomer 的查重会连作废的一起查）。
 */
export const findMesCustomerByCredit = (creditCode) => {
  const k = normCredit(creditCode)
  if (!k) return null
  return mesCustomers.find((c) => normCredit(c.creditCode) === k) || null
}

/** 白名单摘取 + 规整；keep 里没有的键不出现在结果中（undefined 表示「没传，不要改」） */
function pickFields(payload, keep = MES_FIELDS) {
  const src = payload || {}
  const out = {}
  keep.forEach((k) => {
    if (src[k] === undefined) return
    out[k] = typeof src[k] === 'string' ? src[k].trim() : src[k]
  })
  return out
}

/** 字段校验：返回错误文案，空串代表通过 */
function validate(fields, { isCreate }) {
  if (isCreate || fields.customerName !== undefined) {
    if (!fields.customerName) return '客户名称不能为空'
    if (String(fields.customerName).length > 100) return '客户名称超过 100 字'
  }
  if (fields.creditCode !== undefined && fields.creditCode && String(fields.creditCode).length > 32) {
    return '统一社会信用代码超过 32 位'
  }
  if (fields.customerType !== undefined && fields.customerType !== '') {
    if (!CUSTOMER_ENTITY_TYPE.some((x) => x.value === fields.customerType)) {
      return `客户类型不在枚举内：${fields.customerType}（应为 ${codeLabel(CUSTOMER_ENTITY_TYPE)}）`
    }
  }
  if (fields.customerLevel !== undefined && fields.customerLevel !== '') {
    if (!CUSTOMER_LEVEL.some((x) => x.value === fields.customerLevel)) {
      return `客户等级不在枚举内：${fields.customerLevel}（应为 ${codeLabel(CUSTOMER_LEVEL)}）`
    }
  }
  if (fields.valid !== undefined && [0, 1].indexOf(Number(fields.valid)) < 0) {
    return 'valid 只能是 1（有效）或 0（作废）'
  }
  return ''
}

/** 信用代码占用判定：排除自己（改自己时不算重复） */
function creditTaken(creditCode, selfCode) {
  const k = normCredit(creditCode)
  if (!k) return null
  const hit = mesCustomers.find(
    (c) => normCredit(c.creditCode) === k && String(c.customerCode).toUpperCase() !== String(selfCode || '').toUpperCase()
  )
  return hit || null
}

/* ============================================================
 * 对外接口
 * ============================================================ */

/**
 * 客户列表。
 * @param {{keyword?:string, pageNum?:number, pageSize?:number, valid?:0|1}} q
 *   keyword 匹配 编码 / 名称 / 信用代码 / 主联系人电话
 *   valid 不传 = 只看有效客户；显式传 0 = 只看已作废（列表页「已作废」页签用）
 */
export function listMesCustomers(q) {
  const query = q || {}
  let rows = mesCustomers.slice()

  /* 作废客户默认不出现在列表里，除非显式要 valid:0 —— 需求：作废即退出现役名单。
     valid:'ALL' 表示有效与作废都返回（列表页「显示已作废」开关用）。 */
  const rawValid = query.valid
  const all = String(rawValid === undefined || rawValid === null ? '' : rawValid).toUpperCase() === 'ALL'
  const wantValid = rawValid === undefined || rawValid === null || rawValid === '' ? 1 : Number(rawValid)
  if (!all) rows = rows.filter((c) => Number(c.valid) === wantValid)

  const kw = String(query.keyword === undefined || query.keyword === null ? '' : query.keyword).trim().toLowerCase()
  if (kw) {
    rows = rows.filter((c) =>
      [c.customerCode, c.customerName, c.creditCode, c.contactPhone].some((v) =>
        String(v || '').toLowerCase().includes(kw)
      )
    )
  }

  rows.sort((a, b) => codeSeq(a.customerCode) - codeSeq(b.customerCode))
  const page = paginate(rows.map(clone), query)
  return { code: 200, msg: '操作成功', rows: page.rows, total: page.total }
}

/** 客户详情。已作废的也返回（历史可查），valid 字段让调用方自己判断 */
export function getMesCustomer(customerCode) {
  const c = byCode(customerCode)
  if (!c) return { code: 500, msg: '客户不存在：' + (customerCode || '（空）') }
  return { code: 200, msg: '操作成功', data: clone(c) }
}

/**
 * 新建客户。coding 由 MES 生成，payload 里传 customerCode 会被忽略（白名单已剔除）。
 * 信用代码非空且已被占用 → 500，msg 里带出占用方编码 —— 调用方据此走「关联既有客户」分支。
 */
export function createMesCustomer(payload) {
  const fields = pickFields(payload)
  const err = validate(fields, { isCreate: true })
  if (err) return { code: 500, msg: err }

  const taken = creditTaken(fields.creditCode)
  if (taken) {
    /* 语义：信用代码是客户的唯一身份，同一代码不允许第二条档案。
       中文名相同但信用代码不同的，属于「同名不同主体」，允许分别建档（MES 侧不按名称查重）。 */
    return { code: 500, msg: `社会信用代码已被客户 ${taken.customerCode} 占用`, data: { customerCode: taken.customerCode } }
  }

  const ts = now()
  const row = {
    customerCode: nextCustomerCode(),
    customerName: fields.customerName,
    creditCode: fields.creditCode || '',
    contactName: fields.contactName || '',
    contactPhone: fields.contactPhone || '',
    contactEmail: fields.contactEmail || '',
    address: fields.address || '',
    /* 不给默认值：企业/个人是业务事实，猜错会污染按客户主体的统计。
       表单没选就是空，页面显示「—」，等有人补。 */
    customerType: fields.customerType || '',
    customerLevel: fields.customerLevel || 'L',
    source: fields.source || '',
    sourceLeadCode: fields.sourceLeadCode || '',
    valid: fields.valid === undefined ? 1 : Number(fields.valid),
    remark: fields.remark || '',
    createTime: ts,
    updateTime: ts,
  }
  mesCustomers.push(row)
  return { code: 200, msg: '客户已建档 ' + row.customerCode, data: clone(row) }
}

/**
 * 修改客户。customerCode 必填且必须是已有档案；**不允许改编码**。
 * 已作废的客户只接受 valid:1（恢复），其余修改一律拒 —— 否则作废形同虚设。
 */
export function updateMesCustomer(payload) {
  const src = payload || {}
  const cur = byCode(src.customerCode)
  if (!cur) return { code: 500, msg: '客户不存在：' + (src.customerCode || '（空）') }

  const fields = pickFields(src, MES_FIELDS.filter((k) => k !== 'sourceLeadCode'))
  /* sourceLeadCode 只读：来源线索是首次建档时的痕迹，不在编辑接口里改 */
  if (src.sourceLeadCode !== undefined && String(src.sourceLeadCode).trim() !== String(cur.sourceLeadCode || '')) {
    return { code: 500, msg: '来源线索编码由首次建档写入，不可修改' }
  }
  const err = validate(fields, { isCreate: false })
  if (err) return { code: 500, msg: err }

  const nextValid = fields.valid === undefined ? Number(cur.valid) : Number(fields.valid)
  if (Number(cur.valid) === 0 && nextValid === 0) {
    return { code: 500, msg: '客户已作废，不可修改（如需恢复请传 valid=1）' }
  }

  const taken = creditTaken(fields.creditCode, cur.customerCode)
  if (taken) {
    return { code: 500, msg: `社会信用代码已被客户 ${taken.customerCode} 占用`, data: { customerCode: taken.customerCode } }
  }

  Object.keys(fields).forEach((k) => {
    cur[k] = k === 'valid' ? nextValid : fields[k]
  })
  cur.updateTime = now()
  return { code: 200, msg: '已保存', data: clone(cur) }
}

/** 作废客户：软删。不物理删除 —— 历史线索、报表仍要能查到它当时是谁 */
export function invalidateMesCustomer(payload) {
  const src = payload || {}
  const cur = byCode(src.customerCode)
  if (!cur) return { code: 500, msg: '客户不存在：' + (src.customerCode || '（空）') }
  if (Number(cur.valid) === 0) return { code: 500, msg: '该客户已作废' }
  cur.valid = 0
  cur.invalidReason = String(src.reason || '').trim()
  cur.invalidTime = now()
  cur.updateTime = cur.invalidTime
  return { code: 200, msg: '客户已作废 ' + cur.customerCode, data: {} }
}

/**
 * 按主联系人电话精确查客户 —— 线索登记页用：填完电话立刻看到「这个号码已经是老客户了」。
 * 只查有效客户：作废客户的号码不该再被挂新单。
 * 空号码返回空列表（登记途中还没填完，不是错误）。
 */
export function findMesCustomerByPhone(phone) {
  const p = String(phone || '').trim()
  if (!p) return { code: 200, msg: '操作成功', rows: [] }
  const rows = mesCustomers.filter((c) => alive(c) && String(c.contactPhone || '').trim() === p).map(clone)
  return { code: 200, msg: '操作成功', rows }
}
