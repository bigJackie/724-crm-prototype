/* 角色化首页面板的数据接口（依据飞书需求 5.10 / 5.9 / 5.7）。
 *
 * 设计原则：
 *  1. 面板按**部门角色**分，不按账号分：市场部与销售部共用「线索跟进面板」，
 *     区别只在数据范围（员工看本人、负责人看部门）。这与原文「不是所有账号都进入线索面板」一致。
 *  2. 指标口径**复用 report.js 的判定函数**，不另写一套 —— 否则工作台和报表会算出两个数字，
 *     评审时被问「为什么首页说 6 条待跟进，报表说 8 条」，解释不清。
 *  3. 「点击可直接处理」= 每个数字都带 query 参数跳到对应列表，且列表页能吃这个参数。
 *     只跳页面不带筛选，等于点了个寂寞。
 */
import { now, operatorNow, staffOf } from './engine.js'
import { QUOTE_REVIEWER_ROLE, SCOPE_TEXT } from './constants.js'
import { leads, opportunities } from './data.js'
import { opportunityInScope } from './api.js'
import { isValidOpportunity } from './report.js'
import { pipelineView } from '../lib/opportunity/pipeline.js'

const alive = () => leads.filter((l) => !l.deleted)

/* ---------- 时间边界 ---------- */
const pad = (n) => String(n).padStart(2, '0')
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

function startOfToday() {
  const d = new Date()
  return `${ymd(d)} 00:00:00`
}
function endOfToday() {
  const d = new Date()
  return `${ymd(d)} 23:59:59`
}
/** 本周一 00:00（中文习惯周一为一周之首，不是周日） */
function startOfWeek() {
  const d = new Date()
  const day = d.getDay() === 0 ? 7 : d.getDay()
  d.setDate(d.getDate() - (day - 1))
  return `${ymd(d)} 00:00:00`
}
function startOfMonth() {
  const d = new Date()
  return `${ymd(new Date(d.getFullYear(), d.getMonth(), 1))} 00:00:00`
}

/* ---------- 数据范围（对应 5.9 三级管理） ---------- */
export const SCOPE = {
  SELF_CREATED: 'self_created', // 普通员工·市场：本人录入
  SELF_OWNED: 'self_owned', // 普通员工·销售：本人名下
  DEPT: 'dept', // 二级管理员：本部门
  ALL: 'all', // 一级超管 / 管理层查看：全量
}

export function scopeOf(me) {
  if (!me) return SCOPE.ALL
  switch (me.role) {
    case 'MARKET_STAFF':
      return SCOPE.SELF_CREATED
    case 'SALES':
    case 'ENGINEER':
    case 'ASSISTANT':
      /* 助理与销售同口径（本人名下）。原先这里没有 ASSISTANT 分支，
         落到 default=全量 —— 于是「工作台看到 4 条待跟进、进线索列表 0 条」，
         这种自相矛盾比权限松更让人不信任系统。 */
      return SCOPE.SELF_OWNED
    case 'MARKET_ADMIN':
    case 'SALES_DIRECTOR':
      return SCOPE.DEPT
    default:
      return SCOPE.ALL
  }
}

/**
 * 按范围裁剪。
 * ★「本部门」目前只能按 STAFF 静态表里的 dept 反查人员 id 再过滤 ——
 *   真后端应该由行级权限在 SQL 层做，这里只是原型演示。
 */
function scoped(me) {
  const rows = alive()
  const scope = scopeOf(me)
  if (scope === SCOPE.SELF_CREATED) return rows.filter((l) => Number(l.create_by) === Number(me.userId))
  if (scope === SCOPE.SELF_OWNED) return rows.filter((l) => Number(l.owner_user_id) === Number(me.userId))
  if (scope === SCOPE.DEPT) {
    // 市场负责人看市场线、销售负责人看销售线：按部门名归组
    const deptKeywords = me.role === 'MARKET_ADMIN' ? ['市场'] : ['销售']
    const sameDeptIds = [...new Set(
      rows
        .flatMap((l) => [l.create_by, l.owner_user_id])
        .filter(Boolean)
        .map(Number)
    )].filter((id) => {
      const s = staffOf(id)
      return s && deptKeywords.some((k) => String(s.dept || '').indexOf(k) >= 0)
    })
    const idSet = new Set(sameDeptIds.map(Number))
    // 负责人还能看到「还没分配给任何人」的池子，否则待分配卡永远是 0
    return rows.filter(
      (l) => idSet.has(Number(l.create_by)) || idSet.has(Number(l.owner_user_id)) || (!l.owner_user_id && me.role === 'MARKET_ADMIN')
    )
  }
  return rows
}

