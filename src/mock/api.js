import {OPPORTUNITY_SIGNING} from './opportunity-transaction.js'
/* 业务方法层 —— 线索 / 跟进 / 商机 / 活动 / 字典 / 迁移。
 *
 * 三条硬规则（违反会让数据在不该通过的地方通过）：
 *  1. 状态只能由 engine.applyStatus 改，本文件里不出现 `lead.status = ...`
 *  2. 每个写方法先过 guardMsg（乐观锁 + 守卫矩阵），不满足直接 500，不做「尽力而为」
 *  3. 幂等：状态不满足即拒，重复点同一个按钮不会产生第二条记录
 */
import {pipelineView,filterPipelineRows} from '../lib/opportunity/pipeline.js'
import {
  LEAD_STATUS,
  STATUS_MAP,
  OPP_FLAG,
  CLOSE_REASON,
  OPP_STAGE,
  OPP_STATUS,
  SOURCE_L1,
  SOURCE_L2,
  INDUSTRY,
  CUSTOMER_TYPE,
  FOLLOW_MODE,
  FOLLOW_RESULT,
  FOLLOW_RESULT_FLAG,
  VALID_OPPORTUNITY_RESULTS,
  INTENT_LEVEL,
  URGENCY,
  REGIONS,
  STAFF, demoStaff, ARCHIVED_DEMO_USER_IDS,
  ROLE_LABEL,
  SCOPE_TEXT,
  ACTION_LABEL,
  DEFAULT_CONFIG,
  labelOf,
  statusLabel,
  statusTagType,
  statusGroup,
} from './constants.js'
import {
  now,
  clone,
  nextId,
  paginate,
  pick,
  isPast,
  hoursBetween,
  operatorNow,
  staffOf,
  getCurrentUserId,
  setCurrentUserId,
  getConfig,
  setConfig,
  targetOf,
  canDo,
  applyStatus,
  guardMsg,
  actionsOf,
} from './engine.js'
import { leads, followLogs, assignLogs, statusLogs, opportunities, activities, dicts, clients, fieldLogs, importRecords, customerOwnerMap } from './data.js'
import {
  listMesCustomers,
  getMesCustomer,
  createMesCustomer,
  updateMesCustomer,
  invalidateMesCustomer,
  findMesCustomerByPhone,
  findMesCustomerByCredit,
  CUSTOMER_ENTITY_TYPE,
  CUSTOMER_LEVEL,
} from './mes-customer.js'
import { pushMsg, MSG_TYPE, marketAdmins } from './messages.js'
import { canEditDict, canEditLead, canCap } from '../permissions.js'

/* 客户档案的两个枚举由 mes-customer.js 定义、这里转出手，页面从 Mock 上取选项，
 * 不在页面里再写一份字面量（否则加一个等级要改三处）。 */
export { CUSTOMER_ENTITY_TYPE, CUSTOMER_LEVEL }


/* 字段中文名：字段级日志要给人看，不能显示 customer_type 这种 */
const FIELD_LABEL = {
  customerName: '客户/公司名称', contactName: '联系人', contactMobile: '联系电话', contactEmail: '邮箱',
  wechatId: '微信号', area: '详细地址', businessType: '意向业务', visitType: '来访方式',
  acquisition_time: '获取时间', industry: '所属行业', province_code: '省份', city_code: '城市',
  source_l1: '一级来源', source_l2: '二级来源', activity_id: '关联活动', demand_desc: '需求描述',
  credit_code: '统一社会信用代码', reception_no: '接待单号', opportunity_flag: '商机判断',
  customer_type: '客户类型', intent_level: '意向度', remark: '备注', nextFollowTime: '下次跟进',
  incomplete_owner_id: '补全责任人', incomplete_deadline: '补全时限',
  customer_code: '关联客户编码', dup_ignore_reason: '客户查重豁免理由',
}

/* ============================================================
 * 来源渠道标签：与 report.js **同一套规则** —— dicts 优先、constants 兜底。
 *
 *   1. dicts 里同 dict_value 的 dict_label（设置页可改，业务自己维护的名字）
 *   2. 取不到（无该类行 / 该 value 被删 / status=0 停用）回退 constants 的 label
 *
 * ★ 缓存失效点：saveDict / delDict 成功后必须调 invalidateSourceLabel()
 *   否则改完名字列表、导出还显示旧名（这正是本次要修的现象）。
 *   缓存只在这一处建，别处不要另写一份映射（report.js 有自己的，但读的是同一个 dictOf）。
 * ============================================================ */
let sourceLabelCache = null

/** 供外壳（index.js 的 resetAll）在重置数据后调用 */
export function invalidateSourceLabel() {
  sourceLabelCache = null
}

function sourceLabelMaps() {
  if (sourceLabelCache) return sourceLabelCache
  const build = (list, type) => {
    const m = new Map()
    // 先用 constants 铺底，再由 dicts 覆盖 —— 管理员新增的 value 也能解析出名字
    list.forEach((x) => m.set(String(x.value), x.label))
    dictOf(type).forEach((d) => m.set(String(d.dict_value), d.dict_label))
    return m
  }
  sourceLabelCache = { l1: build(SOURCE_L1, 'SOURCE_L1'), l2: build(SOURCE_L2, 'SOURCE_L2') }
  return sourceLabelCache
}

/** level: 'l1' | 'l2'。未知 value 返回 ''（与 labelOf 同语义） */
const sourceLabel = (level, value) => {
  if (!value) return ''
  const m = sourceLabelMaps()[level]
  return m.get(String(value)) || ''
}

/* ============================================================
 * 装饰器：一次算好展示用字段，页面不再自己做 label 映射
 * ============================================================ */

/**
 * 信用代码缺口：商机判断为「有效商机」但没填统一社会信用代码。
 *
 * 为什么只在这一个函数里判：列表、详情、工作台提醒、转商机/转客户的硬拦，
 * 全都要同一个口径。写两遍必然有一天两边不一致，然后出现
 * 「列表标着缺代码，点转商机却过了」这种没法解释的现象。
 *
 * 不阻断登记与保存（业务上允许先登记再补），只在两个动作上硬拦：
 * convertToOpportunity / convertToClient —— 因为这两步要拿信用代码去 MES 查重。
 */
export const needsCreditCode = (l) => !!l && Number(l.opportunity_flag) === 1 && !String(l.credit_code || '').trim()

/** 硬拦文案：缺信用代码时不许转商机/转客户 */
const creditGuard = (l, actionLabel) => ({
  code: 500,
  msg: `${actionLabel}需先补全统一社会信用代码，客户据此查重`,
  missing: ['credit_code'],
})

export function decorateLead(l) {
  if (!l) return null
  const owner = staffOf(l.owner_user_id)
  const ct = dictOf('CUSTOMER_TYPE').find((x) => x.dict_value === l.customer_type)
  return {
    ...clone(l),
    leadCode: 'LD' + l.leadId,
    statusName: statusLabel(l.status),
    statusTagType: statusTagType(l.status),
    statusGroup: statusGroup(l.status),
    oppFlagName: labelOf(OPP_FLAG, l.opportunity_flag),
    /* 来源名走 sourceLabel（字典优先），与 report.js 报表标签同口径；
       导出 xlsx / 导入模板的「一级来源」列都取自这两个字段，跟着一起生效。 */
    sourceL1Name: sourceLabel('l1', l.source_l1),
    sourceL2Name: sourceLabel('l2', l.source_l2),
    industryName: labelOf(INDUSTRY, l.industry),
    customerTypeName: ct ? ct.dict_label : '',
    intentLevelName: labelOf(INTENT_LEVEL, l.intent_level),
    urgencyName: labelOf(URGENCY, l.urgency),
    closeReasonName: labelOf(CLOSE_REASON, l.close_reason),
    provinceName: regionName(l.province_code),
    cityName: regionName(l.city_code),
    ownerName: owner ? owner.name : l.ownerName || '',
    activityName: (activities.find((a) => Number(a.activity_id) === Number(l.activity_id)) || {}).activity_name || '',
    incompleteOwnerName: (staffOf(l.incomplete_owner_id) || {}).name || '',
    firstFollowOverdue: !l.first_follow_time && !!l.first_follow_deadline && isPast(l.first_follow_deadline),
    /* 列表/详情都靠它显示「补信用代码」提示（见 needsCreditCode 的注释） */
    needCreditCode: needsCreditCode(l),
    actions: (() => {
      const actions = actionsOf(l)
      if (actions.CONVERT_OPP && !followLogs.some((f) => !f.deleted && Number(f.subjectId) === Number(l.leadId) && VALID_OPPORTUNITY_RESULTS.includes(f.followResult))) actions.CONVERT_OPP = false
      return actions
    })(),
  }
}

const regionName = (code) => {
  if (!code) return ''
  for (const p of REGIONS) {
    if (p.value === code) return p.label
    const c = p.children.find((x) => x.value === code)
    if (c) return c.label
  }
  return String(code)
}

/* ============================================================
 * 字段校验：金额、时间、联系方式
 * ============================================================ */
const MOBILE_RE = /^1[3-9]\d{9}$/
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const AMOUNT_MAX = 1e9 // 10 亿，超过基本是误输入

/** 返回错误文案或空串 */
const checkContact = (mobile, email) => {
  if (mobile && !MOBILE_RE.test(String(mobile))) return '手机号格式不对（应为 11 位，以 1 开头）'
  if (email && !EMAIL_RE.test(String(email))) return '邮箱格式不对'
  return ''
}

const checkAmount = (n, label) => {
  const v = Number(n)
  if (Number.isNaN(v)) return `${label}必须是数字`
  if (v < 0) return `${label}不能为负数`
  if (v > AMOUNT_MAX) return `${label}超过上限（10 亿）`
  return ''
}

/* 时间比较用字符串即可：格式统一为 YYYY-MM-DD HH:mm:ss，字典序等于时间序 */
const checkNotFuture = (t, label) => {
  if (t && String(t) > now()) return `${label}不能晚于当前时间`
  return ''
}

/* ============================================================
 * 角色权限：谁能碰系统级配置与账号
 * 需求 5.9：系统管理员维护基础字典、用户权限、流程规则；二级管理员管本部门
 * ============================================================ */
const ADMIN_ROLES = ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR']
const canEditConfig = (me) => !!me && ADMIN_ROLES.indexOf(me.role) >= 0
/* 需求 5.9：二级管理员「管理本部门账号」；一级超管管全部 */
const canManageAccounts = (me) => !!me && ADMIN_ROLES.indexOf(me.role) >= 0
const isSuperAdmin = (me) => !!me && me.role === 'SUPER_ADMIN'
/** 二级管理员只能碰本部门的人 */
const inMyDept = (me, row) => isSuperAdmin(me) || String(row.dept || '') === String(me.dept || '')

const decorateOpp = (o) => {
  if (!o) return null
  /* 客户信息一律从关联系索派生：商机对象上没有、也不该有客户名/编码（客户档案是赢单才建的），
     但「商机详情 → 发起报价」需要知道报给谁。不派生的话前端只能去翻线索表，
     或者在页面里猜一个客户名 —— 两条路都会造出和商机对不上的报价单。
     线索还没挂客户档案时 customerCode 给空串（报价单允许只有客户名），不编一个编码出来。 */
  const srcLead = o.lead_id ? findLead(o.lead_id) : null
  return {
    ...clone(o),
    stageName: labelOf(OPP_STAGE, o.stage),
    statusName: labelOf(OPP_STATUS, o.status),
    statusTagType: (OPP_STATUS.find((s) => s.value === o.status) || {}).tagType || 'info',
    ownerName: (staffOf(o.owner_user_id) || {}).name || o.ownerName || '',
    leadCode: o.lead_id ? 'LD' + o.lead_id : '',
    /* leadId 是给页面跳转用的数字别名（leadCode 是给人看的编码，两者别混用） */
    leadId: o.lead_id ? Number(o.lead_id) : null,
    customerCode: o.customer_code || (srcLead && srcLead.customer_code) || '',
    ...pipelineView(o),
    customerName: o.customer_name || (srcLead && srcLead.customerName) || '',
    /* 合同落定信息：只有赢单后才有，未赢单时统一给空值，
       避免前端到处写 o.contract_amount || 0 时把「没签」显示成「0 元」 */
    contract_amount: Number(o.contract_amount || 0),
    order_no: o.order_no || '',
    sign_date: o.sign_date || '',
    hasContract: !!(o.order_no || Number(o.contract_amount || 0) > 0),
  }
}

const findLead = (id) => leads.find((l) => Number(l.leadId) === Number(id))
const findLeadAlive = (id) => {
  const l = findLead(id)
  return l && !l.deleted ? l : null
}
const findOpp = (id) => opportunities.find((o) => Number(o.oppId) === Number(id))

/* ============================================================
 * 字典（可维护）：来源/行业/关闭原因内置，客户类型由业务维护
 * ============================================================ */
const DICT_ALIAS = {
  SOURCE_L1: 'SOURCE_L1',
  SOURCE_L2: 'SOURCE_L2',
  INDUSTRY: 'INDUSTRY',
  CLOSE_REASON: 'CLOSE_REASON',
  CUSTOMER_TYPE: 'CUSTOMER_TYPE',
}

/** 大小写与下划线不敏感：CUSTOMER_TYPE / customer_type / customerType 都认 */
export function canonicalDictType(t) {
  const k = String(t || '')
    .replace(/_/g, '')
    .toUpperCase()
  const map = { SOURCEL1: 'SOURCE_L1', SOURCEL2: 'SOURCE_L2', INDUSTRY: 'INDUSTRY', CLOSEREASON: 'CLOSE_REASON', CUSTOMERTYPE: 'CUSTOMER_TYPE' }
  return map[k] || ''
}

const DICT_FALLBACK = {
  SOURCE_L1: SOURCE_L1,
  SOURCE_L2: SOURCE_L2,
  INDUSTRY: INDUSTRY,
  CLOSE_REASON: CLOSE_REASON,
  CUSTOMER_TYPE: CUSTOMER_TYPE,
}

/** 取某类字典的启用项（status=1）。内置项读 fallback，管理员增删改读 dicts 覆盖 */
export function dictOf(type) {
  const key = canonicalDictType(type)
  if (!key) return []
  const rows = dicts.filter((d) => canonicalDictType(d.dict_type) === key)
  if (!rows.length) {
    return (DICT_FALLBACK[key] || []).map((x) => ({
      dict_value: x.value,
      dict_label: x.label,
      parent: x.parent || '',
      is_builtin: 1,
      status: 1,
    }))
  }
  return rows
    .filter((d) => d.status !== 0)
    .map((d) => ({ ...clone(d), is_builtin: d.is_builtin || 0 }))
}

export function listDict(type, includeDisabled = false) {
  const key = canonicalDictType(type)
  if (!key) return { code: 500, msg: '未知字典类型' }
  const rows = dicts.filter((d) => canonicalDictType(d.dict_type) === key)
  if (!rows.length) {
    return {
      code: 200,
      msg: '操作成功',
      rows: (DICT_FALLBACK[key] || []).map((x) => ({
        dict_value: x.value,
        dict_label: x.label,
        parent: x.parent || '',
        is_builtin: 1,
        status: 1,
        remark: '',
      })),
      total: (DICT_FALLBACK[key] || []).length,
    }
  }
  const out = rows.filter((d) => includeDisabled || d.status !== 0)
  return { code: 200, msg: '操作成功', rows: clone(out), total: out.length }
}

