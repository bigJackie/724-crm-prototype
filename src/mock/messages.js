/* 站内消息 —— 5.7 八类提醒的落点。
 *
 * 三条设计约束：
 *  1. 消息按「接收人」存，不是全局广播。谁该处理谁收到，否则消息中心会变成刷屏墙。
 *  2. 逾期类消息由 scanAlerts() 惰性生成（打开消息中心时扫一次），不引入定时任务 ——
 *     原型没有后台进程，惰性扫描天然幂等，接真后端时换成分钟级任务即可。
 *  3. 去重键 = 类型 + 线索 + 日期。同一条线索的「首跟超期」一天只提醒一次，
 *     否则用户一刷新就多一条，两天不看就积 50 条同样的消息。
 */
import { now, operatorNow, staffOf, isPast, hoursBetween, getConfig } from './engine.js'
import { leads, messages } from './data.js'
import { statusLabel, STAFF } from './constants.js'

const alive = () => leads.filter((l) => !l.deleted)
const today = () => now().slice(0, 10)

/** 消息类型（对应 5.7 的提醒类别；审核环节已删除，REVIEW 一并作废） */
export const MSG_TYPE = {
  INCOMPLETE: { key: 'INCOMPLETE', label: '待补全', tone: 'warning' },
  ASSIGN: { key: 'ASSIGN', label: '待分配', tone: 'primary' },
  NOT_ACCEPTED: { key: 'NOT_ACCEPTED', label: '未及时接收', tone: 'danger' },
  FIRST_OVERDUE: { key: 'FIRST_OVERDUE', label: '首跟超期', tone: 'danger' },
  NEXT_DUE: { key: 'NEXT_DUE', label: '跟进到期', tone: 'warning' },
  STALE: { key: 'STALE', label: '长期无更新', tone: 'info' },
  RETURNED: { key: 'RETURNED', label: '退回/重新分配', tone: 'warning' },
  QUOTE_APPROVAL: { key:'QUOTE_APPROVAL', label:'报价审批', tone:'primary' },
  RESULT: { key: 'RESULT', label: '转商机/关闭结果', tone: 'success' },
}

/**
 * 推一条消息。
 * @param {number|number[]} userIds 接收人
 * @param {object} t MSG_TYPE 的一项
 * @param {object} opt { leadId, title, content, dedup }
 */
export function pushMsg(userIds, t, opt = {}) {
  // 当前可演示的发送渠道只有站内消息；关闭该渠道时不生成任何系统通知。
  if (getConfig().channels?.system === false) return
  const ids = Array.isArray(userIds) ? userIds : [userIds]
  const dedup = opt.dedup !== false
  const key = `${t.key}:${opt.dedupKey || opt.leadId || ''}:${today()}`
  const t0 = now()
  let messageId = messages.reduce((max, msg) => Math.max(max, Number(msg.msg_id) || 0), 0)

  ids.filter(Boolean).forEach((uid) => {
    if (dedup && messages.some((m) => Number(m.user_id) === Number(uid) && m.dedupKey === key)) return
    messages.unshift({
      msg_id: ++messageId,
      user_id: Number(uid),
      type: t.key,
      typeLabel: t.label,
      tone: t.tone,
      lead_id: opt.leadId || null,
      ...(opt.quoteRef && {quoteRef:opt.quoteRef}),
      leadCode: opt.leadId ? 'LD' + opt.leadId : '',
      title: opt.title || t.label,
      content: opt.content || '',
      read: 0,
      dedupKey: key,
      createTime: t0,
    })
  })
}

/** 市场部负责人（消息要发给能处理的人） */
export const marketAdmins = () => [...new Set(leads.map((l) => l.create_by))].filter((id) => {
  const s = staffOf(id)
  return s && s.role === 'MARKET_ADMIN'
})

/** 销售负责人：分配权收归后，待分配积压类提醒发给他而不是市场部 */
export const salesDirectors = () => STAFF.filter((s) => s.role === 'SALES_DIRECTOR' && s.active !== 0).map((s) => Number(s.userId))

/* ---------- 惰性扫描：逾期与到期类消息 ---------- *
 * 读 config.alerts 决定某类提醒是否开启；读 accept_hours / hold_days 决定阈值，
 * 不写死 —— 业务在设置页改完即生效，不用改代码。
 */
