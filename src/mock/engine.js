/* 状态机执行引擎 —— 所有状态变更必须经过这里，禁止在业务方法里直接给 lead.status 赋值。
 *
 * 违反后果很具体：status_log 会缺条 → 漏斗报表的阶段②⑤ 靠「曾经到过」统计，
 * 缺条就漏数，而且数字对不上时查不出原因（因为数据看着是通的）。
 * 自检方式：`grep -rn "\.status =" src/mock/` 应该只命中本文件的 applyStatus。
 */
import { TRANSITIONS, SAME_STATUS_ACTIONS, DEFAULT_CONFIG, statusLabel, ACTION_LABEL, ROLE_LABEL, ACTION_ROLES, STAFF, demoStaff, ARCHIVED_DEMO_USER_IDS } from './constants.js'
import { statusLogs } from './data.js'

/* ---------- 通用工具 ---------- */
const pad = (n) => String(n).padStart(2, '0')

export const stamp = (d = new Date()) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`

export const now = () => stamp(new Date())

export const clone = (o) => (o === undefined ? o : JSON.parse(JSON.stringify(o)))

let seq = 100000
export const nextId = () => ++seq
/** 让种子数据之后的新 id 不与固定 id 冲突 */
export const seedSeq = (n) => {
  if (n > seq) seq = n
}

export const paginate = (rows, q) => {
  const query = q || {}
  const pageNum = Number(query.pageNum) || 1
  const pageSize = Number(query.pageSize) || 10
  const total = rows.length
  const start = (pageNum - 1) * pageSize
  return { code: 200, msg: '操作成功', rows: rows.slice(start, start + pageSize), total }
}

/** 取查询条件：空串 / null / undefined 都算「不传」 */
export const pick = (q, ...keys) => {
  const query = q || {}
  for (const k of keys) {
    const v = query[k]
    if (v !== undefined && v !== null && v !== '') return v
  }
  return undefined
}

/** 时间比较：'YYYY-MM-DD HH:mm:ss' 字符串可直接比大小 */
export const isPast = (t) => !!t && String(t) < now()

export const hoursBetween = (a, b) => {
  if (!a || !b) return null
  const ta = new Date(String(a).replace(/-/g, '/')).getTime()
  const tb = new Date(String(b).replace(/-/g, '/')).getTime()
  if (Number.isNaN(ta) || Number.isNaN(tb)) return null
  return (tb - ta) / 3600000
}

/* ---------- 当前操作人 ---------- */
/* 记住上次切换的身份，刷新后不掉。
   **单独一个 key，不放进版本化存档**：换身份不是业务数据，
   不该因为 store 升版（种子结构变化）把"当前是谁"一起重置。

   读取时校验人员是否还在：存档里若是已离职/已删的 id，
   每次刷新都会带回一个不存在的操作人，比丢掉记忆更糟。 */
const ROLE_KEY = 'crm-mock:role'

const readSavedRole = () => {
  try {
    const id = Number(localStorage.getItem(ROLE_KEY))
    if (!id) return null
    const saved=STAFF.find(s=>Number(s.userId)===id)
    if(!saved)return null
    return ARCHIVED_DEMO_USER_IDS.has(id)?demoStaff().find(s=>s.role===saved.role)?.userId||null:id
  } catch (e) {
    // 隐私模式/禁用存储：拿不到就当没记住，不影响本次会话
    return null
  }
}

const saveRoleId = (id) => {
  try {
    localStorage.setItem(ROLE_KEY, String(id))
  } catch (e) {
    // 同上：记忆失败只影响下次打开，不该让切换身份失败
  }
}

let currentUserId = readSavedRole() || 1001

export const getCurrentUserId = () => currentUserId
/** persist=false 用于「临时以某身份看一次」，不覆盖记忆 */
export const setCurrentUserId = (id, { persist = true } = {}) => {
  const next = Number(id)
  if (!STAFF.some((s) => Number(s.userId) === next)) return false
  currentUserId = next
  if (persist) saveRoleId(next)
  return true
}
export const operatorNow = () => STAFF.find((s) => Number(s.userId) === Number(currentUserId)) || STAFF[0]
export const staffOf = (id) => STAFF.find((s) => Number(s.userId) === Number(id)) || null

/* ---------- 配置（时限/提醒开关） ---------- */
let runtimeConfig = { ...DEFAULT_CONFIG }

export const getConfig = () => ({ ...runtimeConfig })
export const setConfig = (patch) => {
  runtimeConfig = { ...runtimeConfig, ...(patch || {}) }
  return getConfig()
}

/* ---------- 状态机 ---------- */

export function targetOf(lead, action, cfg) {
  const t = TRANSITIONS[action]
  if (!t) return lead && lead.status
  const to = typeof t.to === 'function' ? t.to(lead || {}, cfg || runtimeConfig) : t.to
  return to == null ? (lead && lead.status) : to
}

/** 是否允许该动作：源状态 + guard。页面用它决定按钮 disabled（置灰，不隐藏） */
export function canDo(lead, action) {
  if (!lead) return false
  const t = TRANSITIONS[action]
  if (!t) return false
  if (t.from.indexOf(String(lead.status || '')) < 0) return false
  if (typeof t.guard === 'function' && !t.guard(lead)) return false
  return true
}

/**
 * 状态变更的**唯一入口**。
 * @param {object} lead    线索（就地修改）
 * @param {string} action  动作码
 * @param {object} opts    { reason, operator, cfg, toStatus }
 */
export function applyStatus(lead, action, opts = {}) {
  const cfg = opts.cfg || runtimeConfig
  const from = String(lead.status || '')
  const to = String(opts.toStatus || targetOf(lead, action, cfg) || from)
  const op = opts.operator || operatorNow()
  const same = from === to

  // 同状态动作（写跟进、转交）也要留痕，否则状态时间线上看不到「有人跟过」
  if (same && SAME_STATUS_ACTIONS.indexOf(action) < 0) return lead

  lead.status = to

  statusLogs.unshift({
    log_id: nextId(),
    lead_id: lead.leadId,
    from_status: from,
    to_status: to,
    action,
    reason: String(opts.reason || ''),
    operator_id: Number(op.userId) || 0,
    operatorName: op.name || '',
    op_time: now(),
  })
  return lead
}

/* 这几个是「处置类」动作：改的是自己负责的这条线索。
 * 管理岗可以不限，普通员工必须是这条线索的负责人。 */
const SELF_SCOPED = ['ACCEPT', 'RETURN', 'REQUEST_REASSIGN', 'FOLLOW', 'HOLD', 'RESTART', 'CLOSE', 'CONVERT_OPP', 'LINK_OPP', 'CONVERT_CLIENT']
const ADMIN_ROLES = ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR']

/** 该角色是否允许执行该动作；未在表里的动作不限制 */
export function canRole(action, role) {
  const allow = ACTION_ROLES[action]
  if (!allow) return true
  return allow.indexOf(String(role || '')) >= 0
}

/**
 * 统一前置校验：返回空串=通过，非空=错误文案。
 * 三件事：① 前端传来的 from_status 是否已过期（乐观锁）② 状态是否允许该动作 ③ 是否终态锁定
 */
export function guardMsg(lead, action, d, hint) {
  const data = d || {}
  /* 角色先于状态判断：没权限的人不该看到「状态不允许」这种误导性提示 */
  const me = operatorNow()
  if (!canRole(action, me.role)) {
    return `当前角色（${ROLE_LABEL[me.role] || me.role}）没有「${ACTION_LABEL[action] || action}」权限`
  }
  /* 普通员工只能处置自己名下的线索 —— 否则销售可以关闭任何一条待分配线索 */
  if (SELF_SCOPED.indexOf(action) >= 0 && ADMIN_ROLES.indexOf(me.role) < 0) {
    if (!lead.owner_user_id || Number(lead.owner_user_id) !== Number(me.userId)) {
      return `这条线索不在你名下（当前负责人：${staffOf(lead.owner_user_id) ? staffOf(lead.owner_user_id).name : '未分配'}）`
    }
  }
  const from = data.from_status
  if (from && String(from) !== String(lead.status || '')) {
    return `状态已变更（当前「${statusLabel(lead.status)}」），请刷新后重试`
  }
  if (!canDo(lead, action)) {
    const t = TRANSITIONS[action]
    if (!t) return `不支持的操作：${ACTION_LABEL[action] || action}`
    if (t.from.indexOf(String(lead.status || '')) < 0) {
      return `「${statusLabel(lead.status)}」状态不允许${ACTION_LABEL[action] || '该操作'}${hint ? '；' + hint : ''}`
    }
    return `${ACTION_LABEL[action] || '该操作'}的前置条件不满足${hint ? '；' + hint : ''}`
  }
  return ''
}

/** 线索上可执行的动作清单：给页面渲染按钮用，前端不再自己维护一份守卫表 */
export function actionsOf(lead) {
  const list = [
    'MERGE', 'ASSIGN', 'ACCEPT', 'RETURN', 'TRANSFER',
    'FOLLOW', 'HOLD', 'RESTART', 'CONVERT_OPP', 'CLOSE', 'REOPEN', 'CONVERT_CLIENT', 'SUBMIT_REVIEW',
    'REQUEST_REASSIGN', 'DISPATCH_ASSISTANT', 'LINK_OPP',
  ]
  const role = operatorNow().role
  const out = {}
  list.forEach((a) => {
    out[a] = canDo(lead, a) && canRole(a, role)
  })
  return out
}