export function saveDict(d) {
  /* 5.9：来源类字典由市场部维护，其余（行业/关闭原因/客户类型）只有超管能改 */
  if (!canEditDict(operatorNow().role, (d || {}).dict_type)) {
    return { code: 403, msg: '当前角色不能维护该字典' }
  }
  const data = clone(d || {})
  const key = canonicalDictType(data.dict_type)
  if (!key) return { code: 500, msg: '字典类型不支持：' + (data.dict_type || '') }
  const value = String(data.dict_value || '').trim()
  const label = String(data.dict_label || '').trim()
  if (!value) return { code: 500, msg: '请填写编码' }
  if (!label) return { code: 500, msg: '请填写名称' }

  const editing = String(data.editing || '').trim()
  const exists = dicts.find((x) => canonicalDictType(x.dict_type) === key && String(x.dict_value) === value)
  if (!editing && exists && exists.status !== 0) return { code: 500, msg: '编码已存在：' + value }

  if (exists) {
    // 同码再保存 = 恢复启用（停用后再加回来，不产生重复行）
    exists.dict_label = label
    exists.status = 1
    exists.remark = String(data.remark || exists.remark || '')
    invalidateSourceLabel() // 改了名字/恢复启用，列表与导出的来源标签必须重算
    return { code: 200, msg: '已保存', data: clone(exists) }
  }

  const row = {
    dict_id: nextId(),
    dict_type: key,
    dict_value: value,
    dict_label: label,
    parent: String(data.parent || ''),
    status: 1,
    remark: String(data.remark || ''),
    is_builtin: 0,
  }
  dicts.push(row)
  invalidateSourceLabel() // 新增项也要重建映射，否则新 value 在列表里解析成空
  return { code: 200, msg: '已新增', data: clone(row) }
}

export function delDict(d) {
  if (!canEditDict(operatorNow().role, (d || {}).dict_type)) {
    return { code: 403, msg: '当前角色不能维护该字典' }
  }
  const data = clone(d || {})
  const key = canonicalDictType(data.dict_type)
  if (!key) return { code: 500, msg: '字典类型不支持：' + (data.dict_type || '') }
  const value = String(data.dict_value || '').trim()
  const row = dicts.find((x) => canonicalDictType(x.dict_type) === key && String(x.dict_value) === value)
  if (!row) {
    // 内置项在 dicts 里没有实体行：先落一行再停用，保证「历史数据仍能解析中文」
    const fb = (DICT_FALLBACK[key] || []).find((x) => String(x.value) === value)
    if (!fb) return { code: 500, msg: '字典项不存在：' + value }
    dicts.push({
      dict_id: nextId(),
      dict_type: key,
      dict_value: value,
      dict_label: fb.label,
      parent: fb.parent || '',
      status: 0,
      remark: '由内置项停用',
      is_builtin: 1,
    })
    invalidateSourceLabel() // 停用 → 该 value 回退 constants 的 label
    return { code: 200, msg: '已停用（历史数据仍可解析）' }
  }
  // 一律软删：硬删会让已被线索引用的编码解析成空
  row.status = 0
  invalidateSourceLabel()
  return { code: 200, msg: '已停用（历史数据仍可解析，同码再保存可恢复）' }
}

/* ============================================================
 * 枚举与人员
 * ============================================================ */
export function enums() {
  return {
    code: 200,
    msg: '操作成功',
    data: {
      leadStatus: LEAD_STATUS,
      oppFlag: OPP_FLAG,
      closeReason: dictOf('CLOSE_REASON').map((d) => ({ value: d.dict_value, label: d.dict_label })),
      oppStage: OPP_STAGE,
      oppStatus: OPP_STATUS,
      sourceL1: dictOf('SOURCE_L1').map((d) => ({ value: d.dict_value, label: d.dict_label })),
      sourceL2: dictOf('SOURCE_L2').map((d) => ({ value: d.dict_value, label: d.dict_label, parent: d.parent })),
      industry: dictOf('INDUSTRY').map((d) => ({ value: d.dict_value, label: d.dict_label })),
      customerTypes: dictOf('CUSTOMER_TYPE').map((d) => ({ value: d.dict_value, label: d.dict_label })),
      /* 客户档案的两个枚举（来自 MES 口径）：主体类型（企业/个人）与客户等级。
         注意 customerTypes 是线索上的「新客户/存量客户」，两者不可混用 —— 页面上是两个字段。
         customerSources 与 sourceL1 同源，单独给一份是为了客户表单语义清楚。 */
      customerEntityTypes: CUSTOMER_ENTITY_TYPE,
      customerLevels: CUSTOMER_LEVEL,
      customerSources: dictOf('SOURCE_L1').map((d) => ({ value: d.dict_value, label: d.dict_label })),
      followModes: FOLLOW_MODE,
      followResults: FOLLOW_RESULT,
      intentLevels: INTENT_LEVEL,
      regions: REGIONS,
      staff: demoStaff(),
      /* 报表按活动维度筛选要用；活动是业务数据不是字典，只给未删除的 */
      activities: activities.filter((a) => !a.deleted).map((a) => ({ value: a.activityId, label: a.activityName })),
      roles: Object.keys(ROLE_LABEL).map((k) => ({ value: k, label: ROLE_LABEL[k] })),
      scopeText: SCOPE_TEXT,
      actionLabel: ACTION_LABEL,
      config: getConfig(),
      currentUserId: getCurrentUserId(),
    },
  }
}

/* 人员：默认全部启用；active=0 表示已停用（离职/调岗）。
   停用不删除 —— 历史线索的负责人名与分配链要能解析出人。 */
export const listStaff = () =>
  demoStaff().map((s) => ({ ...s, active: s.active === 0 ? 0 : 1, roleName: ROLE_LABEL[s.role] || s.role }))

export function saveStaff(d) {
  const me = operatorNow()
  if (!canManageAccounts(me)) {
    return { code: 403, msg: '只有管理员可以维护账号' }
  }
  const data = clone(d || {})
  const name = String(data.name || '').trim()
  if (!name) return { code: 500, msg: '请填写姓名' }
  if (!data.role) return { code: 500, msg: '请选择角色' }
  if (!ROLE_LABEL[data.role]) return { code: 500, msg: '角色不在允许范围内' }
  const dept = String(data.dept || '').trim()
  if (!dept) return { code: 500, msg: '请填写部门' }
  /* 二级管理员：只能建本部门账号，且不能授予超管 */
  if (!isSuperAdmin(me)) {
    if (dept !== String(me.dept || '')) return { code: 403, msg: '只能维护本部门（' + me.dept + '）的账号' }
    if (String(data.role) === 'SUPER_ADMIN') return { code: 403, msg: '只有系统管理员可以授予超级管理员' }
  }

  const id = Number(data.userId)
  if (id) {
    const s = STAFF.find((x) => Number(x.userId) === id)
    if (!s) return { code: 500, msg: '账号不存在' }
    /* 二级管理员不能动超管，也不能跨部门改人 */
    if (!isSuperAdmin(me)) {
      if (s.role === 'SUPER_ADMIN') return { code: 403, msg: '不能修改超级管理员账号' }
      if (!inMyDept(me, s)) return { code: 403, msg: '只能维护本部门的账号' }
    }
    /* 不能改自己的角色：一旦把自己降级，可能就没有管理员能改回来 */
    if (Number(id) === Number(me.userId) && data.role !== s.role) {
      return { code: 403, msg: '不能修改自己的角色，请用另一个系统管理员账号操作' }
    }
    /* 不允许把最后一个系统管理员降级或停用，否则没人能进系统 */
    if (s.role === 'SUPER_ADMIN' && data.role !== 'SUPER_ADMIN') {
      const others = STAFF.filter((x) => x.role === 'SUPER_ADMIN' && Number(x.userId) !== id && x.active !== 0)
      if (!others.length) return { code: 500, msg: '至少保留一个启用状态的系统管理员' }
    }
    Object.assign(s, { name, role: data.role, dept, region: String(data.region || ''), mobile: String(data.mobile || '') })
    return { code: 200, msg: '已保存', data: { ...s } }
  }

  const maxId = STAFF.reduce((a, x) => Math.max(a, Number(x.userId) || 0), 1000)
  const row = {
    userId: maxId + 1,
    name,
    role: data.role,
    dept,
    region: String(data.region || ''),
    mobile: String(data.mobile || ''),
    active: 1,
  }
  STAFF.push(row)
  return { code: 200, msg: '账号已新增', data: { ...row } }
}

/** 账号页专用：返回当前身份可管理的账号，以及能授予的角色范围 */
export function listManageableStaff() {
  const me = operatorNow()
  const superAdmin = isSuperAdmin(me)
  const rows = listStaff().filter((s) => (superAdmin ? true : String(s.dept || '') === String(me.dept || '')))
  const roleOptions = Object.keys(ROLE_LABEL)
    .filter((r) => (superAdmin ? true : r !== 'SUPER_ADMIN'))
    .map((r) => ({ value: r, label: ROLE_LABEL[r] }))
  return {
    code: 200,
    msg: '操作成功',
    data: { rows, canManage: canManageAccounts(me), isSuper: superAdmin, dept: me.dept, roleOptions },
  }
}

export function setStaffActive(userId, active) {
  const me = operatorNow()
  if (!canManageAccounts(me)) {
    return { code: 403, msg: '只有管理员可以启用或停用账号' }
  }
  const s = STAFF.find((x) => Number(x.userId) === Number(userId))
  if (!s) return { code: 500, msg: '账号不存在' }
  if (!isSuperAdmin(me)) {
    if (s.role === 'SUPER_ADMIN') return { code: 403, msg: '不能停用超级管理员账号' }
    if (!inMyDept(me, s)) return { code: 403, msg: '只能维护本部门的账号' }
  }
  const next = active ? 1 : 0
  if (!next && s.role === 'SUPER_ADMIN') {
    const others = STAFF.filter((x) => x.role === 'SUPER_ADMIN' && Number(x.userId) !== Number(userId) && x.active !== 0)
    if (!others.length) return { code: 500, msg: '至少保留一个启用状态的系统管理员' }
  }
  if (!next && Number(userId) === Number(getCurrentUserId())) {
    return { code: 500, msg: '不能停用当前登录账号' }
  }
  s.active = next
  return { code: 200, msg: next ? '已启用' : '已停用（历史线索仍显示该负责人姓名）', data: { ...s } }
}

export function crmMe() {
  const me = STAFF.find((s) => Number(s.userId) === Number(getCurrentUserId())) || STAFF[0]
  return { code: 200, msg: '操作成功', data: { ...me, roleLabel: ROLE_LABEL[me.role], scopeText: SCOPE_TEXT[me.role] } }
}

/**
 * 切换当前操作人。
 *
 * opts.persist=false：只换本次会话的身份，不写记忆。给「操作指引」用 ——
 * 它会在引导开始时切到被引导的角色、结束时切回，中途关掉若写进记忆，
 * 下次打开就成了别人的身份，而且用户不知道自己"被切换"了。
 */
export function saveRole(userId, opts) {
  const s = staffOf(userId)
  if (!s) return { code: 500, msg: '人员不存在' }
  if(ARCHIVED_DEMO_USER_IDS.has(Number(userId)))return {code:500,msg:'该历史演示账号已归档，请选择当前同角色账号'}
  setCurrentUserId(s.userId, opts)
  return { code: 200, msg: '已切换', data: s }
}

export function configApi() {
  return { code: 200, msg: '操作成功', data: getConfig() }
}

export function saveConfig(d) {
  const me = operatorNow()
  if (!canEditConfig(me)) {
    return { code: 403, msg: '只有管理员可以修改时限与提醒规则' }
  }
  const patch = clone(d || {})
  const cur = getConfig()
  /* alerts / channels 是嵌套对象，展开合并；否则前端只传改过的那一项会把其余项清空 */
  const out = setConfig({
    accept_hours: Number(patch.accept_hours) || DEFAULT_CONFIG.accept_hours,
    first_follow_hours: Number(patch.first_follow_hours) || DEFAULT_CONFIG.first_follow_hours,
    hold_days: Number(patch.hold_days) || DEFAULT_CONFIG.hold_days,
    escalate_enabled: patch.escalate_enabled !== undefined ? !!patch.escalate_enabled : cur.escalate_enabled,
    escalate_hours: Number(patch.escalate_hours) || cur.escalate_hours,
    alerts: { ...DEFAULT_CONFIG.alerts, ...(cur.alerts || {}), ...(patch.alerts || {}) },
    channels: { ...DEFAULT_CONFIG.channels, ...(cur.channels || {}), ...(patch.channels || {}) },
  })
  return { code: 200, msg: '已保存，新分配线索按新值计算，历史不回溯', data: out }
}

/* ============================================================
 * 线索登记与查询
 * ============================================================ */

/** 7 项必填：联系人、联系方式(至少一项)、来源一级、获取时间、行业、区域、需求描述
 *  客户/公司名称改为选填（登记时常常只知道联系人和电话，名称可后续补全）。 */
export function missingFields(l) {
  const miss = []
  if (!String(l.contactName || '').trim()) miss.push('联系人')
  const hasContact = ['contactMobile', 'contactEmail', 'wechatId'].some((k) => String(l[k] || '').trim())
  if (!hasContact) miss.push('联系方式（电话/邮箱/微信至少一项）')
  if (!String(l.source_l1 || '').trim() || l.source_l1 === 'UNKNOWN') miss.push('来源渠道（一级来源）')
  if (!String(l.acquisition_time || '').trim()) miss.push('获取时间')
  if (!String(l.industry || '').trim()) miss.push('所属行业')
  if (!String(l.province_code || '').trim()) miss.push('所在区域')
  if (!String(l.demand_desc || '').trim()) miss.push('需求描述')
  return miss
}

/** 按当前用户角色裁剪可见范围（原型模拟，不是鉴权；真后端必须用行级权限） */
function scopeFilter(rows, me) {
  if (!me) return rows
  /* 部门成员 id：本部门 = STAFF 里同 dept 的人。真后端应由组织架构接口给，这里按静态表反查 */
  const deptIds = (dept) => STAFF.filter((x) => x.dept === dept).map((x) => Number(x.userId))

  switch (me.role) {
    case 'MARKET_STAFF':
      return rows.filter((l) => Number(l.create_by) === Number(me.userId))
    case 'MARKET_ADMIN':
      /* 市场部负责人：本部门录入的线索（含已经分给销售的，他要看跟进进度） */
      return rows.filter((l) => deptIds(me.dept).indexOf(Number(l.create_by)) >= 0)
    case 'SALES':
    case 'ENGINEER':
    case 'ASSISTANT':
      return rows.filter((l) => Number(l.owner_user_id) === Number(me.userId))
    case 'SALES_DIRECTOR':
      /* 销售负责人：本部门人员名下的线索 + **尚未分配的线索**。
         分配权已按 V1 反馈第 2 条收归销售侧，如果这里只按 owner_user_id 过滤，
         待分配线索的 owner 是 null，他进分配台会是空列表、点开详情还会 403——
         等于权限给了但用不了。未分配线索的对口接收方就是销售负责人。 */
      return rows.filter(
        (l) => l.owner_user_id === null || l.owner_user_id === undefined || deptIds(me.dept).indexOf(Number(l.owner_user_id)) >= 0
      )
    case 'BIZ_MANAGER': {
      /* 商务：只看自己承接的客户对应的线索 */
      const mine = clients.filter((c) => !c.deleted && Number(c.bizOwnerId) === Number(me.userId)).map((c) => c.clientCode)
      return rows.filter((l) => mine.indexOf(l.client_code) >= 0)
    }
    default:
      return rows // 系统管理员、管理层：全量
  }
}