export function scanAlerts() {
  const t = now()
  const todayEnd = today() + ' 23:59:59'
  const cfg = getConfig()
  const alerts = cfg.alerts || {}
  const on = (k) => alerts[k] !== false
  const acceptHours = Number(cfg.accept_hours) || 24
  const holdDays = Number(cfg.hold_days) || 30
  const escalateHours = Number(cfg.escalate_hours) || 72
  const canEscalate = cfg.escalate_enabled !== false

  /* 升级提醒对象：二级管理员（市场负责人 + 销售负责人） */
  const escalateTo = () => STAFF.filter((s) => ['MARKET_ADMIN', 'SALES_DIRECTOR'].indexOf(s.role) >= 0).map((s) => s.userId)

  const before = messages.length

  alive().forEach((l) => {
    // ③ 销售未及时接收
    if (on('NOT_ACCEPTED') && l.status === 'PENDING_ACCEPT' && l.assign_time) {
      const h = hoursBetween(l.assign_time, t)
      if (h !== null && h > acceptHours) {
        pushMsg([l.owner_user_id, ...marketAdmins()], MSG_TYPE.NOT_ACCEPTED, {
          leadId: l.leadId,
          title: `${l.customerName} 超过 ${acceptHours} 小时未接收`,
          content: `分配给 ${l.ownerName || '—'} 后一直未接收，建议催办或改派`,
        })
        // 升级：超时更久时同步给二级管理员
        if (canEscalate && h > escalateHours) {
          pushMsg(escalateTo(), MSG_TYPE.NOT_ACCEPTED, {
            leadId: l.leadId,
            title: `【升级】${l.customerName} 分配后 ${Math.floor(h / 24)} 天未接收`,
            content: `已超过升级阈值 ${escalateHours} 小时，负责人 ${l.ownerName || '—'}`,
            dedup: false,
          })
        }
      }
    }

    // ④ 首次跟进超期
    if (on('FIRST_OVERDUE') && !l.first_follow_time && l.first_follow_deadline && isPast(l.first_follow_deadline)) {
      pushMsg([l.owner_user_id, ...marketAdmins()], MSG_TYPE.FIRST_OVERDUE, {
        leadId: l.leadId,
        title: `${l.customerName} 首次跟进已超期`,
        content: `首跟时限 ${l.first_follow_deadline}`,
      })
    }

    // ⑤ 下一次跟进到期
    if (on('NEXT_DUE') && l.status === 'FOLLOWING' && l.nextFollowTime && String(l.nextFollowTime) <= todayEnd) {
      pushMsg([l.owner_user_id], MSG_TYPE.NEXT_DUE, {
        leadId: l.leadId,
        title: `${l.customerName} 今天该跟进了`,
        content: `计划跟进时间 ${l.nextFollowTime}`,
      })
    }

    // ⑥ 长期无更新
    if (on('STALE') && ['FOLLOWING', 'ON_HOLD'].indexOf(l.status) >= 0) {
      const last = l.lastFollowTime || l.createTime
      const h = last ? hoursBetween(last, t) : null
      if (h !== null && h > holdDays * 24) {
        pushMsg([l.owner_user_id], MSG_TYPE.STALE, {
          leadId: l.leadId,
          title: `${l.customerName} 已 ${holdDays} 天无更新`,
          content: `最近一次记录在 ${last}`,
        })
        if (canEscalate) {
          pushMsg(escalateTo(), MSG_TYPE.STALE, {
            leadId: l.leadId,
            title: `【升级】${l.customerName} 长期无更新`,
            content: `已超过 ${holdDays} 天无跟进记录，负责人 ${l.ownerName || '—'}`,
            dedup: false,
          })
        }
      }
    }

    // ① 待补全：提醒补全责任人
    if (on('INCOMPLETE') && l.status === 'INCOMPLETE' && l.incomplete_owner_id) {
      pushMsg([l.incomplete_owner_id], MSG_TYPE.INCOMPLETE, {
        leadId: l.leadId,
        title: `${l.customerName} 待补全`,
        content: `补全时限 ${l.incomplete_deadline || '未设置'}`,
      })
    }

    // ② 待分配积压：待分配超过接收时限仍未分出去（收件人是销售负责人，分配权已收归）
    if (on('ASSIGN') && l.status === 'PENDING_ASSIGN' && l.createTime) {
      const h = hoursBetween(l.createTime, t)
      if (h !== null && h > acceptHours) {
        pushMsg(salesDirectors(), MSG_TYPE.ASSIGN, {
          leadId: l.leadId,
          title: `${l.customerName} 待分配超时`,
          content: `已等待 ${Math.floor(h)} 小时未分配，建议尽快指派`,
        })
      }
    }
  })

  const n = messages.length - before
  return { code: 200, msg: n ? `新增 ${n} 条提醒` : '暂无新提醒', data: { created: n } }
}

/* ---------- 查询与已读 ---------- */
export function listMessages(q) {
  const query = q || {}
  const me = operatorNow()
  let rows = messages.filter((m) => Number(m.user_id) === Number(me.userId))

  const type = query.type
  if (type) rows = rows.filter((m) => m.type === type)
  if (String(query.unreadOnly) === 'true') rows = rows.filter((m) => !m.read)
  const kw = query.keyword
  if (kw) {
    const k = String(kw).toLowerCase()
    rows = rows.filter((m) => [m.title, m.content, m.leadCode].some((v) => String(v || '').toLowerCase().includes(k)))
  }
  rows = rows.slice().sort((a, b) => String(b.createTime).localeCompare(String(a.createTime)))

  const pageNum = Number(query.pageNum) || 1
  const pageSize = Number(query.pageSize) || 20
  const start = (pageNum - 1) * pageSize
  return {
    code: 200,
    msg: '操作成功',
    rows: rows.slice(start, start + pageSize),
    total: rows.length,
    unread: rows.filter((m) => !m.read).length,
  }
}

export function readMessage(msgId) {
  const m = messages.find((x) => Number(x.msg_id) === Number(msgId) && Number(x.user_id) === Number(operatorNow().userId))
  if (!m) return { code: 500, msg: '消息不存在' }
  m.read = 1
  return { code: 200, msg: '已读' }
}

export function readAllMessages() {
  const me = operatorNow()
  let n = 0
  messages.forEach((m) => {
    if (Number(m.user_id) === Number(me.userId) && !m.read) {
      m.read = 1
      n += 1
    }
  })
  return { code: 200, msg: n ? `已把 ${n} 条标记为已读` : '没有未读消息' }
}

export function unreadCount() {
  const me = operatorNow()
  return { code: 200, msg: '操作成功', data: messages.filter((m) => Number(m.user_id) === Number(me.userId) && !m.read).length }
}
