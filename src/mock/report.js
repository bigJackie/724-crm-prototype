import {filterPipelineRows} from '../lib/opportunity/pipeline.js'
/* 四张报表（方案 §6）。
 *
 * ★ 口径未定是这批报表最大的风险（Q1/Q2）。所以：
 *   · 「有效线索」这类判定全部收口到 isValidOpportunity()，业务改口径只改这一个函数
 *   · 每个返回值都带 caliberNote，写明分子分母与待定项，页面直接展示
 *   · 比率统一 0–100 百分数；漏斗额外给 0–1 的 rate，两套都给，杜绝页面自己乘 100
 *
 * 统计时间：一律按「获取时间 acquisition_time」（方案 §6 报表一口径），
 * 只有「新增线索」按录入时间 createTime —— 这两个数字不相等是刻意的。
 */
import {
  LEAD_STATUS,
  STATUS_MAP,
  SOURCE_L1,
  SOURCE_L2,
  INDUSTRY,
  CLOSE_REASON,
  OPP_STAGE,
  VALID_OPPORTUNITY_RESULTS,
  labelOf,
  statusGroup,
} from './constants.js'
import { pick, paginate, operatorNow, staffOf } from './engine.js'
import { leads, followLogs, opportunities, activities } from './data.js'
/* 报表标签统一走字典（dicts 优先、constants 兜底），见下方 labelPriority 注释 */
import { dictOf, opportunityInScope, scopeFilter } from './api.js'

/* ============================================================
 * 来源渠道标签的取值优先级 —— 改报表 label 前先看这里，别再只改一处
 *
 *   1. dicts 里同 dict_value 的 dict_label（设置页可改，业务自己维护的名字）
 *   2. 取不到就回退 constants 的 s.label：
 *      dicts 里没有该类行 / 该 value 被删 / 该行 status=0 停用（停用只影响可选性，
 *      不能让历史线索在报表里变成空标签）
 *
 * ★ 遍历的数据源仍然是 constants 的 value 列表，不改成 dicts：
 *   报表口径不随字典增删而漂移（新增一项不会凭空多一行 0），字典只决定「这项叫什么」。
 *   v2 已经踩过一次：constants 改了名、dicts 种子行没改，下拉显示旧名、报表显示新名。
 */
const sourceLabelMap = (type) => {
  const m = {}
  dictOf(type).forEach((d) => {
    m[String(d.dict_value)] = d.dict_label
  })
  return m
}
const labelByDict = (map, item) => map[String(item.value)] || item.label

const alive = () => {
  const rows = leads.filter((lead) => !lead.deleted)
  const operator = operatorNow()
  return operator.role === 'MARKET_ADMIN' ? scopeFilter(rows, operator) : rows
}

/** 报表统一筛选：时间、来源、活动、行业、区域、责任人、客户类型（需求 5.8） */
const inRange = (l, q) => {
  const s = pick(q, 'startDate', 'time_start')
  const e = pick(q, 'endDate', 'time_end')
  const t = String(l.acquisition_time || '')
  if (s && t < String(s)) return false
  if (e && t > String(e) + ' 23:59:59') return false

  const src = pick(q, 'source_l1', 'sourceL1')
  if (src && l.source_l1 !== src) return false
  const src2 = pick(q, 'source_l2', 'sourceL2')
  if (src2 && l.source_l2 !== src2) return false
  const ind = pick(q, 'industry')
  if (ind && l.industry !== ind) return false
  const prov = pick(q, 'province_code', 'provinceCode')
  if (prov && l.province_code !== prov) return false
  const act = pick(q, 'activity_id', 'activityId')
  if (act && Number(l.activity_id) !== Number(act)) return false
  const own = pick(q, 'owner_user_id', 'ownerUserId')
  if (own && Number(l.owner_user_id) !== Number(own)) return false
  const ct = pick(q, 'customer_type', 'customerType')
  if (ct && l.customer_type !== ct) return false
  return true
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0)

/**
 * 已确认口径：跟进结果曾选「有意向」「已报价」「已签约意向」即算有效线索。
 */
export function isValidOpportunity(lead) {
  if (!lead) return false
  return followLogs.some((f) => !f.deleted && Number(f.subjectId) === Number(lead.leadId) && VALID_OPPORTUNITY_RESULTS.includes(f.followResult))
}

const hasFollow = (leadId) => followLogs.some((f) => Number(f.subjectId) === Number(leadId))