export function listLeads(q) {
  const query = q || {}
  const me = STAFF.find((s) => Number(s.userId) === Number(getCurrentUserId()))
  let rows = leads.filter((l) => !l.deleted)
  rows = scopeFilter(rows, me)

  const sourceL1 = pick(query, 'source_l1', 'sourceL1')
  if (sourceL1) rows = rows.filter((l) => l.source_l1 === sourceL1)
  const sourceL2 = pick(query, 'source_l2', 'sourceL2')
  if (sourceL2) rows = rows.filter((l) => l.source_l2 === sourceL2)
  const status = pick(query, 'status')
  if (status) rows = rows.filter((l) => (Array.isArray(status) ? status.includes(l.status) : l.status === status))
  const group = pick(query, 'statusGroup')
  if (group) rows = rows.filter((l) => statusGroup(l.status) === group)
  const province = pick(query, 'province_code', 'provinceCode')
  if (province) rows = rows.filter((l) => l.province_code === province)
  const city = pick(query, 'city_code', 'cityCode')
  if (city) rows = rows.filter((l) => l.city_code === city)
  const industry = pick(query, 'industry')
  if (industry) rows = rows.filter((l) => l.industry === industry)
  const customerType = pick(query, 'customer_type', 'customerType')
  if (customerType) rows = rows.filter((l) => l.customer_type === customerType)
  const oppFlag = pick(query, 'opportunity_flag', 'opportunityFlag')
  if (oppFlag !== undefined) rows = rows.filter((l) => Number(l.opportunity_flag) === Number(oppFlag))
  const ownerId = pick(query, 'owner_user_id', 'ownerUserId')
  if (ownerId) rows = rows.filter((l) => Number(l.owner_user_id) === Number(ownerId))
  const activityId = pick(query, 'activity_id', 'activityId')
  if (activityId) rows = rows.filter((l) => Number(l.activity_id) === Number(activityId))
  const acceptStatus = pick(query, 'accept_status', 'acceptStatus')
  if (acceptStatus !== undefined) rows = rows.filter((l) => Number(l.accept_status) === Number(acceptStatus))

  const overdue = pick(query, 'firstFollowOverdue', 'first_follow_overdue')
  if (overdue === true || overdue === 'true') rows = rows.filter((l) => !l.first_follow_time && l.first_follow_deadline && isPast(l.first_follow_deadline))

  const tStart = pick(query, 'time_start', 'startDate')
  if (tStart) rows = rows.filter((l) => String(l.acquisition_time || '') >= String(tStart))
  const tEnd = pick(query, 'time_end', 'endDate')
  if (tEnd) rows = rows.filter((l) => String(l.acquisition_time || '') <= String(tEnd) + ' 23:59:59')

  const kw = pick(query, 'keyword')
  if (kw) {
    const k = String(kw).toLowerCase()
    /* 形如完整线索编码（LD9105）时按编码精确匹配：客户档案页要从 sourceLeadCode 反查来源线索，
       而 leadCode 是派生字段（'LD'+leadId），不在下面的字段表里，不特殊处理就永远查不到。
       只在「整个关键词就是一条完整编码」时启用 —— 否则搜「LD」会把全部线索都命中。 */
    const asCode = /^ld(\d+)$/i.exec(String(kw).trim())
    rows = rows.filter((l) =>
      asCode
        ? Number(l.leadId) === Number(asCode[1])
        : [l.customerName, l.contactName, l.contactMobile, l.contactEmail, l.demand_desc, l.credit_code]
            .some((v) => String(v || '').toLowerCase().includes(k))
    )
  }

  // 排序：有下次跟进时间的优先按时间，其余按创建时间倒序
  rows = rows.slice().sort((a, b) => {
    if (a.nextFollowTime && b.nextFollowTime) return String(a.nextFollowTime) < String(b.nextFollowTime) ? -1 : 1
    if (a.nextFollowTime) return -1
    if (b.nextFollowTime) return 1
    return String(b.createTime || '') < String(a.createTime || '') ? -1 : 1
  })

  const page = paginate(rows, query)
  return { ...page, rows: page.rows.map(decorateLead) }
}

export function getLead(id) {
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在或已删除' }
  /* 详情页也要走数据范围：否则知道 ID 就能看别人线索的客户电话 */
  const me = STAFF.find((s) => Number(s.userId) === Number(getCurrentUserId()))
  if (!scopeFilter([l], me).length) {
    return { code: 403, msg: '该线索不在你的数据范围内，如需查看请联系管理员' }
  }
  return {
    code: 200,
    msg: '操作成功',
    data: {
      lead: decorateLead(l),
      assignLogs: assignLogs.filter((x) => Number(x.lead_id) === Number(l.leadId)).slice().reverse(),
      statusLogs: statusLogs.filter((x) => Number(x.lead_id) === Number(l.leadId)).slice().reverse(),
      follows: followLogs
        .filter((x) => Number(x.subjectId) === Number(l.leadId) && !x.deleted)
        .slice()
        .sort((a, b) => (String(a.followTime) < String(b.followTime) ? 1 : -1)),
      opportunity: l.opportunity_id ? decorateOpp(findOpp(l.opportunity_id)) : null,
      client: clients.find((c) => Number(c.leadId) === Number(l.leadId)) || null,
    },
  }
}

/**
 * 落地「客户查重结论」—— 登记页按手机号查到已有客户后，用户必须二选一，这里负责把它写进线索。
 *
 * 两种输入互斥：
 *   · customerCode    命中同一客户 → 线索挂到该客户档案（customer_code），后续归属、报表按客户聚合
 *   · dupIgnoreReason 判为不同客户 → **不挂档案**，只把理由留在 dup_ignore_reason + 字段日志
 * 两个都不传 = 没查/没命中，不动任何字段。空串按「没传」处理（前端也可能这么传）。
 *
 * 为什么必须校验：
 *   · customerCode 指向不存在的客户 → 线索挂在查不到的客户上，报表按客户编码聚合时冒出「无主线索」，
 *     而且事后查不出是哪一步挂错的（这是最典型的一种静默脏数据）。
 *   · 已作废客户不能承接新线索（作废就是「不再挂新单」的意思）。
 *   · 已经挂过 A 客户再传 B → 拒绝，不静默改挂；要改挂先转客户/由管理员处理。
 *   · 理由 <4 字不算理由，等于把「我懒得看」写成豁免，复核时没有信息量。
 */
function applyCustomerDup(lead, data, me) {
  const code = String(data.customerCode || '').trim()
  const reason = String(data.dupIgnoreReason || '').trim()
  if (code && reason) {
    return { code: 500, msg: 'customerCode 与 dupIgnoreReason 不能同时传：同一客户和不同客户只能选一个结论' }
  }
  if (code) {
    const hit = getMesCustomer(code)
    if (hit.code !== 200) return { code: 500, msg: '关联的客户不存在：' + code }
    if (Number(hit.data.valid) !== 1) return { code: 500, msg: '关联的客户已作废：' + hit.data.customerCode }
    if (lead.customer_code && String(lead.customer_code).toUpperCase() !== String(hit.data.customerCode).toUpperCase()) {
      return { code: 500, msg: `该线索已关联客户 ${lead.customer_code}，不能改挂到 ${hit.data.customerCode}` }
    }
    lead.customer_code = hit.data.customerCode
    return { code: 200, msg: '已关联客户 ' + hit.data.customerCode }
  }
  if (reason) {
    if (reason.length < 4) return { code: 500, msg: '判为不同客户的理由至少 4 个字（复核时要能看出凭什么判断）' }
    if (lead.dup_ignore_reason && String(lead.dup_ignore_reason) === reason) return { code: 200, msg: '理由未变化' }
    lead.dup_ignore_reason = reason
    fieldLogs.unshift({
      log_id: nextId(),
      lead_id: lead.leadId,
      field: 'dup_ignore_reason',
      field_label: FIELD_LABEL.dup_ignore_reason,
      old_value: '',
      new_value: reason,
      operator_id: me.userId,
      operatorName: me.name,
      op_time: now(),
    })
    return { code: 200, msg: '已记录「判为不同客户」的理由' }
  }
  return { code: 200, msg: 'ok' }
}

export function saveLead(d) {
  const data = clone(d || {})
  const me = operatorNow()
  const cfg = getConfig()

  /* ---------- 修改 ---------- */
  if (data.leadId) {
    const l = findLeadAlive(data.leadId)
    if (!l) return { code: 500, msg: '线索不存在' }
    /* 字段编辑按数据范围判定，不能只靠界面把按钮藏起来 */
    if (!canEditLead(me.role, l, me.userId, STAFF)) {
      return { code: 403, msg: '无权修改该线索：仅录入人、本部门负责人、系统管理员，或被指派的补全责任人可编辑' }
    }
    if (l.status === 'COMPLETED') {
      const keys = Object.keys(data).filter((k) => ['leadId', 'remark', 'nextFollowTime', 'from_status'].indexOf(k) < 0)
      if (keys.length) return { code: 500, msg: '「已完成」线索仅可修改备注与下次跟进时间（其余字段已锁定）' }
    }
    if (l.status === 'INVALID_CLOSED') return { code: 500, msg: '已关闭线索不可直接修改，请先重开' }

    const err = guardMsg(l, 'UPDATE', data)
    // UPDATE 不在过渡表里时 guardMsg 会报「不支持」，这里单独放行（只改字段不改状态）
    if (err && l.status !== 'INVALID_CLOSED') {
      // 只做乐观锁校验
      if (data.from_status && String(data.from_status) !== String(l.status)) return { code: 500, msg: err }
    }

    /* opportunity_flag 不在这里：商机判断只能由跟进结果推导（applyFollowFlag），
       否则档案页能绕过跟进直接改，合并等于没做。登记时的初判在「新增」分支保留。 */
    const EDITABLE = [
      'customerName', 'contactName', 'contactMobile', 'contactEmail', 'wechatId', 'area', 'businessType', 'visitType',
      'acquisition_time', 'industry', 'province_code', 'city_code', 'source_l1', 'source_l2', 'activity_id',
      'demand_desc', 'credit_code', 'reception_no', 'customer_type', 'intent_level',
      'remark', 'nextFollowTime', 'incomplete_owner_id', 'incomplete_deadline',
      'device_type', 'customer_scale', 'expect_purchase_time', 'urgency',
    ]
    /* 先校验再赋值：校验失败时不能留下「字段已改、接口报错」的脏数据 */
    const nextMobile = data.contactMobile !== undefined ? data.contactMobile : l.contactMobile
    const nextEmail = data.contactEmail !== undefined ? data.contactEmail : l.contactEmail
    const contactErr = checkContact(nextMobile, nextEmail)
    if (contactErr) return { code: 500, msg: contactErr }
    const nextAcq = data.acquisition_time !== undefined ? data.acquisition_time : l.acquisition_time
    const acqErr = checkNotFuture(nextAcq, '获取时间')
    if (acqErr) return { code: 500, msg: acqErr }

    // 所有可能失败的校验先完成，避免报错后仍保存字段和日志。
    if(data.customer_type&&data.customer_type!==l.customer_type&&!dictOf('CUSTOMER_TYPE').some(x=>x.dict_value===data.customer_type))return {code:500,msg:'客户类型不在字典内：'+data.customer_type}
    const dupErr=applyCustomerDup(l,data,me)
    if(dupErr.code!==200)return dupErr

    const changed = []
    const diff = []
    EDITABLE.forEach((k) => {
      if (data[k] === undefined) return
      const nv = data[k] === null ? '' : data[k]
      const ov = l[k] === undefined || l[k] === null ? '' : l[k]
      if (String(nv) !== String(ov)) {
        changed.push(k)
        diff.push({ field: k, from: ov, to: nv })
        l[k] = nv
      }
    })
    // 逐字段留痕：状态日志只记「谁在什么时候改了什么状态」，
    // 但需求六-6 要求「来源、责任人、关键字段变化」也能追溯，这里补上
    if (diff.length) {
      const t = now()
      diff.forEach((d) => {
        fieldLogs.unshift({
          log_id: nextId(),
          lead_id: l.leadId,
          field: d.field,
          field_label: FIELD_LABEL[d.field] || d.field,
          old_value: String(d.from),
          new_value: String(d.to),
          operator_id: me.userId,
          operatorName: me.name,
          op_time: t,
        })
      })
    }

    if (l.status === 'INCOMPLETE' && missingFields(l).length === 0) {
      applyStatus(l, 'SUBMIT_REVIEW', { reason: '必填项补录齐全', operator: me, cfg })
      return { code: 200, msg: '必填项已补齐，已自动提交，进入待分配', data: decorateLead(l) }
    }

    if (changed.length) applyStatus(l, 'UPDATE', { reason: changed.join(','), operator: me, cfg })
    return { code: 200, msg: '已保存', data: decorateLead(l) }
  }

  /* ---------- 新增 ---------- */
  const row = {
    leadId: nextId() + 900000,
    customerName: String(data.customerName || '').trim(),
    contactName: String(data.contactName || '').trim(),
    contactMobile: String(data.contactMobile || '').trim(),
    contactEmail: String(data.contactEmail || '').trim(),
    wechatId: String(data.wechatId || '').trim(),
    area: String(data.area || ''),
    businessType: String(data.businessType || ''),
    visitType: data.visitType || 'PHONE',
    leadSource: '',
    status: '',
    owner_user_id: null,
    ownerName: '',
    accept_status: 0,
    assign_time: '',
    accept_time: '',
    first_follow_deadline: '',
    first_follow_time: '',
    lastFollowTime: '',
    nextFollowTime: '',
    opportunity_flag: data.opportunity_flag === undefined ? null : data.opportunity_flag,
    opportunity_id: null,
    close_reason: '',
    close_remark: '',
    incomplete_owner_id: data.incomplete_owner_id || null,
    incomplete_deadline: data.incomplete_deadline || '',
    company_id: 1,
    dept_id: null,
    acquisition_time: data.acquisition_time || now(),
    industry: String(data.industry || ''),
    province_code: String(data.province_code || ''),
    city_code: String(data.city_code || ''),
    source_l1: String(data.source_l1 || 'UNKNOWN'),
    source_l2: String(data.source_l2 || ''),
    activity_id: data.activity_id || null,
    demand_desc: String(data.demand_desc || ''),
    credit_code: String(data.credit_code || ''),
    /* 客户档案关联与查重豁免理由：由客户查重结论写入（见 applyCustomerDup），
       不是表单字段，登记页不直接编辑 */
    customer_code: '',
    dup_ignore_reason: '',
    create_by: me.userId,
    create_by_name: me.name,
    createTime: now(),
    customer_type: String(data.customer_type || ''),
    reception_no: String(data.reception_no || ''),
    intent_level: data.intent_level || null,
    device_type: String(data.device_type || ''),
    customer_scale: String(data.customer_scale || ''),
    expect_purchase_time: String(data.expect_purchase_time || ''),
    urgency: String(data.urgency || ''),
    remark: String(data.remark || ''),
    deleted: 0,
  }

  if (row.customer_type && !dictOf('CUSTOMER_TYPE').some((x) => x.dict_value === row.customer_type)) {
    return { code: 500, msg: '客户类型不在字典内：' + row.customer_type }
  }

  const contactErr = checkContact(row.contactMobile, row.contactEmail)
  if (contactErr) return { code: 500, msg: contactErr }
  const timeErr = checkNotFuture(row.acquisition_time, '获取时间')
  if (timeErr) return { code: 500, msg: timeErr }

  const miss = missingFields(row)
  /* 缺项可先登记，但必须指定补全责任人 —— 没人认领的缺项线索等于没人管。
     补全时限改为选填：业务上常常当期就补，强行要一个日期只会被随便填一个。 */
  if (miss.length && !row.incomplete_owner_id) {
    return { code: 500, msg: `「${miss.join('、')}」未填，请指定补全责任人` }
  }

  /* 目标状态先算好，再交给 applyStatus 一次落地。
     ★ 不能先把 row.status 置成目标再调 applyStatus：CREATE 的默认落点是 INCOMPLETE，
       那样 from 已经等于目标态，会写出反向日志；更糟的是缺项时 from=to=INCOMPLETE
       会被 applyStatus 的「同态且非留痕动作」直接 return，登记连一条日志都没有。
       所以 status 保持空，由 toStatus 指定终点：
       缺项 → INCOMPLETE，齐全 → PENDING_ASSIGN（审核环节已按 V1 反馈删除）。 */
  const targetStatus = miss.length ? 'INCOMPLETE' : 'PENDING_ASSIGN'

  /* 客户查重结论：校验不过就返回，此时线索还没进 leads 数组，不会留下半条脏数据 */
  const dupErr = applyCustomerDup(row, data, me)
  if (dupErr.code !== 200) return dupErr

  leads.unshift(row)
  /* 一条日志从空状态直达目标状态。原来「先 CREATE 到 INCOMPLETE、再 SUBMIT_REVIEW」
     两步走，会多出一次反向跳变；资料齐全时登记本身就落到待分配，不需要中间态。 */
  applyStatus(row, 'CREATE', {
    reason: miss.length ? '缺项登记' : '资料齐全',
    operator: me,
    toStatus: targetStatus,
  })

  return {
    code: 200,
    msg: miss.length ? `已登记为「待补全」（缺：${miss.join('、')}）` : '登记成功',
    data: decorateLead(row),
  }
}