/* ---------- 面板归属（5.10） ---------- */
export function panelOf(me) {
  if (!me) return 'lead'
  if (me.role === 'BOSS') return 'report'
  if (me.role === 'BIZ_MANAGER') return 'biz-placeholder'
  if (me.role === QUOTE_REVIEWER_ROLE) return 'quote-review'
  if (me.role === 'ENGINEER') return 'eng-placeholder'
  if (me.role === 'SUPER_ADMIN') return 'lead' // 原文未定义；暂按全量线索面板，待 PM/业务确认
  return 'lead'
}

/* ---------- 待办口径（5.7 的 8 类提醒 → 可执行判定） ---------- */
function buildTodos(me, rows) {
  const t = now()
  const todayEnd = endOfToday()
  const list = []

  const push = (key, label, hint, matched, to, query) => {
    if (!matched.length) return
    list.push({ key, label, hint, count: matched.length, to, query })
  }

  // ① 待补全：本人是补全责任人
  push(
    'incomplete',
    '待补全线索',
    '必填项不全，需补齐后提交',
    rows.filter((l) => l.status === 'INCOMPLETE' && Number(l.incomplete_owner_id) === Number(me.userId)),
    '/lead',
    { tab: 'pool', status: 'INCOMPLETE' }
  )

  // ② 待分配（审核环节已删除，登记齐全后直接到这里；分配权在销售负责人）
  push(
    'assign',
    '待分配',
    '已具备基本信息，等待指派销售',
    rows.filter((l) => l.status === 'PENDING_ASSIGN'),
    '/assign',
    { tab: 'desk' }
  )

  // ③ 销售未及时接收（分配给本人但未接收）
  push(
    'accept',
    '待接收',
    '已分配给你，接收后开始跟进',
    rows.filter((l) => l.status === 'PENDING_ACCEPT' && Number(l.owner_user_id) === Number(me.userId)),
    '/assign',
    { tab: 'my' }
  )

  // ④ 首次跟进超期：未首跟且已过时限
  push(
    'overdue-first',
    '首跟超期',
    '超过首跟时限仍未联系',
    rows.filter((l) => !l.first_follow_time && l.first_follow_deadline && String(l.first_follow_deadline) < t),
    '/lead',
    { tab: 'pool', firstFollowOverdue: 'true' }
  )

  // ⑥ 长期无更新（暂缓超过 30 天的回访提醒）
  push(
    'stale',
    '长期无更新',
    '暂缓或跟进中超过 30 天没有新记录',
    rows.filter((l) => {
      if (['FOLLOWING', 'ON_HOLD'].indexOf(l.status) < 0) return false
      const last = l.lastFollowTime || l.createTime
      if (!last) return false
      const days = (new Date(t.replace(/-/g, '/')) - new Date(String(last).replace(/-/g, '/'))) / 86400000
      return days > 30
    }),
    '/lead',
    { tab: 'pool', status: 'ON_HOLD' }
  )

  // ⑦ 已验收/出库待回款闭环（计时看板）
  if (['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'].includes(me.role)) {
    const agingOpps = opportunities
      .filter((o) => !o.deleted && !o.is_draft && o.status === 'WIN' && opportunityInScope(o, me))
      .map((o) => pipelineView(o))
      .filter((v) => v.projectStage === 'ACCEPTED' && (v.unreceivedAmount == null || v.unreceivedAmount > 0))
    const maxDays = agingOpps.reduce((m, v) => Math.max(m, v.agingDays || 0), 0)
    push(
      'payment-aging',
      '待回款闭环',
      `已验收/出库未结清回款（最长账龄 ${maxDays} 天）`,
      agingOpps,
      '/opportunity',
      { project_stage: 'ACCEPTED', status: 'WIN' }
    )
  }

  return list
}