/* ============================================================
 * 报表一：市场线索总览
 * ============================================================ */
export function reportOverview(q) {
  const query = q || {}
  const rows = alive().filter((l) => inRange(l, query))

  const total = rows.length
  const newCount = rows.filter((l) => {
    const s = pick(query, 'startDate', 'time_start')
    const e = pick(query, 'endDate', 'time_end')
    const t = String(l.createTime || '')
    if (s && t < String(s)) return false
    if (e && t > String(e) + ' 23:59:59') return false
    return true
  }).length

  const groupCount = { PENDING: 0, ASSIGNED: 0, DONE: 0 }
  rows.forEach((l) => {
    const g = statusGroup(l.status)
    if (groupCount[g] !== undefined) groupCount[g] += 1
  })

  const validLead = rows.filter(isValidOpportunity).length

  // 9 态分布
  const statusDist = LEAD_STATUS.map((s) => {
    const c = rows.filter((l) => l.status === s.value).length
    return { status: s.value, label: s.label, tagType: s.tagType, group: s.group, count: c, ratio: pct(c, total) }
  })

  // 来源 TOP-N（按一级来源）
  const l1Label = sourceLabelMap('SOURCE_L1')
  const sourceTop = SOURCE_L1.map((s) => ({
    value: s.value,
    label: labelByDict(l1Label, s),
    count: rows.filter((l) => l.source_l1 === s.value).length,
  }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)

  const sumCheck = groupCount.PENDING + groupCount.ASSIGNED + groupCount.DONE === total

  return {
    code: 200,
    msg: '操作成功',
    data: {
      metrics: {
        total,
        newCount,
        pending: groupCount.PENDING,
        assigned: groupCount.ASSIGNED,
        done: groupCount.DONE,
        validLead,
        sumCheck,
      },
      groupDist: [
        { group: 'PENDING', label: '待处理', count: groupCount.PENDING, ratio: pct(groupCount.PENDING, total) },
        { group: 'ASSIGNED', label: '已分配', count: groupCount.ASSIGNED, ratio: pct(groupCount.ASSIGNED, total) },
        { group: 'DONE', label: '已完成处理', count: groupCount.DONE, ratio: pct(groupCount.DONE, total) },
      ],
      statusDist,
      sourceTop,
      caliberNote:
        '总量/新增/待处理/已分配/已完成/有效线索 6 项。总量按「获取时间」、新增按「录入时间」，两者不等是刻意的。' +
        '有效线索取跟进结果曾选「有意向」「已报价」「已签约意向」的线索。待处理+已分配+已完成处理 = 总量，页面据此自检。',
    },
  }
}

/* ============================================================
 * 报表二：渠道贡献
 * ============================================================ */
export function reportChannel(q) {
  const query = q || {}
  const rows = alive().filter((l) => inRange(l, query))
  const total = rows.length

  /* 成交口径：线索关联的商机状态为赢单。
     · 不能拿 lead.status=COMPLETED 代替：赢单与丢单都会回写「已完成」
     · 金额取商机的实际签约金额（元，含税），不是预计金额 */
  const dealOf = (l) => (l.opportunity_id
    ? opportunities.find((o) => Number(o.oppId) === Number(l.opportunity_id))
    : null)
  const wonRows = (list) => list.filter((l) => {
    const o = dealOf(l)
    return !!o && o.status === 'WIN'
  })
  const wonAmountOf = (list) => wonRows(list).reduce((a, l) => a + (Number(dealOf(l).contract_amount) || 0), 0)
  const dealFields = (list) => ({
    wonCount: wonRows(list).length,
    wonAmount: wonAmountOf(list),
  })

  const build = (list, map) =>
    list
      .map((s) => {
        const sub = rows.filter((l) => l.source_l1 === s.value)
        const valid = sub.filter(isValidOpportunity).length
        const opp = sub.filter((l) => !!l.opportunity_id).length
        return {
          value: s.value,
          label: labelByDict(map, s),
          leadCount: sub.length,
          validCount: valid,
          validRate: pct(valid, sub.length),
          oppCount: opp,
          convRate: pct(opp, sub.length),
          ...dealFields(sub),
        }
      })
      .filter((x) => x.leadCount > 0)
      .sort((a, b) => b.leadCount - a.leadCount)

  const l1Label = sourceLabelMap('SOURCE_L1')
  const l2Label = sourceLabelMap('SOURCE_L2')
  const byL1 = build(SOURCE_L1, l1Label)
  const byL2 = SOURCE_L2.map((s) => {
    const sub = rows.filter((l) => l.source_l2 === s.value)
    return {
      value: s.value,
      label: labelByDict(l2Label, s),
      parent: s.parent,
      leadCount: sub.length,
      validCount: sub.filter(isValidOpportunity).length,
      oppCount: sub.filter((l) => !!l.opportunity_id).length,
      ...dealFields(sub),
    }
  })
    .filter((x) => x.leadCount > 0)
    .sort((a, b) => b.leadCount - a.leadCount)

  const byActivity = activities
    .filter((a) => !a.deleted)
    .map((a) => {
      const sub = rows.filter((l) => Number(l.activity_id) === Number(a.activity_id))
      return {
        activityId: a.activity_id,
        activityName: a.activity_name,
        startDate: a.start_date,
        leadCount: sub.length,
        validCount: sub.filter(isValidOpportunity).length,
        oppCount: sub.filter((l) => !!l.opportunity_id).length,
        ...dealFields(sub),
      }
    })
    .filter((x) => x.leadCount > 0)
    .sort((a, b) => b.leadCount - a.leadCount)

  return {
    code: 200,
    msg: '操作成功',
    data: {
      rows: byL1,
      byL2,
      byActivity,
      total,
      sumLeadCount: byL1.reduce((a, x) => a + x.leadCount, 0),
      validTotal: rows.filter(isValidOpportunity).length,
      oppTotal: rows.filter((l) => !!l.opportunity_id).length,
      wonTotal: wonRows(rows).length,
      wonAmountTotal: wonAmountOf(rows),
      caliberNote:
        '计数单位是「线索」不是「客户」。有效率 = 有效线索 ÷ 该渠道线索量；转化率 = 已转商机数 ÷ 该渠道线索量。' +
        '成交按关联商机状态为「赢单」统计，金额取实际签约金额（含税，元）；「已完成」同时包含赢单与丢单，不能替代成交口径。' +
        '有效线索取「曾判定」口径：跟进结果曾选择有意向、已报价或已签约意向；统计周期默认按获取时间区间。',
    },
  }
}

/* ============================================================
 * 报表三：销售跟进分析
 * ============================================================ */
export function reportFollow(q) {
  const query = q || {}
  const rows = alive().filter((l) => inRange(l, query))
  const assignedRows = rows.filter((l) => !!l.owner_user_id)

  const ownerIds = [...new Set(assignedRows.map((l) => Number(l.owner_user_id)))]
  const detail = ownerIds
    .map((uid) => {
      const sub = assignedRows.filter((l) => Number(l.owner_user_id) === uid)
      const owner = (sub[0] && sub[0].ownerName) || '—'
      const accepted = sub.filter((l) => Number(l.accept_status) === 1).length
      const followed = sub.filter((l) => hasFollow(l.leadId)).length
      const onTime = sub.filter((l) => l.first_follow_time && l.first_follow_deadline && String(l.first_follow_time) <= String(l.first_follow_deadline)).length
      const withDeadline = sub.filter((l) => !!l.first_follow_deadline).length
      const overdue = sub.filter(
        (l) => !l.first_follow_time && l.first_follow_deadline && String(l.first_follow_deadline) < new Date().toISOString().slice(0, 19).replace('T', ' ')
      ).length
      return {
        ownerId: uid,
        ownerName: owner,
        assigned: sub.length,
        accepted,
        acceptRate: pct(accepted, sub.length),
        followed,
        notFollowed: sub.length - followed,
        onTime,
        onTimeRate: pct(onTime, withDeadline),
        overdue,
      }
    })
    .sort((a, b) => b.assigned - a.assigned)

  const totals = detail.reduce(
    (a, x) => ({
      assigned: a.assigned + x.assigned,
      accepted: a.accepted + x.accepted,
      followed: a.followed + x.followed,
      notFollowed: a.notFollowed + x.notFollowed,
      overdue: a.overdue + x.overdue,
    }),
    { assigned: 0, accepted: 0, followed: 0, notFollowed: 0, overdue: 0 }
  )
  totals.acceptRate = pct(totals.accepted, totals.assigned)
  totals.onTimeRate = pct(
    detail.reduce((a, x) => a + x.onTime, 0),
    detail.reduce((a, x) => a + (x.onTimeRate > 0 ? Math.round((x.onTime * 100) / (x.onTimeRate || 1)) : 0), 0) || 1
  )

  /* 结果分布：按跟进结果统计人次（需求 5.8「不同销售人员的跟进状态及结果分布」） */
  const scopeLeadIds = new Set(rows.map((l) => Number(l.leadId)))
  const byResult = {}
  followLogs
    .filter((f) => !f.deleted && scopeLeadIds.has(Number(f.subjectId)))
    .forEach((f) => {
      const k = f.followResult || '未填'
      byResult[k] = (byResult[k] || 0) + 1
    })
  const resultDist = Object.keys(byResult)
    .map((k) => ({ label: k, count: byResult[k] }))
    .sort((a, b) => b.count - a.count)

  return {
    code: 200,
    msg: '操作成功',
    data: {
      rows: detail,
      resultDist,
      totals,
      caliberNote:
        '分配数按「当前负责人」归属，转交过的线索只算给最终负责人。接收率 = 已接收 ÷ 分配数；' +
        '首跟及时率 = 首跟时间 ≤ 首跟时限的条数 ÷ 有时限的条数，时限取设置页配置（默认 24h，从分配时间起算）。' +
        '超期 = 未首跟且已过时限。',
    },
  }
}

/* ============================================================
 * 报表四：转化漏斗
 * ============================================================ */
export function reportFunnel(q) {
  const query = q || {}
  const rows = alive().filter((l) => inRange(l, query))

  /* 5 阶段必须严格嵌套：后一阶段是前一阶段的子集，否则会出现「转化率 160%」这种倒挂。
   * 有效线索由跟进结果推导，因此必须排在销售跟进之后；不能为了照抄原文顺序把它放回第二段。
   * 曾经踩过：四段各自独立判定（有效线索与销售跟进不同源），结果漏斗中间鼓出来一块。 */
  const s1Set = rows
  const s2Set = s1Set.filter((l) => hasFollow(l.leadId))
  const s3Set = s2Set.filter(isValidOpportunity)
  const liveOpps = opportunities.filter((o) => !o.deleted)
  const s4Set = s3Set.filter((l) => l.opportunity_id && liveOpps.some((o) => Number(o.oppId) === Number(l.opportunity_id)))
  const s5Set = s4Set.filter((l) => liveOpps.some((o) => Number(o.oppId) === Number(l.opportunity_id) && !o.is_draft))

  const s1 = s1Set.length
  const s2 = s2Set.length
  const s3 = s3Set.length
  const s4 = s4Set.length
  const s5 = s5Set.length

  const stages = [
    { key: 'register', label: '登记线索', count: s1, note: '按获取时间落在区间内的线索总数（漏斗基数）' },
    { key: 'followed', label: '销售跟进', count: s2, note: '登记线索中：至少有一条跟进记录' },
    { key: 'validLead', label: '有效线索', count: s3, note: '已跟进线索中：曾选有意向、已报价或已签约意向' },
    { key: 'opportunity', label: '有效商机', count: s4, note: '有效线索中：已创建商机记录（含草稿）' },
    { key: 'formalOpp', label: '正式商机', count: s5, note: '有效商机中：商机已转正式，草稿不计入' },
  ]

  const conversions = []
  for (let i = 1; i < stages.length; i++) {
    const from = stages[i - 1].count
    const to = stages[i].count
    conversions.push({
      from: stages[i - 1].label,
      to: stages[i].label,
      rate: from > 0 ? Math.round((to / from) * 1000) / 1000 : 0,
      ratePct: pct(to, from),
    })
  }

  const totalRate = s1 > 0 ? Math.round((s5 / s1) * 1000) / 1000 : 0

  // 流失原因：无效关闭的线索按 close_reason 分组
  const closed = rows.filter((l) => l.status === 'INVALID_CLOSED')
  const lossReasons = CLOSE_REASON.map((r) => ({
    value: r.value,
    label: r.label,
    count: closed.filter((l) => l.close_reason === r.value).length,
  }))
    .filter((x) => x.count > 0)
    .sort((a, b) => b.count - a.count)

  return {
    code: 200,
    msg: '操作成功',
    data: {
      stages,
      conversions,
      totalRate,
      totalRatePct: pct(s5, s1),
      lossReasons,
      lossTotal: closed.length,
      caliberNote:
        '每阶段按 DISTINCT lead_id 计数，同一线索在一个阶段只计一次。' +
        '② 按跟进记录统计；③ 有效线索取三种有效跟进结果；④ 有效商机为已创建商机记录；⑤ 正式商机不含草稿。' +
        '统计周期按线索获取时间；流失原因只统计「无效关闭」状态的线索，「暂缓」不计入流失。',
    },
  }
}

/** 商机维度汇总（商机列表与专项报表共用） */
export function reportOpportunity(q) {
  const query = q || {}
  const me = operatorNow()
  /* 与 listOpportunities 同一套数据范围（opportunityInScope）。
     这张卡就长在商机列表页顶上，不裁的话会出现「表里 2 条、卡里说 4 条」——
     比数字变不变更糟，因为没人知道该信哪个。 */
  let rows = opportunities.filter((o) => !o.deleted && !o.is_draft && opportunityInScope(o, me))

  /* 时段筛选：商机统计要看「某个时间段」的数量、状态、成单率与合同金额 */
  const tStart = pick(query, 'startDate', 'time_start')
  const tEnd = pick(query, 'endDate', 'time_end')
  if (tStart) rows = rows.filter((o) => String(o.createTime || '') >= String(tStart))
  if (tEnd) rows = rows.filter((o) => String(o.createTime || '') <= String(tEnd) + ' 23:59:59')
  const ownerId = pick(query, 'owner_user_id', 'ownerUserId')
  if (ownerId) rows = rows.filter((o) => Number(o.owner_user_id) === Number(ownerId))
  const stage = pick(query, 'stage')
  if (stage) rows = rows.filter((o) => o.stage === stage)
  const status = pick(query, 'status')
  if (status) rows = rows.filter((o) => o.status === status)
  rows=filterPipelineRows(rows.map(o=>({...o,customerName:o.customer_name||leads.find(l=>l.leadId===o.lead_id)?.customerName||''})),query)
  const open = rows.filter((o) => o.status === 'OPEN')
  const win = rows.filter((o) => o.status === 'WIN')
  const lose = rows.filter((o) => o.status === 'LOSE')
  const amountOf = (list) => list.reduce((a, x) => a + (Number(x.amount) || 0), 0)
  /* 合同金额只算已赢单且落定合同的，在谈金额不能拿来表示「已签多少」 */
  const contractOf = (list) => list.reduce((a, x) => a + (Number(x.contract_amount) || 0), 0)

  return {
    code: 200,
    msg: '操作成功',
    data: {
      total: rows.length,
      open: open.length,
      win: win.length,
      lose: lose.length,
      winRate: pct(win.length, win.length + lose.length),
      openAmount: amountOf(open),
      winAmount: contractOf(win),
      contractAmount: contractOf(win),
      byStage: OPP_STAGE.map((s) => ({
        value: s.value,
        label: s.label,
        count: rows.filter((o) => o.stage === s.value).length,
        amount: amountOf(rows.filter((o) => o.stage === s.value)),
      })),
      byOwner: [...new Set(rows.map((o) => Number(o.owner_user_id)))].map((id) => {
        const owned = rows.filter((o) => Number(o.owner_user_id) === id)
        const ownedWin = owned.filter((o) => o.status === 'WIN')
        const ownedLose = owned.filter((o) => o.status === 'LOSE')
        return {
          ownerId: id,
          ownerName: staffOf(id)?.name || owned[0]?.ownerName || String(id),
          total: owned.length,
          open: owned.filter((o) => o.status === 'OPEN').length,
          win: ownedWin.length,
          lose: ownedLose.length,
          winRate: pct(ownedWin.length, ownedWin.length + ownedLose.length),
          contractAmount: contractOf(ownedWin),
        }
      }).sort((a, b) => b.total - a.total),
      caliberNote: '统计区间按商机创建时间选择；状态与阶段取当前值。成单率＝赢单数÷（赢单数＋丢单数）；合同金额仅累计已赢单商机中录入的合同金额，属于原型数据。',
    },
  }
}

/** 行业分布（报表一的维度下钻用） */
export function reportIndustry(q) {
  const rows = alive().filter((l) => inRange(l, q))
  const total = rows.length
  return {
    code: 200,
    msg: '操作成功',
    data: {
      rows: INDUSTRY.map((i) => {
        const c = rows.filter((l) => l.industry === i.value).length
        return { value: i.value, label: i.label, count: c, ratio: pct(c, total) }
      })
        .filter((x) => x.count > 0)
        .sort((a, b) => b.count - a.count),
      total,
    },
  }
}

export { paginate }