export function delLead(ids) {
  const list = Array.isArray(ids) ? ids : [ids]
  let n = 0
  list.forEach((id) => {
    const l = findLeadAlive(id)
    if (!l) return
    if (l.status === 'COMPLETED') return
    l.deleted = 1
    n += 1
  })
  return n ? { code: 200, msg: `已删除 ${n} 条（仅逻辑删除，跟进历史保留）` } : { code: 500, msg: '没有可删除的线索' }
}

/* ============================================================
 * 流转动作
 * ============================================================ */
/* 补全后提交：审核环节已删除，这一步只剩「资料补齐 → 进入待分配」。
   动作标识沿用 SUBMIT_REVIEW（历史日志按 key 聚合），对外中文名已是「补全后提交」。 */
export function submitLeadReview(id, d) {
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  if (l.status !== 'INCOMPLETE') {
    return { code: 500, msg: `「${statusLabel(l.status)}」状态无需再提交` }
  }
  const miss = missingFields(l)
  const err = guardMsg(l, 'SUBMIT_REVIEW', d)
  if (err && l.status !== 'INCOMPLETE') return { code: 500, msg: err }
  /* 缺项时不能只说「还缺什么」，要给出下一步动作，否则用户只会反复点提交 */
  if (miss.length) return { code: 500, msg: `仍缺：${miss.join('、')}。请先点「编辑资料」补齐` }
  applyStatus(l, 'SUBMIT_REVIEW', { reason: (d && d.remark) || '资料补齐后提交', operator: operatorNow() })
  return { code: 200, msg: '已提交，进入待分配', data: decorateLead(l) }
}

export function mergeLead(id, targetId, d) {
  const l = findLeadAlive(id)
  const target = findLeadAlive(targetId)
  if (!l) return { code: 500, msg: '线索不存在' }
  if (!target) return { code: 500, msg: '目标线索不存在' }
  if (Number(l.leadId) === Number(target.leadId)) return { code: 500, msg: '不能合并到自己' }
  const err = guardMsg(l, 'MERGE', d)
  if (err) return { code: 500, msg: err }
  // 跟进记录与分配链不改写历史，只把线索关掉并标注去向
  l.close_reason = 'MERGED'
  l.close_remark = `已合并至 LD${target.leadId}`
  applyStatus(l, 'MERGE', { reason: `合并至 LD${target.leadId}`, operator: operatorNow() })
  return { code: 200, msg: `已合并至 LD${target.leadId}`, data: decorateLead(l) }
}

export function assignLead(id, d) {
  const data = clone(d || {})
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const ownerId = Number(data.owner_user_id)
  const owner = staffOf(ownerId)
  if (!owner) return { code: 500, msg: '请选择接收人' }
  const err = guardMsg(l, 'ASSIGN', data, '只有「待分配」的线索可分配')
  if (err) return { code: 500, msg: err }

  const cfg = getConfig()
  const t = now()
  l.owner_user_id = owner.userId
  l.ownerName = owner.name
  l.accept_status = 0
  l.assign_time = t
  l.first_follow_deadline = addHours(t, cfg.first_follow_hours)

  applyStatus(l, 'ASSIGN', { reason: data.remark || `分配给 ${owner.name}`, operator: operatorNow() })
  assignLogs.unshift({
    log_id: nextId(),
    lead_id: l.leadId,
    action: 'ASSIGN',
    from_user_id: null,
    to_user_id: owner.userId,
    reason: String(data.remark || ''),
    operator_id: operatorNow().userId,
    operatorName: operatorNow().name,
    op_time: t,
  })
  pushMsg([owner.userId], MSG_TYPE.ASSIGN, {
    leadId: l.leadId,
    title: `${l.customerName} 已分配给你`,
    content: `请在 24 小时内接收并首次联系`,
  })
  return { code: 200, msg: `已分配给 ${owner.name}`, data: decorateLead(l) }
}

export function acceptLead(id, d) {
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'ACCEPT', d)
  if (err) return { code: 500, msg: err }
  l.accept_status = 1
  l.accept_time = now()
  applyStatus(l, 'ACCEPT', { reason: '', operator: operatorNow() })
  assignLogs.unshift({
    log_id: nextId(),
    lead_id: l.leadId,
    action: 'ACCEPT',
    from_user_id: l.owner_user_id,
    to_user_id: l.owner_user_id,
    reason: '',
    operator_id: operatorNow().userId,
    operatorName: operatorNow().name,
    op_time: now(),
  })
  return { code: 200, msg: '已接收，可开始跟进', data: decorateLead(l) }
}

export function returnLead(id, d) {
  const data = clone(d || {})
  const reason = String(data.reason || '').trim()
  if (!reason) return { code: 500, msg: '退回必须填写原因' }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'RETURN', data)
  if (err) return { code: 500, msg: err }
  const from = l.owner_user_id
  l.accept_status = 2
  l.owner_user_id = null
  l.ownerName = ''
  l.assign_time = ''
  l.first_follow_deadline = ''
  applyStatus(l, 'RETURN', { reason, operator: operatorNow() })
  assignLogs.unshift({
    log_id: nextId(),
    lead_id: l.leadId,
    action: 'RETURN',
    from_user_id: from,
    to_user_id: null,
    reason,
    operator_id: operatorNow().userId,
    operatorName: operatorNow().name,
    op_time: now(),
  })
  pushMsg(marketAdmins(), MSG_TYPE.RETURNED, {
    leadId: l.leadId,
    title: `${l.customerName} 被退回`,
    content: `${operatorNow().name} 退回：${reason}`,
  })
  return { code: 200, msg: '已退回待分配池', data: decorateLead(l) }
}

export function transferLead(ids, d) {
  const data = clone(d || {})
  const list = Array.isArray(ids) ? ids : [ids]
  const owner = staffOf(data.to_user_id)
  if (!owner) return { code: 500, msg: '请选择转交对象' }
  const reason = String(data.reason || '').trim()
  let n = 0
  for (const id of list) {
    const l = findLeadAlive(id)
    if (!l) continue
    const err = guardMsg(l, 'TRANSFER', { ...data, from_status: undefined })
    if (err) continue
    const from = l.owner_user_id
    l.owner_user_id = owner.userId
    l.ownerName = owner.name
    applyStatus(l, 'TRANSFER', { reason: reason || `转交给 ${owner.name}`, operator: operatorNow() })
    assignLogs.unshift({
      log_id: nextId(),
      lead_id: l.leadId,
      action: 'TRANSFER',
      from_user_id: from,
      to_user_id: owner.userId,
      reason,
      operator_id: operatorNow().userId,
      operatorName: operatorNow().name,
      op_time: now(),
    })
    n += 1
  }
  return n ? { code: 200, msg: `已转交 ${n} 条给 ${owner.name}` } : { code: 500, msg: '没有可转交的线索' }
}

export function holdLead(id, d) {
  const data = clone(d || {})
  const reason = String(data.close_reason || '').trim()
  const remark = String(data.close_remark || '').trim()
  if (!reason) return { code: 500, msg: '暂缓必须选择原因' }
  if (!remark) return { code: 500, msg: '暂缓必须填写说明' }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'HOLD', data)
  if (err) return { code: 500, msg: err }
  l.close_reason = reason
  l.close_remark = remark
  applyStatus(l, 'HOLD', { reason: labelOf(CLOSE_REASON, reason), operator: operatorNow() })
  return { code: 200, msg: '已暂缓跟进', data: decorateLead(l) }
}

export function restartLead(id, d) {
  const data = clone(d || {})
  const reason = String(data.reason || '').trim()
  if (!reason) return { code: 500, msg: '请填写重启原因' }

  /* 跟进记录改为可选：重启是状态动作，客户可能只是「再联系上了」，
     当场未必有完整沟通。想记录就填，不填也得能重启。 */
  const f = data.follow && String(data.follow.followTime || '').trim() ? data.follow : null
  if (f) {
    if (!String(f.followMode || '').trim()) return { code: 500, msg: '请填写跟进方式' }
    if (!String(f.followResult || '').trim()) return { code: 500, msg: '请填写跟进结果' }
    if (!String(f.content || '').trim()) return { code: 500, msg: '请填写跟进内容' }
  }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'RESTART', data)
  if (err) return { code: 500, msg: err }

  // 有跟进就一起落库，没有就只流转状态
  if (f) followLogs.unshift({
    log_id: nextId(),
    subjectType: 1,
    subjectId: l.leadId,
    followTime: f.followTime,
    followMode: f.followMode,
    followResult: f.followResult,
    intentLevel: f.intentLevel || null,
    contactName: f.contactName || l.contactName,
    contactMobile: f.contactMobile || l.contactMobile,
    durationMinutes: Number(f.durationMinutes) || 0,
    content: String(f.content),
    customer_demand: String(f.customer_demand || ''),
    opportunity_judge: f.opportunity_judge || null,
    attachment: String(f.attachment || ''),
    nextFollowTime: String(f.nextFollowTime || ''),
    nextPlan: String(f.nextPlan || ''),
    remindFlag: f.remindFlag ? 1 : 0,
    operator_id: operatorNow().userId,
    operatorName: operatorNow().name,
    createTime: now(),
    deleted: 0,
  })
  if (f) {
    l.lastFollowTime = f.followTime
    if (!l.first_follow_time) l.first_follow_time = f.followTime
    if (f.nextFollowTime) l.nextFollowTime = f.nextFollowTime
    /* 与 saveFollow 同一条通路：商机判断只能由跟进结果推导 */
    applyFollowFlag(l, f.followResult)
  }

  l.close_reason = ''
  l.close_remark = ''
  applyStatus(l, 'RESTART', { reason: String(data.reason || '重启跟进'), operator: operatorNow() })
  return { code: 200, msg: '已重启跟进', data: decorateLead(l) }
}

export function closeLead(id, d) {
  const data = clone(d || {})
  const reason = String(data.close_reason || '').trim()
  const remark = String(data.close_remark || '').trim()
  if (!reason) return { code: 500, msg: '关闭必须选择原因' }
  if (!remark) return { code: 500, msg: '关闭必须填写说明' }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'CLOSE', data)
  if (err) return { code: 500, msg: err }
  l.close_reason = reason
  l.close_remark = remark
  applyStatus(l, 'CLOSE', { reason: labelOf(CLOSE_REASON, reason), operator: operatorNow() })
  pushMsg(marketAdmins(), MSG_TYPE.RESULT, {
    leadId: l.leadId,
    title: `${l.customerName} 已关闭`,
    content: `原因：${labelOf(CLOSE_REASON, reason)}｜${remark}`,
  })
  return { code: 200, msg: '已关闭', data: decorateLead(l) }
}

export function reopenLead(id, d) {
  const data = clone(d || {})
  const me = operatorNow()
  if (['MARKET_ADMIN', 'SUPER_ADMIN', 'BOSS'].indexOf(me.role) < 0) {
    return { code: 500, msg: '仅市场部负责人及以上可重开' }
  }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'REOPEN', data)
  if (err) return { code: 500, msg: err }
  const reason = String(data.reason || '').trim()
  if (!reason) return { code: 500, msg: '重开必须填写原因' }
  l.close_reason = ''
  l.close_remark = ''
  applyStatus(l, 'REOPEN', { reason, operator: me })
  return { code: 200, msg: '已重开，进入待分配', data: decorateLead(l) }
}

/* ============================================================
 * 转化：线索 → 商机 / 客户
 * ============================================================ */
/* ============================================================
 * 申请重新分配（需求 5.4：销售可退回、也可主动申请换人）
 * ============================================================ */
export function requestReassign(leadId, d) {
  const data = clone(d || {})
  const reason = String(data.reason || '').trim()
  if (!reason) return { code: 500, msg: '申请重新分配必须填写原因' }
  const l = findLeadAlive(leadId)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'REQUEST_REASSIGN', data, '只有本人名下的线索可申请重新分配')
  if (err) return { code: 500, msg: err }
  if (Number(l.owner_user_id) !== Number(operatorNow().userId)) {
    return { code: 500, msg: '只能对自己名下的线索申请重新分配' }
  }

  const from = l.owner_user_id
  l.accept_status = 2
  l.owner_user_id = null
  l.ownerName = ''
  l.assign_time = ''
  l.first_follow_deadline = ''
  applyStatus(l, 'REQUEST_REASSIGN', { reason, operator: operatorNow() })
  assignLogs.unshift({
    log_id: nextId(), lead_id: l.leadId, action: 'REQUEST_REASSIGN',
    from_user_id: from, to_user_id: null, reason,
    operator_id: operatorNow().userId, operatorName: operatorNow().name, op_time: now(),
  })
  pushMsg(marketAdmins(), MSG_TYPE.RETURNED, {
    leadId: l.leadId,
    title: `${l.customerName} 申请重新分配`,
    content: `${operatorNow().name} 申请换人：${reason}`,
  })
  return { code: 200, msg: '已提交申请，线索回到待分配池', data: decorateLead(l) }
}

/* ============================================================
 * 派给销售助理（文档六-末段：先由助理电话核实，再指派销售）
 * ============================================================ */
export function dispatchAssistant(leadId, d) {
  const data = clone(d || {})
  const assistantId = Number(data.assistant_id || data.assistantId)
  const a = staffOf(assistantId)
  if (!a) return { code: 500, msg: '请选择销售助理' }
  if (a.role !== 'ASSISTANT') return { code: 500, msg: `${a.name} 不是销售助理` }
  const l = findLeadAlive(leadId)
  if (!l) return { code: 500, msg: '线索不存在' }
  const err = guardMsg(l, 'DISPATCH_ASSISTANT', data, '只有「待分配」的线索可派给助理')
  if (err) return { code: 500, msg: err }

  const cfg = getConfig()
  const t = now()
  l.owner_user_id = a.userId
  l.ownerName = a.name
  l.accept_status = 0
  l.assign_time = t
  l.first_follow_deadline = addHours(t, cfg.first_follow_hours)

  applyStatus(l, 'DISPATCH_ASSISTANT', { reason: data.remark || `派给销售助理 ${a.name} 电话核实`, operator: operatorNow() })
  assignLogs.unshift({
    log_id: nextId(), lead_id: l.leadId, action: 'DISPATCH_ASSISTANT',
    from_user_id: null, to_user_id: a.userId,
    reason: String(data.remark || '助理电话核实'),
    operator_id: operatorNow().userId, operatorName: operatorNow().name, op_time: t,
  })
  pushMsg([a.userId], MSG_TYPE.ASSIGN, {
    leadId: l.leadId,
    title: `${l.customerName} 派给你电话核实`,
    content: `由 ${operatorNow().name} 派单，请电话沟通后指派给销售`,
  })
  return { code: 200, msg: `已派给销售助理 ${a.name}`, data: decorateLead(l) }
}