/* ---------- 线索跟进面板 ---------- */
function leadPanel(me) {
  const rows = scoped(me)
  const t = now()
  const today = startOfToday()
  const todayEnd = endOfToday()
  const weekStart = startOfWeek()
  const monthStart = startOfMonth()

  /* 4 个指标严格用飞书原文口径：
     待跟进数 / 今日待联系 / 本周新增 / 成交数 */
  const pendingFollow = rows.filter(
    (l) =>
      l.status === 'FOLLOWING' &&
      (!l.nextFollowTime || String(l.nextFollowTime) <= todayEnd)
  )
  const dueToday = rows.filter(
    (l) => l.nextFollowTime && String(l.nextFollowTime) >= today && String(l.nextFollowTime) <= todayEnd
  )
  const newThisWeek = rows.filter((l) => l.createTime && String(l.createTime) >= weekStart)
  const wonThisMonth = rows.filter((l) => l.status === 'COMPLETED' && l.lastFollowTime && String(l.lastFollowTime) >= monthStart)

  const metrics = [
    {
      key: 'pendingFollow',
      label: '待跟进',
      value: pendingFollow.length,
      hint: '跟进中且已到下次跟进时间',
      tone: 'primary',
      icon: 'Bell',
      to: '/lead',
      query: { tab: 'pool', status: 'FOLLOWING' },
    },
    {
      key: 'dueToday',
      label: '今日待联系',
      value: dueToday.length,
      hint: '下次跟进时间落在今天',
      tone: 'warning',
      icon: 'Phone',
      to: '/lead',
      query: { tab: 'pool', status: 'FOLLOWING' },
    },
    {
      key: 'newThisWeek',
      label: '本周新增',
      value: newThisWeek.length,
      hint: `自 ${weekStart.slice(5, 10)} 起录入`,
      tone: 'success',
      icon: 'Plus',
      to: '/lead',
      query: { tab: 'pool' },
    },
    {
      key: 'won',
      label: '成交数',
      value: wonThisMonth.length,
      hint: '本月已完成线索',
      tone: 'danger',
      icon: 'Trophy',
      to: '/lead',
      query: { tab: 'pool', status: 'COMPLETED' },
    },
  ]

  const todos = buildTodos(me, rows)

  /* 我名下最近有动静的线索（点进去就是档案，不用先搜） */
  const recent = rows
    /* 只算真正在跟的：待接收还没开始跟，放进来会让「在跟」名不副实 */
    .filter((l) => ['FOLLOWING', 'ON_HOLD'].indexOf(l.status) >= 0)
    .slice()
    .sort((a, b) => String(b.lastFollowTime || b.createTime || '').localeCompare(String(a.lastFollowTime || a.createTime || '')))
    .slice(0, 5)
    .map((l) => ({
      leadId: l.leadId,
      leadCode: 'LD' + l.leadId,
      customerName: l.customerName,
      status: l.status,
      ownerName: (staffOf(l.owner_user_id) || {}).name || '未分配',
      nextFollowTime: l.nextFollowTime || '',
      lastFollowTime: l.lastFollowTime || '',
      overdue: !!(l.nextFollowTime && String(l.nextFollowTime) <= t),
    }))

  return {
    panel: 'lead',
    scope: scopeOf(me),
    scopeText: {
      [SCOPE.SELF_CREATED]: '只看本人录入的线索',
      [SCOPE.SELF_OWNED]: '只看本人名下的线索',
      [SCOPE.DEPT]: '本部门全部线索',
      [SCOPE.ALL]: '全量线索',
    }[scopeOf(me)],
    metrics,
    todos,
    recent,
    caliberNote:
      '「待跟进」= 跟进中且下次跟进时间已到（含未设时间）；「今日待联系」= 下次跟进时间在今天；' +
      '「本周新增」按录入时间从本周一起算；「成交数」按本月状态为已完成。与报表口径一致，均按当前数据范围统计。',
  }
}