/* ============================================================
 * 关联已有商机（需求 4.2：可转正式商机，也可关联现有商机记录）
 * ============================================================ */
export function linkOpportunity(leadId, d) {
  const data = clone(d || {})
  const me = operatorNow()
  const oppId = Number(data.opp_id || data.oppId)
  const l = findLeadAlive(leadId)
  if (!l) return { code: 500, msg: '线索不存在' }
  if (l.opportunity_id) {
    const exist = findOpp(l.opportunity_id)
    return { code: 500, msg: '该线索已关联商机 ' + ((exist && exist.opp_no) || l.opportunity_id) }
  }
  if (Number(l.opportunity_flag) !== 1) {
    return { code: 500, msg: '请先标记「有效商机」再关联商机' }
  }
  const opp = findOpp(oppId)
  if (!opp || opp.deleted) return { code: 500, msg: '商机不存在' }
  /* 范围门：**能改的商机必须是他看得见的那几个**。
     不加这道门就会出现「getOpportunity 403、linkOpportunity 200」——
     读被范围挡住、却能把别人商机的 lead_id 改掉，正是「看不到却能改」。
     （实测反例：卢聪读 9204 是 403，却能把 LD9105 挂上去返回 200。） */
  if (!opportunityInScope(opp, me)) return oppWriteDeny(me)
  if (opp.lead_id && Number(opp.lead_id) !== Number(l.leadId)) {
    return { code: 500, msg: '该商机已关联线索 LD' + opp.lead_id }
  }
  if (opp.status !== 'OPEN') return { code: 500, msg: '只能关联仍在进行中的商机' }
  const err = guardMsg(l, 'LINK_OPP', data, '只有「跟进中」的线索可关联商机')
  if (err) return { code: 500, msg: err }

  opp.lead_id = l.leadId
  l.opportunity_id = oppId
  applyStatus(l, 'LINK_OPP', { reason: '关联商机 ' + opp.opp_no, operator: me })
  pushMsg(marketAdmins(), MSG_TYPE.RESULT, {
    leadId: l.leadId,
    title: `${l.customerName} 已关联商机`,
    content: `关联到 ${opp.opp_no}`,
  })
  return { code: 200, msg: '已关联商机 ' + opp.opp_no, data: decorateOpp(opp) }
}

export function convertToOpportunity(id, d) {
  const data = clone(d || {})
  const amtErr = checkAmount(data.amount === undefined ? 0 : data.amount, '商机金额')
  if (amtErr) return { code: 500, msg: amtErr }
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }
  if (l.opportunity_id) {
    const exist = findOpp(l.opportunity_id)
    return { code: 500, msg: '该线索已转商机 ' + ((exist && exist.opp_no) || l.opportunity_id) }
  }
  if (Number(l.opportunity_flag) !== 1 || !followLogs.some((f) => !f.deleted && Number(f.subjectId) === Number(l.leadId) && VALID_OPPORTUNITY_RESULTS.includes(f.followResult))) {
    return { code: 500, msg: '请先将跟进结果选为「有意向」「已报价」或「已签约意向」，再转商机' }
  }
  /* 信用代码硬校验（C 方案）：转商机之后一定会走到建客户，届时 MES 靠信用代码查重。
     此刻没有代码，等转到客户才报错就晚了 —— 销售已经推进了整条流程。
     文案要把「为什么」讲清楚，否则用户只会觉得系统在卡他。 */
  if (!String(l.credit_code || '').trim()) return creditGuard(l, '转商机')
  const err = guardMsg(l, 'CONVERT_OPP', data, '只有「跟进中」的线索可转商机')
  if (err) return { code: 500, msg: err }
  const oppName = String(data.opp_name || '').trim()
  if (!oppName) return { code: 500, msg: '请填写商机名称' }
  const stage = String(data.stage || 'NEED')
  if (!labelOf(OPP_STAGE, stage)) return { code: 500, msg: '商机阶段不在字典内：' + stage }
  if (stage === 'LOSE') return { code: 500, msg: '新建商机不能直接是「丢单」，请创建后走丢单流程' }

  /* 单号流水：同前缀**最大值 + 1**，不是「条数 + 1」。
     条数+1 在「中间少一条」时必撞号（硬删/部分重置/导入都会留下空洞），
     而 opp_no 是业务主键 —— 撞号后列表、跳转、合同回写全部指错商机。
     报价单那边用的是同一规则（流水不回收）。这里扫全量（含已删），不受数据范围影响。 */
  const month = now().slice(0, 7).replace('-', '')
  const prefix = 'OPP' + month
  const seqNo = opportunities.reduce((n, o) => {
    const s = String(o.opp_no || '')
    if (s.indexOf(prefix) !== 0) return n
    const seq = Number(s.slice(prefix.length))
    return Number.isFinite(seq) ? Math.max(n, seq) : n
  }, 0) + 1
  const oppId = nextId() + 900000
  const opp = {
    oppId,
    opp_no: 'OPP' + month + String(seqNo).padStart(4, '0'),
    lead_id: l.leadId,
    client_id: l.client_id || null,
    opp_name: oppName,
    stage,
    status: 'OPEN',
    amount: Number(data.amount) || 0,
    expect_sign_date: String(data.expect_sign_date || ''),
    owner_user_id: Number(data.owner_user_id) || l.owner_user_id,
    ownerName: (staffOf(Number(data.owner_user_id) || l.owner_user_id) || {}).name || l.ownerName,
    lose_reason: '',
    close_remark: '',
    source_type: 'LEAD',
    pipeline_version: 1, is_draft: true, rowVersion: 1,
    customer_name: l.customerName || '', expected_amount: Number(data.amount) || 0,
    expected_month: String(data.expect_sign_date || '').slice(0, 7),
    create_by: operatorNow().userId,
    createTime: now(),
    lastFollowTime: '',
    nextFollowTime: '',
    deleted: 0,
  }
  opportunities.unshift(opp)
  l.opportunity_id = oppId
  applyStatus(l, 'CONVERT_OPP', { reason: '创建商机 ' + opp.opp_no, operator: operatorNow() })
  return { code: 200, msg: '已创建商机草稿 ' + opp.opp_no, data: decorateOpp(opp) }
}

/* ============================================================
 * 客户档案：MES 主数据 + CRM 归属关系
 * ============================================================ */

/**
 * 归属变更日志的动作码。集中定义（data.js 的种子里用的是同一批字符串，
 * 因为 data 不能反过来 import api，两边必须手对一次，改的时候一起搜）。
 */
const OWNER_LOG = {
  CREATE: 'CREATE', // 建档
  TRANSFER: 'TRANSFER_FOLLOW', // 跟进人变更
  SIGN: 'SIGN_OWNER', // 签单归属一次性写入
  UPDATE: 'UPDATE', // 客户资料修改
  INVALIDATE: 'INVALIDATE', // 作废
  RESTORE: 'RESTORE', // 从作废恢复为有效
}

/** 能力缺失文案：403 + 说清是哪个能力，不返回一句笼统的「无权限」 */
function denyCap(me, cap, label) {
  return {
    code: 403,
    msg: `当前角色（${ROLE_LABEL[me && me.role] || (me && me.role) || '未登录'}）没有「${label}」权限`,
    cap,
  }
}

/**
 * 客户档案的数据范围。
 *
 * 和线索的 scopeFilter 不同：线索按「录入人/负责人」分，客户按「谁在跟、谁签的」分。
 * 因为客户是长期资产，销售要看到的是自己维护的客户，而不是市场部谁录进来的。
 *   · 管理员 / 负责人 / 管理层：全部
 *   · 销售、助理、工程师、商务：自己跟进的 + 自己签单的（两条都算，缺一条就会
 *     「成单后客户从列表里消失」——签单归属写的是自己但跟进人换成了别人）
 *   · 市场部人员：自己录入的 + 自己跟进的
 * 没有归属记录的客户（历史脏数据）只有管理员能看到，不猜它是谁的。
 */
function customerInScope(rec, me) {
  if (!me) return false
  const uid = Number(me.userId)
  switch (me.role) {
    case 'SUPER_ADMIN':
    case 'MARKET_ADMIN':
    case 'SALES_DIRECTOR':
    case 'BOSS':
      return true
    case 'SALES':
    case 'ENGINEER':
    case 'ASSISTANT':
    case 'BIZ_MANAGER':
      if (!rec) return false
      return Number(rec.followOwnerId) === uid || Number(rec.signOwnerId) === uid
    case 'MARKET_STAFF':
      if (!rec) return false
      return Number(rec.createdBy) === uid || Number(rec.followOwnerId) === uid
    default:
      return false
  }
}

/** MES 客户 + CRM 归属 → 页面直接可用的一个扁平对象（列表与详情同一形状，不搞两套） */
function decorateCustomer(mes, owner) {
  if (!mes) return null
  const rec = owner || {}
  const srcLead = leadByCode(mes.sourceLeadCode)
  return {
    ...clone(mes),
    customerTypeName: (CUSTOMER_ENTITY_TYPE.find((x) => x.value === mes.customerType) || {}).label || '',
    customerLevelName: (CUSTOMER_LEVEL.find((x) => x.value === mes.customerLevel) || {}).label || '',
    sourceName: sourceLabel('l1', mes.source),
    /* 来源线索：编码之外再给 leadId —— 页面要跳 /lead/:id，不必再用编码反查一次
       （反查依赖列表关键词规则，规则一变入口就悄悄失效）。没来源给 null，页面据此隐藏入口。 */
    sourceLeadId: srcLead ? srcLead.leadId : null,
    validName: Number(mes.valid) === 1 ? '有效' : '已作废',
    /* 归属四件套：MES 里没有，页面要显示就得在这里拼出来 */
    followOwnerId: rec.followOwnerId === undefined ? null : rec.followOwnerId,
    followOwnerName: rec.followOwnerName || '',
    signOwnerId: rec.signOwnerId === undefined ? null : rec.signOwnerId,
    signOwnerName: rec.signOwnerName || '',
    createdBy: rec.createdBy === undefined ? null : rec.createdBy,
    createdByName: rec.createdByName || '',
    updateLogs: rec.updateLogs || [],
  }
}

/**
 * 客户列表。
 * @param {object} q  keyword / valid(默认 1) / customerLevel / customerType / source / followOwnerId / pageNum / pageSize
 *
 * 分页为何在本地做：数据范围是 CRM 侧的归属表决定的，MES 不知道「这个客户归谁跟」。
 * 所以必须把 MES 的结果取全 → 按归属裁范围 → 再分页，否则第 2 页会被裁空。
 * 真后端应由 CRM 维护「我的客户编码集合」下推给 MES 查询，这里先这么模拟。
 */
export function listCustomers(q) {
  const query = q || {}
  const me = operatorNow()
  if (!canCap(me.role, 'customer.view')) return denyCap(me, 'customer.view', '查看客户档案')

  /* 有效/作废的取舍：
     · 默认只看有效客户（作废的不占日常视线）
     · valid:0 → 只看已作废
     · includeInvalid:true → 两种都给（列表页「显示已作废」勾选框，
       前端照旧可以在本地再过滤一遍，但 total 必须是全量，否则分页数对不上） */
  const includeInvalid = query.includeInvalid === true || query.includeInvalid === 'true'
  const valid = includeInvalid
    ? 'ALL'
    : query.valid === undefined || query.valid === null || query.valid === ''
      ? 1
      : Number(query.valid)
  const res = listMesCustomers({
    keyword: pick(query, 'keyword'),
    valid,
    pageNum: 1,
    pageSize: 100000,
  })
  if (res.code !== 200) return res

  let rows = res.rows
  const level = pick(query, 'customerLevel', 'customer_level')
  if (level) rows = rows.filter((c) => c.customerLevel === level)
  const type = pick(query, 'customerType', 'customer_type')
  if (type) rows = rows.filter((c) => c.customerType === type)
  const source = pick(query, 'source')
  if (source) rows = rows.filter((c) => c.source === source)

  rows = rows.map((c) => decorateCustomer(c, customerOwnerMap[c.customerCode]))
  /* 先按归属裁范围，再按查询条件筛，最后分页 —— 顺序错了会出现「列表条数比 total 少」 */
  rows = rows.filter((c) => customerInScope(customerOwnerMap[c.customerCode], me))

  const followOwnerId = pick(query, 'followOwnerId', 'follow_owner_id')
  if (followOwnerId) rows = rows.filter((c) => Number(c.followOwnerId) === Number(followOwnerId))

  const page = paginate(rows, query)
  return { code: 200, msg: '操作成功', rows: page.rows, total: page.total }
}

/** 客户详情：含归属、来源线索编码、归属变更日志（倒序，最近一次在前） */
export function getCustomer(customerCode) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.view')) return denyCap(me, 'customer.view', '查看客户档案')

  const res = getMesCustomer(customerCode)
  if (res.code !== 200) return res
  const rec = customerOwnerMap[res.data.customerCode]
  if (!customerInScope(rec, me)) {
    return { code: 403, msg: '该客户不在你的数据范围内，如需查看请联系管理员' }
  }
  const data = decorateCustomer(res.data, rec)
  data.updateLogs = (data.updateLogs || []).slice().reverse()
  return { code: 200, msg: '操作成功', data }
}

/** 来源线索：LD + leadId ⇄ 线索对象 */
function leadByCode(leadCode) {
  const m = /^LD(\d+)$/i.exec(String(leadCode || '').trim())
  if (!m) return null
  return leads.find((l) => !l.deleted && Number(l.leadId) === Number(m[1])) || null
}

/**
 * 客户建档。
 *
 * 事务边界（mock 里就是「先校验、再写、别写一半」）：
 *   1. 先校验来源线索 —— 线索不存在就报错，此时**还没建客户**，不会留下孤儿档案
 *   2. 再调 MES 建档（编码、信用代码查重由 MES 定）
 *   3. 最后写归属 + 回写线索的 customer_code
 * 顺序不能换：MES 建完再发现线索不存在，就得删客户，而客户不许硬删。
 */
export function createCustomer(payload) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.create')) return denyCap(me, 'customer.create', '客户建档')

  const data = clone(payload || {})
  const lead = data.sourceLeadCode ? leadByCode(data.sourceLeadCode) : null
  if (data.sourceLeadCode && !lead) {
    return { code: 500, msg: '来源线索不存在或已删除：' + data.sourceLeadCode }
  }
  if (lead && lead.customer_code) {
    return { code: 500, msg: `该线索已关联客户 ${lead.customer_code}，不能重复建档` }
  }

  const res = createMesCustomer(data)
  if (res.code !== 200) return res

  const code = res.data.customerCode
  customerOwnerMap[code] = {
    followOwnerId: me.userId,
    followOwnerName: me.name,
    signOwnerId: null,
    signOwnerName: '',
    createdBy: me.userId,
    createdByName: me.name,
    updateLogs: [
      {
        action: OWNER_LOG.CREATE,
        from: '',
        to: me.name,
        reason: lead ? `来源线索 ${'LD' + lead.leadId} 建档` : '手工建档',
        operatorName: me.name,
        opTime: now(),
      },
    ],
  }
  if (lead) lead.customer_code = code
  return {
    code: 200,
    msg: '客户已建档 ' + code,
    data: decorateCustomer(res.data, customerOwnerMap[code]),
  }
}

/**
 * 修改客户资料。
 *
 * ★ 客户名称不可改：名称以首次创建为准。原因是 MES 侧的名称是合同、发票、
 *   对账的口径，改名会让历史单据对不上；名称录错走「作废重建」，不走编辑。
 * 归属不在这里改 —— 转交要用 transferCustomer（要留痕、要权限）。
 */
export function updateCustomer(payload) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.edit')) return denyCap(me, 'customer.edit', '编辑客户资料')

  const data = clone(payload || {})
  const cur = getMesCustomer(data.customerCode)
  if (cur.code !== 200) return cur

  if (data.customerName !== undefined && String(data.customerName).trim() !== String(cur.data.customerName).trim()) {
    return { code: 500, msg: '客户名称以首次创建为准，不可修改' }
  }
  /* 名称强行回填成原值，避免 MES 侧被空白覆盖（前端只要漏传就会变成空名） */
  data.customerName = cur.data.customerName

  const res = updateMesCustomer(data)
  if (res.code !== 200) return res

  const rec = customerOwnerMap[res.data.customerCode]
  if (rec) {
    const changed = Object.keys(data).filter(
      (k) => k !== 'customerCode' && k !== 'customerName' && String(data[k]) !== String(cur.data[k])
    )
    rec.updateLogs = rec.updateLogs || []
    rec.updateLogs.push({
      action: OWNER_LOG.UPDATE,
      from: '',
      to: '',
      reason: changed.length ? '修改字段：' + changed.join('、') : '保存（无字段变化）',
      operatorName: me.name,
      opTime: now(),
    })
  }
  return { code: 200, msg: '已保存', data: decorateCustomer(res.data, rec) }
}

/* 作废客户：软删，归属记录保留（历史可查，报表还能对出当时是谁的客户）。
 *
 * 原因必填且 ≥2 字：作废是不可逆动作（档案退出在役名单、不再承接新单），
 * 没原因的作废事后没法解释 —— 等于把审计线索扔了。一个字的「空」「无」不算理由，
 * 所以按 trim 后的长度卡，不是卡「传没传」。
 */
export function invalidateCustomer(customerCode, reason) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.invalidate')) return denyCap(me, 'customer.invalidate', '作废客户')

  const why = String(reason || '').trim()
  if (why.length < 2) return { code: 500, msg: '作废需填写原因（至少 2 个字）', missing: ['reason'] }

  const res = invalidateMesCustomer({ customerCode, reason: why })
  if (res.code !== 200) return res

  const code = String(customerCode || '').trim().toUpperCase()
  const rec = customerOwnerMap[code]
  if (rec) {
    rec.updateLogs = rec.updateLogs || []
    rec.updateLogs.push({
      action: OWNER_LOG.INVALIDATE,
      from: '有效',
      to: '已作废',
      reason: why,
      operatorName: me.name,
      opTime: now(),
    })
  }
  return { code: 200, msg: '客户已作废 ' + code, data: {} }
}

/* 恢复有效：作废的可逆出口。
 *
 * 为什么要单独一个方法而不是调 updateCustomer({valid:1})：
 *   ① 权限不同 —— 作废与恢复应当是同一批人（customer.invalidate），
 *      而 updateCustomer 走的是 customer.edit，销售负责人也能改，等于多开一道门；
 *   ② 恢复不是「改客户资料」，是状态迁移，日志动作必须是 RESTORE 而不是 UPDATE，
 *      否则事后查归属变更记录，看不出这个客户曾经作废过又恢复。
 */
export function restoreCustomer(customerCode) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.invalidate')) return denyCap(me, 'customer.invalidate', '恢复客户')

  const code = String(customerCode || '').trim().toUpperCase()
  const cur = getMesCustomer(code)
  if (cur.code !== 200) return cur
  if (Number(cur.data.valid) !== 0) return { code: 500, msg: '该客户当前为有效状态，无需恢复' }

  const res = updateMesCustomer({ customerCode: code, valid: 1 })
  if (res.code !== 200) return res

  const rec = customerOwnerMap[code]
  if (rec) {
    rec.updateLogs = rec.updateLogs || []
    rec.updateLogs.push({
      action: OWNER_LOG.RESTORE,
      from: '已作废',
      to: '有效',
      reason: '恢复有效',
      operatorName: me.name,
      opTime: now(),
    })
  }
  return { code: 200, msg: '已恢复为有效客户 ' + code, data: decorateCustomer(res.data, rec) }
}

/**
 * 转交（改跟进人）。
 *
 * ★ 只动 followOwner，**绝不动 signOwner**：签单归属是业绩依据，一次性写入。
 *   转交时如果有人顺手把 signOwner 也改了，年底业绩就会算到接手人名下，
 *   而且日志里看不出来是哪一步动的。
 */
export function transferCustomer(customerCode, toUserId, reason) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.transfer')) return denyCap(me, 'customer.transfer', '客户转交')

  const cur = getMesCustomer(customerCode)
  if (cur.code !== 200) return cur
  const code = cur.data.customerCode
  if (Number(cur.data.valid) !== 1) return { code: 500, msg: '客户已作废，不能转交' }

  const to = staffOf(toUserId)
  if (!to) return { code: 500, msg: '接收人不存在：' + (toUserId === undefined ? '（未选择）' : toUserId) }

  const rec = customerOwnerMap[code]
  if (!rec) return { code: 500, msg: '该客户没有 CRM 归属记录，无法转交（请先在客户档案里补建归属）' }
  if (Number(rec.followOwnerId) === Number(to.userId)) {
    return { code: 500, msg: `该客户当前跟进人已是 ${to.name}，无需转交` }
  }

  const fromName = rec.followOwnerName || (staffOf(rec.followOwnerId) || {}).name || '（未指定）'
  rec.followOwnerId = to.userId
  rec.followOwnerName = to.name
  rec.updateLogs = rec.updateLogs || []
  rec.updateLogs.push({
    action: OWNER_LOG.TRANSFER,
    from: fromName,
    to: to.name,
    reason: String(reason || '').trim(),
    operatorName: me.name,
    opTime: now(),
  })
  return {
    code: 200,
    msg: `已将客户 ${code} 转交给 ${to.name}`,
    data: decorateCustomer(cur.data, rec),
  }
}

/**
 * 按联系人电话查客户 —— 线索登记页用（填完电话立刻知道是不是老客户）。
 *
 * ★ 这里**不做数据范围裁剪**：查重是全局的。如果按范围裁，市场部人员查不到
 *   销售跟进的客户，就会给同一个客户再建一条档案 —— 查重反而制造了重复。
 * 返回值只带归属人姓名（够用来提示「老客户，跟进人是卢聪」），不带手机号以外的隐私。
 */
export function findCustomerByPhone(phone) {
  const me = operatorNow()
  if (!canCap(me.role, 'customer.view')) return denyCap(me, 'customer.view', '查看客户档案')

  const res = findMesCustomerByPhone(phone)
  if (res.code !== 200) return res
  const rows = res.rows.map((c) => decorateCustomer(c, customerOwnerMap[c.customerCode]))
  return { code: 200, msg: rows.length ? `命中 ${rows.length} 条已有客户` : '未命中已有客户', rows, total: rows.length }
}

/* ============================================================
 * 转客户：MES 建档 + 关联既有客户
 * ============================================================ */

/**
 * 关联既有客户时的归属处理。
 * 签单归属一旦写过就不再改（业绩归属变来变去等于没有归属）；
 * 客户还没有 CRM 归属记录时补一条，并在日志里说明是哪条线索关联进来的。
 */
function ensureOwnerOnLink(code, lead, signOwner, me) {
  const rec = customerOwnerMap[code]
  if (!rec) {
    customerOwnerMap[code] = {
      followOwnerId: signOwner.userId,
      followOwnerName: signOwner.name,
      signOwnerId: signOwner.userId,
      signOwnerName: signOwner.name,
      createdBy: me.userId,
      createdByName: me.name,
      updateLogs: [
        {
          action: OWNER_LOG.SIGN,
          from: '',
          to: signOwner.name,
          reason: `线索 LD${lead.leadId} 关联既有客户，补建归属`,
          operatorName: me.name,
          opTime: now(),
        },
      ],
    }
    return
  }
  if (!rec.signOwnerId) {
    const fromName = rec.signOwnerName || ''
    rec.signOwnerId = signOwner.userId
    rec.signOwnerName = signOwner.name
    rec.updateLogs = rec.updateLogs || []
    rec.updateLogs.push({
      action: OWNER_LOG.SIGN,
      from: fromName,
      to: signOwner.name,
      reason: `线索 LD${lead.leadId} 成单，补写签单归属`,
      operatorName: me.name,
      opTime: now(),
    })
  }
}

/**
 * 转正式客户 —— 客户主数据写 MES，CRM 只存归属与线索关联。
 *
 * 与 1.0 的区别：以前在本地 clients 数组里自己造 C000xxx 编码，等于 CRM 既当主库又当台账。
 * 现在统一调 createMesCustomer：编码、名称、信用代码查重全部由 MES 判定。
 *
 * 三个分支必须分开，不能合并：
 *  1. MES 建档成功 → 线索回填新编码，签单归属 = 线索当前负责人
 *  2. MES 说信用代码已被占用 → 客户本来就存在，**不新建**，直接关联既有编码，
 *     线索照常流转。来源线索独立保留（渠道报表按触达次数统计，不能被合并掉）
 *  3. 其他错误 → 原样透出，不兜底、不降级成本地建客户
 */
export function convertToClient(id, d) {
  const data = clone(d || {})
  const me = operatorNow()
  /* 能力门（纵深防御，不是补漏）：转客户是「商机赢单之后」的动作，与 opportunity.win 同一条业务链。
     现状：本函数只**校验**商机已 WIN、并不改商机状态，且已有 guardMsg 的 ACTION_ROLES.CONVERT_CLIENT
     挡角色 —— 所以今天加不加它，可用角色集完全一样（超管/负责人/销售）。
     留着是因为：一旦将来它扩展成「转客户即置赢单」，这道门不用再想一遍；
     权限检查写在两个入口（正门 winOpportunity / 侧门 转客户）比只写一个更难漏。
     顺序仍是 能力 → 范围（guardMsg 里的 SELF_SCOPED）→ 业务规则。 */
  if (!canCap(me.role, 'opportunity.win')) return denyCap(me, 'opportunity.win', '转客户')
  const l = findLeadAlive(id)
  if (!l) return { code: 500, msg: '线索不存在' }

  const err = guardMsg(l, 'CONVERT_CLIENT', data, '只有「已完成」的线索可转客户')
  if (err) return { code: 500, msg: err }

  /* 信用代码是 MES 查重的唯一依据。本地先拦一道，文案比 MES 的「代码不能为空」更贴业务 */
  if (!String(l.credit_code || '').trim()) return creditGuard(l, '转客户')

  /* 「已完成」现在同时包含赢单与丢单，但只有赢单的才该转正式客户。
     状态本身不再区分赢输，所以必须回查商机结果 —— 否则丢单客户也会被写进客户档案。 */
  if (l.opportunity_id) {
    const opp = findOpp(l.opportunity_id)
    if (opp && opp.status !== 'WIN') {
      const st = opp.status === 'LOSE' ? '丢单' : '仍在进行中'
      return { code: 500, msg: `该线索关联的商机${st}，不能转正式客户` }
    }
  }
  if (l.customer_code) return { code: 500, msg: '该线索已转客户 ' + l.customer_code }

  /* 商务承接人：MES 客户档案里没有这个字段（主数据不含我方组织关系），
     所以只做存在性校验、不落库；传了就校验，没传不阻断（前端老版本仍会传）。 */
  const bizOwnerId = Number(data.bizOwnerId || data.biz_owner_id) || 0
  if (bizOwnerId && !staffOf(bizOwnerId)) return { code: 500, msg: '商务承接人不存在' }

  /* 签单归属 = 线索当前负责人（成单业绩算谁的）。线索没负责人时退到操作人，
     不能留空 —— 空签单归属在业绩报表里就是一行「未归属」，对不出来。 */
  const signOwner = staffOf(l.owner_user_id) || me

  const created = createMesCustomer({
    customerName: l.customerName,
    creditCode: l.credit_code,
    contactName: l.contactName,
    contactPhone: l.contactMobile,
    contactEmail: l.contactEmail,
    address: [regionName(l.province_code), regionName(l.city_code), l.area].filter(Boolean).join(' '),
    /* 客户等级给 L（待定级）：转客户这一刻还没人评估过，硬给 A/B/C 是编数据 */
    customerLevel: 'L',
    source: l.source_l1,
    sourceLeadCode: 'LD' + l.leadId,
    remark: '由线索 LD' + l.leadId + ' 转客户',
  })

  /* ---------- 分支 1：建档成功 ---------- */
  if (created.code === 200) {
    const code = created.data.customerCode
    l.customer_code = code
    customerOwnerMap[code] = {
      followOwnerId: signOwner.userId,
      followOwnerName: signOwner.name,
      signOwnerId: signOwner.userId,
      signOwnerName: signOwner.name,
      createdBy: me.userId,
      createdByName: me.name,
      updateLogs: [
        {
          action: OWNER_LOG.CREATE,
          from: '',
          to: signOwner.name,
          reason: `线索 LD${l.leadId} 转客户（MES 建档），签单归属 ${signOwner.name}`,
          operatorName: me.name,
          opTime: now(),
        },
      ],
    }
    applyStatus(l, 'CONVERT_CLIENT', {
      reason: `转客户 ${code}（MES 建档），签单归属 ${signOwner.name}`,
      operator: me,
    })
    return {
      code: 200,
      msg: `已转正式客户 ${code}`,
      data: { customer: decorateCustomer(created.data, customerOwnerMap[code]), customerCode: code },
      linked: false,
    }
  }

  /* ---------- 分支 2：信用代码已被占用 = 客户早已存在 ---------- */
  const exist = findMesCustomerByCredit(l.credit_code)
  if (exist) {
    const code = exist.customerCode
    l.customer_code = code
    ensureOwnerOnLink(code, l, signOwner, me)
    applyStatus(l, 'CONVERT_CLIENT', {
      reason: `客户已在 MES 建档（${code}），本条线索关联，来源独立保留`,
      operator: me,
    })
    return {
      code: 200,
      msg: `已关联既有客户 ${code}，来源线索独立保留`,
      data: { customer: decorateCustomer(exist, customerOwnerMap[code]), customerCode: code },
      linked: true,
    }
  }

  /* ---------- 分支 3：真错误，原样透出 ---------- */
  return created
}

/* ============================================================
 * 跟进
 * ============================================================ */

/**
 * 由跟进结果推导线索的商机判断。**唯一入口** —— 不允许别处再写 `lead.opportunity_flag = ...`
 * （登记时的初判除外，那是登记表单上的独立字段）。
 *
 * 规则见 constants.FOLLOW_RESULT_FLAG：
 *  · 有意向/已报价/已签约意向 → 1；无意向 → 4；有效沟通/稍后联系 → 2
 *  · 无人接听/其他 → 不改变当前判断（无信息量，不能把已确认的结论冲掉）
 *  · 单向锁定：当前已是 1 时永不回退 —— 「曾经是有效商机」是报表口径依赖的痕迹
 *
 * 返回线索本身，便于链式调用；不认识的跟进结果一律按「不改变」处理并原样返回。
 */