/* ---------- 经营报表页（管理层） ---------- */
function reportPanel(me) {
  const rows = alive()
  const monthStart = startOfMonth()
  const openOpp = opportunities.filter((o) => !o.deleted && o.status === 'OPEN')
  const winOpp = opportunities.filter((o) => !o.deleted && o.status === 'WIN')
  const loseOpp = opportunities.filter((o) => !o.deleted && o.status === 'LOSE')
  const sum = (list, k) => list.reduce((a, x) => a + (Number(x[k]) || 0), 0)

  return {
    panel: 'report',
    scopeText: '全量经营数据',
    metrics: [
      { key: 'total', label: '线索总量', value: rows.length, hint: '全量', tone: 'primary', icon: 'Document', to: '/report', query: { tab: 'overview' } },
      { key: 'valid', label: '有效线索', value: rows.filter(isValidOpportunity).length, hint: '有意向 / 已报价 / 已签约意向', tone: 'success', icon: 'Star', to: '/report', query: { tab: 'funnel' } },
      { key: 'open', label: '在谈商机', value: openOpp.length, hint: `金额 ¥${sum(openOpp, 'amount').toLocaleString()}`, tone: 'warning', icon: 'TrendCharts', to: '/report', query: { tab: 'funnel' } },
      { key: 'win', label: '成交商机', value: winOpp.length, hint: `金额 ¥${sum(winOpp, 'amount').toLocaleString()}`, tone: 'danger', icon: 'Trophy', to: '/report', query: { tab: 'channel' } },
    ],
    winRate: winOpp.length + loseOpp.length > 0 ? Math.round((winOpp.length / (winOpp.length + loseOpp.length)) * 1000) / 10 : 0,
    todos: [],
    recent: [],
    quickLinks: [
      { label: '市场线索总览', to: '/report', query: { tab: 'overview' } },
      { label: '渠道贡献', to: '/report', query: { tab: 'channel' } },
      { label: '销售跟进分析', to: '/report', query: { tab: 'follow' } },
      { label: '转化漏斗', to: '/report', query: { tab: 'funnel' } },
    ],
    caliberNote: '管理层查看账号：只看汇总，不提供线索编辑入口。数据为全量，与报表页同源。',
  }
}

/* ---------- 占位面板（商务 / 工程师） ---------- */
function placeholderPanel(me) {
  const isBiz = me.role === 'BIZ_MANAGER'
  return {
    panel: isBiz ? 'biz-placeholder' : 'eng-placeholder',
    scopeText: isBiz ? '报价与客户' : '本期未接入',
    metrics: [],
    todos: [],
    recent: [],
    placeholder: {
      title: isBiz ? '商务工作台 · 合同与回款' : '工程师面板',
      need: isBiz ? '合同、回款、续约数据' : '工单、待上传报告数据',
      source: isBiz ? 'CRM 目前只有转客户时写入的客户档案，没有合同与回款表' : '工单与报告在 Case / K2 系统，不在 CRM 内',
      suggest: isBiz
        ? '合同与回款尚未接入；当前商务可在「报价单」处理报价，在「报价配置」查看价格依据。'
        : '工程师的日常在 Case 系统里，CRM 不承载工单。当前可查看被指派给你的待跟进客户。',
      fallback: isBiz ? { label: '打开报价单', to: '/quotes' } : { label: '去看我的线索', to: '/assign', query: { tab: 'my' } },
    },
  }
}

/** 工作台总入口：按当前登录人返回对应面板 */
export function workbench() {
  const me = operatorNow()
  const panel = panelOf(me)
  let body
  if (panel === 'report') body = reportPanel(me)
  else if (panel === 'lead') body = leadPanel(me)
  else if (panel === 'quote-review') body = {scopeText:SCOPE_TEXT[me.role]}
  else body = placeholderPanel(me)

  return {
    code: 200,
    msg: '操作成功',
    data: {
      me: { userId: me.userId, name: me.name, dept: me.dept, role: me.role, roleLabel: me.role },
      panel,
      ...body,
    },
  }
}