function applyFollowFlag(lead, followResult) {
  if (!lead) return lead
  const key = String(followResult || '').trim()
  if (!Object.prototype.hasOwnProperty.call(FOLLOW_RESULT_FLAG, key)) return lead
  const next = FOLLOW_RESULT_FLAG[key]
  if (next === null || next === undefined) return lead
  /* 单向锁定：已是有效商机，后续任何结果都不再改动 */
  if (Number(lead.opportunity_flag) === 1) return lead
  lead.opportunity_flag = next
  return lead
}

export function saveFollow(d) {
  const data = clone(d || {})
  const l = findLeadAlive(data.subjectId)
  if (!l) return { code: 500, msg: '线索不存在' }
  const me = operatorNow()
  if (scopeFilter([l], me).length === 0) {
    return { code: 403, msg: '该线索不在你的数据范围内，无法写跟进' }
  }
  if (l.status === 'COMPLETED' || l.status === 'INVALID_CLOSED') {
    return { code: 500, msg: `「${statusLabel(l.status)}」线索不可再写跟进` }
  }
  /* 状态守卫：写跟进只允许发生在「跟进中」。
     历史上这里只判了终态，接口层可以给「待分配 / 待补全」的线索写跟进，
     而 FOLLOW 的过渡是 FOLLOWING→FOLLOWING，等于绕过状态机把线索推进了跟进中。
     UI 一直靠 action 开关挡着，但接口不能只靠前端。 */
  const followErr = guardMsg(l, 'FOLLOW', data)
  if (followErr) return { code: 500, msg: followErr }
  if (!String(data.followTime || '').trim()) return { code: 500, msg: '请选择跟进时间' }
  if (!String(data.followMode || '').trim()) return { code: 500, msg: '请选择跟进方式' }
  if (!String(data.followResult || '').trim()) return { code: 500, msg: '请选择跟进结果' }
  if (!String(data.content || '').trim()) return { code: 500, msg: '请填写跟进内容' }

  /* 时间边界：跟进不能发生在未来，也不能早于线索获取时间；下次跟进不能早于本次 */
  const ft = String(data.followTime)
  if (ft > now()) return { code: 500, msg: '跟进时间不能晚于当前时间' }
  if (l.acquisition_time && ft < String(l.acquisition_time)) {
    return { code: 500, msg: `跟进时间早于线索获取时间（${l.acquisition_time}）` }
  }
  const nf = String(data.nextFollowTime || '')
  if (nf && nf < ft) return { code: 500, msg: '下次跟进时间不能早于本次跟进时间' }

  const row = {
    log_id: nextId(),
    subjectType: 1,
    subjectId: l.leadId,
    followTime: String(data.followTime),
    followMode: String(data.followMode),
    followResult: String(data.followResult),
    intentLevel: data.intentLevel || null,
    contactName: String(data.contactName || l.contactName),
    contactMobile: String(data.contactMobile || l.contactMobile),
    durationMinutes: Number(data.durationMinutes) || 0,
    content: String(data.content),
    customer_demand: String(data.customer_demand || ''),
    opportunity_judge: data.opportunity_judge || null,
    attachment: String(data.attachment || ''),
    nextFollowTime: String(data.nextFollowTime || ''),
    nextPlan: String(data.nextPlan || ''),
    remindFlag: data.remindFlag ? 1 : 0,
    operator_id: operatorNow().userId,
    operatorName: operatorNow().name,
    createTime: now(),
    deleted: 0,
  }
  followLogs.unshift(row)

  l.lastFollowTime = row.followTime
  if (!l.first_follow_time) l.first_follow_time = row.followTime
  if (row.nextFollowTime) l.nextFollowTime = row.nextFollowTime
  /* 三种有效跟进结果都形成有效商机；旧的 opportunity_judge 仅用于历史兼容。 */
  applyFollowFlag(l, row.followResult)

  // 待接收状态下首次写跟进 = 自动接收（沿用 1.0「首次跟进 1→2」的先例）
  if (l.status === 'PENDING_ACCEPT') {
    l.accept_status = 1
    l.accept_time = now()
    applyStatus(l, 'ACCEPT', { reason: '首次跟进自动接收', operator: operatorNow() })
  }
  applyStatus(l, 'FOLLOW', { reason: row.followResult, operator: operatorNow() })

  return { code: 200, msg: '跟进已记录', data: clone(row) }
}

export function listFollows(q) {
  const query = q || {}
  let rows = followLogs.filter((f) => !f.deleted)
  const leadId = pick(query, 'leadId', 'subjectId')
  if (leadId) rows = rows.filter((f) => Number(f.subjectId) === Number(leadId))
  const mode = pick(query, 'followMode')
  if (mode) rows = rows.filter((f) => f.followMode === mode)
  const result = pick(query, 'followResult')
  if (result) rows = rows.filter((f) => f.followResult === result)
  const opId = pick(query, 'operator_id')
  if (opId) rows = rows.filter((f) => Number(f.operator_id) === Number(opId))
  rows = rows.slice().sort((a, b) => (String(a.followTime) < String(b.followTime) ? 1 : -1))
  const page = paginate(rows, query)
  return {
    ...page,
    rows: page.rows.map((f) => ({
      ...clone(f),
      subjectName: (findLead(f.subjectId) || {}).customerName || '—',
    })),
  }
}

/* ============================================================
 * 商机
 * ============================================================ */

/**
 * 商机数据范围：与线索（scopeFilter）/ 客户（customerInScope）同一套口径，
 * 不再出现「线索按人裁、客户按人裁、唯独商机全开」这种漏做。
 *
 *   销售 / 助理 / 工程师：本人 owner_user_id 名下
 *   销售负责人          ：本部门人员名下（含未分配，待认领的商机归口给负责人）
 *   商务 / 超管 / 管理层：全部（商务要看合同口径，商机是它的上游）
 *   市场部              ：不可见（商机不是市场部的对象，他们在线索里看「是否转商机」就够）
 *
 * ★ 只用于**查询出口与写操作的准入**，绝不用于过滤数据数组本身：
 *   decorateLead / linkOpportunity / convertToOpportunity / convertToClient / 单号流水
 *   都依赖全量（见各函数注释）。过滤了数组，市场部打开已转商机的线索会看到空，
 *   转客户会断，单号还会撞。
 */
export function opportunityInScope(o, me) {
  if (!o) return false
  if (!me) return false
  const uid = Number(me.userId)
  switch (me.role) {
    case 'SUPER_ADMIN':
    case 'BOSS':
    case 'BIZ_MANAGER':
      return true
    case 'SALES':
    case 'ASSISTANT':
    case 'ENGINEER':
      return Number(o.owner_user_id) === uid || (['SALES','ASSISTANT'].includes(me.role)&&Number(o.create_by)===uid)
    case 'SALES_DIRECTOR': {
      // 未分配商机（owner 为空）与线索同口径：待认领的归口给销售负责人
      if (o.owner_user_id === null || o.owner_user_id === undefined || o.owner_user_id === '') return true
      const owner = staffOf(o.owner_user_id)
      return !!owner && String(owner.dept || '') === String(me.dept || '')
    }
    default:
      return false
  }
}

export function listOpportunities(q) {
  const query = q || {}
  const me = operatorNow()
  let rows = opportunities.filter((o) => !o.deleted)
  // 范围裁剪在**查询出口**做，数组本身保持全量
  rows = rows.filter((o) => opportunityInScope(o, me))
  rows=filterPipelineRows(rows.map(o=>({...o,customerName:o.customer_name||findLead(o.lead_id)?.customerName||''})),query)
  rows = rows.slice().sort((a, b) => (String(a.createTime) < String(b.createTime) ? 1 : -1))
  const page = paginate(rows, query)
  const out = { ...page, rows: page.rows.map(decorateOpp) }
  /* 空态原因：列表为 0 时告诉页面「是系统真没有」还是「你的范围里没有」。
     页面据此显示「暂无商机」还是「暂无可查看的商机」—— 不能靠角色去猜：
     同一角色换个筛选条件也会空，那种情况两种原因都不是（是筛选太窄）。
     只在「范围内一条都没有」时才给 emptyReason；筛选筛空了不给，页面按「换个筛选条件」处理。 */
  if (page.total === 0) {
    const alive = opportunities.filter((o) => !o.deleted)
    const scoped = alive.filter((o) => opportunityInScope(o, me))
    if (scoped.length === 0) out.emptyReason = alive.length === 0 ? 'NO_DATA' : 'OUT_OF_SCOPE'
  }
  return out
}

export function getOpportunity(id) {
  const me = operatorNow()
  const o = findOpp(id)
  if (!o) return { code: 500, msg: '商机不存在' }
  /* 越界说「不在你的数据范围内」而不是「不存在」：后者会让人以为数据被删了，
     然后去找管理员报障 —— 和客户那边 customerInScope 的文案保持同一口径。 */
  if (!opportunityInScope(o, me)) return { code: 403, msg: '该商机不在你的数据范围内，如需查看请联系管理员' }
  return {
    code: 200,
    msg: '操作成功',
    data: {
      opp: decorateOpp(o),
      lead: o.lead_id ? decorateLead(findLead(o.lead_id)) : null,
      follows: followLogs
        .filter((f) => o.lead_id && Number(f.subjectId) === Number(o.lead_id) && !f.deleted)
        .slice()
        .sort((a, b) => (String(a.followTime) < String(b.followTime) ? 1 : -1)),
    },
  }
}

/* 三个写操作都要过两道门：**能力**（谁能做这件事）+ **范围**（这条归不归他）。
   顺序是能力先于范围：没这个能力的角色，不该先看到「不在你的数据范围内」——
   那会让他以为换个商机就能操作。 */
const oppWriteDeny = (me) => ({ code: 403, msg: '该商机不在你的数据范围内，如需操作请联系管理员', cap: 'opportunity.owner' })

export function saveOpportunityStage(id, d) {
  const data = clone(d || {})
  const me = operatorNow()
  if (!canCap(me.role, 'opportunity.stage')) return denyCap(me, 'opportunity.stage', '推进商机阶段')
  const o = findOpp(id)
  if (!o) return { code: 500, msg: '商机不存在' }
  if (!opportunityInScope(o, me)) return oppWriteDeny(me)
  if (o.status !== 'OPEN') return { code: 500, msg: `商机已${o.status === 'WIN' ? '赢单' : '丢单'}，不可再推进` }
  const stage = String(data.stage || '')
  if (!labelOf(OPP_STAGE, stage)) return { code: 500, msg: '商机阶段不在字典内：' + stage }
  if (stage === 'LOSE') return { code: 500, msg: '丢单请走「丢单」操作并填写原因' }
  if (data.from_stage && String(data.from_stage) !== String(o.stage)) {
    return { code: 500, msg: `阶段已变更（当前「${labelOf(OPP_STAGE, o.stage)}」），请刷新后重试` }
  }
  /* 阶段只能往前：否则可以从「投标」退回「确认需求」把漏斗刷回去 */
  const idxOf = (v) => OPP_STAGE.findIndex((x) => x.value === v)
  if (idxOf(stage) <= idxOf(o.stage)) {
    return { code: 500, msg: `阶段只能往前推进（当前「${labelOf(OPP_STAGE, o.stage)}」，不能回到「${labelOf(OPP_STAGE, stage)}」）` }
  }
  if (data.amount !== undefined) {
    const amtErr = checkAmount(data.amount, '商机金额')
    if (amtErr) return { code: 500, msg: amtErr }
  }
  const before = o.stage
  if(o.pipeline_version)return {code:500,msg:'请在商机详情更新项目阶段'}
  o.stage = stage
  if (data.amount !== undefined) o.amount = Number(data.amount) || 0
  if (data.expect_sign_date !== undefined) o.expect_sign_date = String(data.expect_sign_date || '')
  return { code: 200, msg: `阶段已推进：${labelOf(OPP_STAGE, before) || '—'} → ${labelOf(OPP_STAGE, stage)}`, data: decorateOpp(o) }
}

export function winOpportunity(id, d, transaction) {
  const data = clone(d || {})
  const me = operatorNow()
  if (!canCap(me.role, 'opportunity.win')) return denyCap(me, 'opportunity.win', '商机赢单')
  const o = findOpp(id)
  if (!o) return { code: 500, msg: '商机不存在' }
  if (!opportunityInScope(o, me)) return oppWriteDeny(me)
  if(o.pipeline_version&&transaction!==OPPORTUNITY_SIGNING)return {code:500,msg:'请在商机详情登记签约'}
  if (o.status === 'WIN') return { code: 500, msg: '该商机已赢单' }
  if (o.status === 'LOSE') return { code: 500, msg: '该商机已丢单，不可再赢单' }
  if (data.amount !== undefined) {
    const amtErr = checkAmount(data.amount, '成交金额')
    if (amtErr) return { code: 500, msg: amtErr }
    if (Number(data.amount) <= 0) return { code: 500, msg: '成交金额必须大于 0' }
  }
  if (data.contract_amount !== undefined) {
    const cErr = checkAmount(data.contract_amount, '合同金额')
    if (cErr) return { code: 500, msg: cErr }
  }
  o.status = 'WIN'
  o.stage = 'WIN_BID'
  if (data.amount !== undefined) o.amount = Number(data.amount) || 0
  if (data.expect_sign_date) o.expect_sign_date = String(data.expect_sign_date)
  /* 合同金额与订单号：赢单即生成订单号（业务上由合同系统回传，原型里自动编号） */
  o.contract_amount = Number(data.contract_amount !== undefined ? data.contract_amount : o.amount) || 0
  o.sign_date = String(data.sign_date || o.sign_date || now().slice(0, 10))
  o.order_no = String(data.order_no || o.order_no || 'SO' + o.opp_no.replace(/^OPP/, ''))

  /* 回写线索：状态置「已完成」，订单号一并落到线索上。
     档案页的「订单号」读的是 lead.order_no，只写商机不写线索会导致
     赢了单的线索在档案里显示「—」，与商机页对不上。 */
  const l = findLead(o.lead_id)
  if (l) {
    l.order_no = o.order_no
    if (l.status === 'CONVERTED') {
      applyStatus(l, 'WIN', { reason: '商机赢单 ' + o.opp_no, operator: operatorNow() })
    }
  }
  /* 提示语不再写「需选商务承接人」：客户主数据搬到 MES 后，客户档案里没有我方承接人字段，
     承接人已降为可选参数（见 convertToClient 注释），提示语跟着改，避免引导用户去找不存在的必填项。 */
  return { code: 200, msg: '已赢单，线索状态已回写「已完成」；请继续办理转客户', data: decorateOpp(o) }
}

export function loseOpportunity(id, d, transaction) {
  const data = clone(d || {})
  const me = operatorNow()
  if (!canCap(me.role, 'opportunity.lose')) return denyCap(me, 'opportunity.lose', '商机丢单')
  const o = findOpp(id)
  if (!o) return { code: 500, msg: '商机不存在' }
  if (!opportunityInScope(o, me)) return oppWriteDeny(me)
  if(o.pipeline_version&&transaction!==OPPORTUNITY_SIGNING)return {code:500,msg:'请在商机详情登记丢单'}
  if (o.status !== 'OPEN') return { code: 500, msg: '该商机已结束' }
  const reason = String(data.lose_reason || '').trim()
  if (!reason) return { code: 500, msg: '丢单必须选择原因' }
  o.status = 'LOSE'
  o.rowVersion=Number(o.rowVersion||1)+1
  o.stage = 'LOSE'
  o.lose_reason = reason
  o.close_remark = String(data.close_remark || '')

  const l = findLead(o.lead_id)
  if (l && l.status === 'CONVERTED') {
    l.close_reason = 'DEAL_LOST'
    l.close_remark = String(data.close_remark || labelOf(CLOSE_REASON, reason))
    applyStatus(l, 'LOSE', { reason: '商机丢单：' + labelOf(CLOSE_REASON, reason), operator: operatorNow() })
  }
  return { code: 200, msg: '已丢单，线索已回写「已完成」（丢单属于流程正常结束，不算无效关闭）', data: decorateOpp(o) }
}

/* ============================================================
 * 市场活动
 * ============================================================ */
export function listActivities(q) {
  const query = q || {}
  let rows = activities.filter((a) => !a.deleted)
  const status = pick(query, 'status')
  if (status) rows = rows.filter((a) => a.status === status)
  const kw = pick(query, 'keyword')
  if (kw) rows = rows.filter((a) => String(a.activity_name).includes(String(kw)))
  rows = rows.slice().sort((a, b) => (String(a.start_date) < String(b.start_date) ? 1 : -1))
  const page = paginate(rows, query)
  return {
    ...page,
    rows: page.rows.map((a) => ({
      ...clone(a),
      // 与 decorateLead 同口径（字典优先）；缓存由 saveDict/delDict 失效
      sourceL2Name: sourceLabel('l2', a.source_l2),
      statusName: { PLANNED: '计划中', ONGOING: '进行中', FINISHED: '已结束' }[a.status] || a.status,
      leadCount: leads.filter((l) => !l.deleted && Number(l.activity_id) === Number(a.activity_id)).length,
    })),
  }
}

export function saveActivity(d) {
  const data = clone(d || {})
  const name = String(data.activity_name || '').trim()
  if (!name) return { code: 500, msg: '请填写活动名称' }
  if (!String(data.source_l2 || '').trim()) return { code: 500, msg: '请选择二级来源' }
  const l2 = dictOf('SOURCE_L2').find((x) => x.dict_value === data.source_l2)
  if (!l2) return { code: 500, msg: '二级来源不在字典内：' + data.source_l2 }
  if (l2.parent !== 'OFFLINE_EVENT' && l2.parent !== 'PARTNER') {
    return { code: 500, msg: '活动只能挂在「线下市场活动」或「合作伙伴」类二级来源下' }
  }
  if (!String(data.start_date || '').trim()) return { code: 500, msg: '请选择开始日期' }
  if (!String(data.end_date || '').trim()) return { code: 500, msg: '请选择结束日期' }
  if (String(data.end_date) < String(data.start_date)) return { code: 500, msg: '结束日期不能早于开始日期' }

  if (data.activity_id) {
    const a = activities.find((x) => Number(x.activity_id) === Number(data.activity_id))
    if (!a) return { code: 500, msg: '活动不存在' }
    Object.assign(a, {
      activity_name: name,
      source_l2: data.source_l2,
      start_date: data.start_date,
      end_date: data.end_date,
      status: data.status || a.status,
      location: String(data.location || ''),
      cost: Number(data.cost) || 0,
    })
    return { code: 200, msg: '已保存', data: clone(a) }
  }

  const row = {
    activity_id: nextId() + 900000,
    activity_name: name,
    source_l2: data.source_l2,
    start_date: data.start_date,
    end_date: data.end_date,
    status: data.status || 'PLANNED',
    location: String(data.location || ''),
    cost: Number(data.cost) || 0,
    deleted: 0,
    create_by: operatorNow().userId,
    createTime: now(),
  }
  activities.unshift(row)
  return { code: 200, msg: '已新增活动', data: clone(row) }
}

export function delActivity(ids) {
  const list = Array.isArray(ids) ? ids : [ids]
  let n = 0
  list.forEach((id) => {
    const a = activities.find((x) => Number(x.activity_id) === Number(id))
    if (!a || a.deleted) return
    const used = leads.filter((l) => !l.deleted && Number(l.activity_id) === Number(id)).length
    // 软删：硬删会让线索上的 activity_id 悬空，报表活动维度会少数据但不报错
    a.deleted = 1
    n += 1
    if (used) a._used = used
  })
  return n ? { code: 200, msg: `已删除 ${n} 个活动（历史线索仍保留关联，报表活动贡献会少这一项）` } : { code: 500, msg: '没有可删除的活动' }
}

/* ============================================================
 * 操作日志：四类留痕合并成一条时间线
 * ============================================================ */
export function listOpLogs(q) {
  const query = q || {}
  const leadCode = (id) => 'LD' + id
  const leadName = (id) => (findLead(id) || {}).customerName || ''

  const rows = []

  // ① 状态流转
  statusLogs.forEach((x) => {
    rows.push({
      log_id: 'S' + x.log_id,
      type: 'status',
      typeLabel: '状态流转',
      lead_id: x.lead_id,
      leadCode: leadCode(x.lead_id),
      customerName: leadName(x.lead_id),
      action: ACTION_LABEL[x.action] || x.action,
      detail: `${x.from_status ? statusLabel(x.from_status) + ' → ' : ''}${statusLabel(x.to_status)}${x.reason ? '｜' + x.reason : ''}`,
      operatorName: x.operatorName,
      operator_id: x.operator_id,
      op_time: x.op_time,
    })
  })

  // ② 分配链
  assignLogs.forEach((x) => {
    const from = staffOf(x.from_user_id)
    const to = staffOf(x.to_user_id)
    rows.push({
      log_id: 'A' + x.log_id,
      type: 'assign',
      typeLabel: '分配流转',
      lead_id: x.lead_id,
      leadCode: leadCode(x.lead_id),
      customerName: leadName(x.lead_id),
      action: ACTION_LABEL[x.action] || x.action,
      detail: `${from ? from.name : '池'} → ${to ? to.name : '池'}${x.reason ? '｜' + x.reason : ''}`,
      operatorName: x.operatorName,
      operator_id: x.operator_id,
      op_time: x.op_time,
    })
  })

  // ③ 字段变更
  fieldLogs.forEach((x) => {
    rows.push({
      log_id: 'F' + x.log_id,
      type: 'field',
      typeLabel: '字段修改',
      lead_id: x.lead_id,
      leadCode: leadCode(x.lead_id),
      customerName: leadName(x.lead_id),
      action: x.field_label || x.field,
      detail: `${x.old_value || '空'} → ${x.new_value || '空'}`,
      operatorName: x.operatorName,
      operator_id: x.operator_id,
      op_time: x.op_time,
    })
  })

  // ④ 导入批次
  importRecords.forEach((x) => {
    rows.push({
      log_id: 'I' + x.recordId,
      type: 'import',
      typeLabel: '批量导入',
      lead_id: null,
      leadCode: x.batchNo,
      customerName: x.fileName,
      action: '导入',
      detail: `共 ${x.total} 行，成功 ${x.success}，失败 ${x.failed}`,
      operatorName: x.operatorName,
      operator_id: null,
      op_time: x.createTime,
    })
  })

  let out = rows
  const type = pick(query, 'type')
  if (type) out = out.filter((x) => x.type === type)
  const opId = pick(query, 'operator_id', 'operatorId')
  if (opId) out = out.filter((x) => Number(x.operator_id) === Number(opId))
  const tStart = pick(query, 'startDate', 'time_start')
  if (tStart) out = out.filter((x) => String(x.op_time || '') >= String(tStart))
  const tEnd = pick(query, 'endDate', 'time_end')
  if (tEnd) out = out.filter((x) => String(x.op_time || '') <= String(tEnd) + ' 23:59:59')
  const kw = pick(query, 'keyword')
  if (kw) {
    const k = String(kw).toLowerCase()
    out = out.filter((x) =>
      [x.leadCode, x.customerName, x.action, x.detail, x.operatorName].some((v) => String(v || '').toLowerCase().includes(k))
    )
  }

  out = out.slice().sort((a, b) => String(b.op_time || '').localeCompare(String(a.op_time || '')))
  return paginate(out, query)
}

/* ============================================================
 * 查重：命中只提示不拦截（R05）
 * ============================================================ */
export function matchSubject(keyword) {
  const k = String(keyword || '').trim().toLowerCase()
  if (!k) return { code: 200, msg: '操作成功', data: { hit: false, leads: [], clients: [], opportunities: [] } }
  const hitLeads = leads
    .filter((l) => !l.deleted)
    .filter((l) =>
      [l.customerName, l.contactName, l.contactMobile, l.contactEmail, l.wechatId, l.credit_code]
        .some((v) => String(v || '').toLowerCase().includes(k))
    )
    .slice(0, 5)
    .map((l) => {
      const owner = staffOf(l.owner_user_id)
      return {
        leadId: l.leadId,
        leadCode: 'LD' + l.leadId,
        customerName: l.customerName,
        ownerName: owner ? owner.name : '未分配',
        statusName: statusLabel(l.status),
        lastFollowTime: l.lastFollowTime || '无跟进',
      }
    })
  const hitClients = clients.filter((c) => String(c.clientName || '').toLowerCase().includes(k)).slice(0, 5)
  // 商机记录也是查重维度：同一个客户可能已有在谈商机，只是线索还没建
  const hitOpps = opportunities
    .filter((o) => !o.deleted)
    .filter((o) => String(o.opp_name || '').toLowerCase().includes(k) || String(o.opp_no || '').toLowerCase().includes(k))
    .slice(0, 5)
    .map((o) => ({ oppId: o.oppId, opp_no: o.opp_no, opp_name: o.opp_name, ownerName: o.ownerName, status: o.status }))
  return {
    code: 200,
    msg: '操作成功',
    data: { hit: hitLog(hitLeads, hitClients) || hitOpps.length > 0, leads: hitLeads, clients: hitClients, opportunities: hitOpps },
  }
}

const hitLog = (a, b) => a.length + b.length > 0

/* ============================================================
 * 自动流转（惰性结算）：打开列表时调一次，天然幂等
 * ============================================================ */
export function autoSettle() {
  const cfg = getConfig()
  const details = []
  const me = { userId: 0, name: '系统' }

  // ① 待接收超时 → 自动退回待分配
  leads
    .filter((l) => !l.deleted && l.status === 'PENDING_ACCEPT' && l.assign_time)
    .forEach((l) => {
      const h = hoursBetween(l.assign_time, now())
      if (h !== null && h > cfg.accept_hours) {
        const from = l.owner_user_id
        l.accept_status = 2
        l.owner_user_id = null
        l.ownerName = ''
        l.assign_time = ''
        l.first_follow_deadline = ''
        applyStatus(l, 'AUTO_RETURN', { reason: `超过 ${cfg.accept_hours}h 未接收，自动退回`, operator: me })
        assignLogs.unshift({
          log_id: nextId(),
          lead_id: l.leadId,
          action: 'AUTO_RETURN',
          from_user_id: from,
          to_user_id: null,
          reason: '超时未接收',
          operator_id: 0,
          operatorName: '系统',
          op_time: now(),
        })
        details.push({ leadCode: 'LD' + l.leadId, type: 'AUTO_RETURN' })
      }
    })

  // ② 跟进中长期无更新 → 自动暂缓
  const deadlineDays = Number(cfg.hold_days) || 30
  leads
    .filter((l) => !l.deleted && l.status === 'FOLLOWING' && l.lastFollowTime)
    .forEach((l) => {
      const h = hoursBetween(l.lastFollowTime, now())
      if (h !== null && h > deadlineDays * 24) {
        l.close_reason = 'AUTO_HOLD'
        l.close_remark = `超过 ${deadlineDays} 天无更新，系统自动暂缓`
        applyStatus(l, 'HOLD', { reason: '自动暂缓', operator: me })
        details.push({ leadCode: 'LD' + l.leadId, type: 'AUTO_HOLD' })
      }
    })

  return {
    code: 200,
    msg: details.length ? `已自动处理 ${details.length} 条` : '无需处理',
    data: { settled: details.length, details },
  }
}

/* ============================================================
 * 1.0 存量迁移
 * ============================================================ */
export function migrateFromV1(opts) {
  const data = opts || {}
  const convertedTarget = data.convertedTarget || 'CONVERTED'
  // 1.0 五态 → 2.0 九态。1.0 的「已转化」= 生成客户档案，不等于成交 → 默认迁 CONVERTED
  const MAP = { 1: 'PENDING_ASSIGN', 2: 'FOLLOWING', 3: 'FOLLOWING', 4: convertedTarget, 5: 'INVALID_CLOSED' }
  const V1 = [
    { leadId: 99001, customerName: '（1.0 存量）华兴云计算', contactName: '张伟', contactMobile: '13700000001', leadStatus: 1, leadSource: '接待大厅', ownerName: '', createTime: '2026-09-28 10:00:00' },
    { leadId: 99002, customerName: '（1.0 存量）云帆网络', contactName: '李娜', contactMobile: '13700000002', leadStatus: 2, leadSource: '展会', ownerName: '卢聪', createTime: '2026-09-29 11:00:00' },
    { leadId: 99003, customerName: '（1.0 存量）瑞达信息', contactName: '王强', contactMobile: '13700000003', leadStatus: 3, leadSource: '转介绍', ownerName: '陈志远', createTime: '2026-09-30 14:00:00' },
    { leadId: 99004, customerName: '（1.0 存量）恒信科技', contactName: '刘敏', contactMobile: '13700000004', leadStatus: 4, leadSource: '官网留资', ownerName: '卢聪', createTime: '2026-10-08 09:00:00' },
    { leadId: 99005, customerName: '（1.0 存量）正邦数码', contactName: '陈刚', contactMobile: '13700000005', leadStatus: 5, leadSource: '手工新增', ownerName: '', createTime: '2026-10-10 15:00:00' },
  ]
  let created = 0
  let skipped = 0
  V1.forEach((v) => {
    if (leads.some((l) => Number(l.leadId) === Number(v.leadId))) {
      skipped += 1
      return
    }
    const owner = STAFF.find((s) => s.name === v.ownerName)
    const status = MAP[v.leadStatus] || 'PENDING_ASSIGN'
    const row = {
      ...clone(leads[0]),
      leadId: v.leadId,
      customerName: v.customerName,
      contactName: v.contactName,
      contactMobile: v.contactMobile,
      status,
      source_l1: 'UNKNOWN',
      source_l2: '',
      leadSource: v.leadSource,
      owner_user_id: owner ? owner.userId : null,
      ownerName: v.ownerName,
      accept_status: owner ? 1 : 0,
      acquisition_time: v.createTime,
      createTime: v.createTime,
      create_by: 1001,
      create_by_name: '贝佳俊',
      customer_type: '',
      // 1.0 无这两列：留空不猜（猜错会污染后续按客户类型的统计）
      reception_no: '',
      demand_desc: '（1.0 迁移，原始需求描述未留存）',
      industry: '',
      province_code: '',
      city_code: '',
      deleted: 0,
      remark: '由 1.0 线索迁移',
    }
    if (status === 'INVALID_CLOSED') row.close_reason = 'LOST'
    if (status === 'FOLLOWING' && owner) row.first_follow_deadline = v.createTime
    leads.push(row)
    applyStatus(row, 'CREATE', { reason: '1.0 迁移', operator: { userId: 0, name: '系统' }, toStatus: status })
    created += 1
  })
  /* 迁移会改动线索与字典的对应关系，派生缓存必须重算（本期唯一缓存就是来源标签） */
  invalidateSourceLabel()
  return {
    code: 200,
    msg: `迁移完成：新增 ${created} 条，跳过 ${skipped} 条（已存在）`,
    data: { created, skipped, convertedTarget },
  }
}

/** 给 first_follow_deadline 这类「时间 + N 小时」用的工具 */
function addHours(base, hours) {
  const d = new Date(String(base).replace(/-/g, '/'))
  d.setHours(d.getHours() + Number(hours || 0))
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`
}
