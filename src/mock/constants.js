/* 枚举与状态机定义 —— 整个 CRM 模块的「规矩」都在这里，业务方法一律引用，不许各写一份。
 *
 * 术语口径（来自 docs/12-CRM2.0-需求差异与口径.md §4，这是三套旧口径归一的结果）：
 *   · 9 态主状态：一条线索在同一时刻只有一个状态，状态是有序时间线。
 *   · 2 个正交标记：
 *       opportunity_flag  业务判断（有效商机/待确认/暂不考虑/无需求），可反复改，不占状态位
 *       intent_level      意向度，独立排序用
 *   · close_reason 只在「暂缓」与「无效关闭」两个状态必填，用于区分「无效」与「流失」。
 *
 * ★ 「有效商机」与「已转商机」不是一回事：
 *   opportunity_flag=1 是「我觉得这单能做」，只是判断；
 *   status=CONVERTED 是「系统里已经有了一条商机记录」，一旦成立只有两个出口（赢单 / 丢单）。
 *   前者可以没有后者，后者必须先有前者。
 */

/** 状态阶段组：报表一「待处理 + 已分配 + 已完成 = 总量」靠它分组 */
export const GROUP = { PENDING: 'PENDING', ASSIGNED: 'ASSIGNED', DONE: 'DONE' }

export const LEAD_STATUS = [
  {
    value: 'INCOMPLETE',
    label: '待补全',
    group: GROUP.PENDING,
    tagType: 'info',
    desc: '已登记，关键信息未齐',
  },
  {
    value: 'PENDING_ASSIGN',
    label: '待分配',
    group: GROUP.PENDING,
    tagType: 'warning',
    desc: '具备基本信息，待指派销售',
  },
  {
    value: 'PENDING_ACCEPT',
    label: '待接收',
    group: GROUP.ASSIGNED,
    tagType: 'primary',
    desc: '已分配，待销售确认',
  },
  {
    value: 'FOLLOWING',
    label: '跟进中',
    group: GROUP.ASSIGNED,
    tagType: 'primary',
    desc: '销售已接收，正在联系',
  },
  {
    value: 'ON_HOLD',
    label: '暂缓跟进',
    group: GROUP.ASSIGNED,
    tagType: 'info',
    desc: '客户暂无推进计划，后续可重启',
  },
  {
    value: 'CONVERTED',
    label: '已转商机',
    group: GROUP.DONE,
    tagType: 'success',
    desc: '已创建或关联正式商机记录',
  },
  {
    value: 'COMPLETED',
    label: '已完成',
    group: GROUP.DONE,
    tagType: 'success',
    desc: '已按流程处理完毕且结果已记录（商机赢单或丢单）',
  },
  {
    value: 'INVALID_CLOSED',
    label: '无效关闭',
    group: GROUP.DONE,
    tagType: 'danger',
    desc: '确认无价值 / 信息虚假 / 超范围 / 流失',
  },
]

export const STATUS_MAP = Object.fromEntries(LEAD_STATUS.map((s) => [s.value, s]))
export const statusLabel = (v) => (STATUS_MAP[v] ? STATUS_MAP[v].label : v || '—')
export const statusTagType = (v) => (STATUS_MAP[v] ? STATUS_MAP[v].tagType : 'info')
export const statusGroup = (v) => (STATUS_MAP[v] ? STATUS_MAP[v].group : '')
export const isFinal = (v) => v === 'COMPLETED'

/** 正交标记：商机判断（需2 5.5「商机判断」/ 5.6「有效商机」业务判断） */
export const OPP_FLAG = [
  { value: 1, label: '有效商机', tagType: 'success' },
  { value: 2, label: '待确认', tagType: 'warning' },
  { value: 3, label: '暂不考虑', tagType: 'info' },
  { value: 4, label: '无需求', tagType: 'danger' },
]

/** 需求紧迫度（需求 5.1：后续补充字段） */
export const URGENCY = [
  { value: 'HIGH', label: '紧急（1 个月内）', tagType: 'danger' },
  { value: 'MEDIUM', label: '一般（3 个月内）', tagType: 'warning' },
  { value: 'LOW', label: '不急（半年以上）', tagType: 'info' },
]

/** 意向度（沿用 1.0 已有枚举，做池内优先级排序） */
export const INTENT_LEVEL = [
  { value: 1, label: '低' },
  { value: 2, label: '中' },
  { value: 3, label: '高' },
  { value: 4, label: '强烈' },
]

/** 关闭原因：区分需1 的「无效」与「流失」，供漏斗流失原因统计 */
export const CLOSE_REASON = [
  { value: 'INFO_INVALID', label: '信息无效' },
  { value: 'NOT_TARGET', label: '非目标行业' },
  { value: 'BUDGET_CANCEL', label: '预算取消' },
  { value: 'COMPETITOR', label: '已选竞品' },
  { value: 'OUT_OF_SCOPE', label: '超范围' },
  { value: 'LOST', label: '流失' },
  { value: 'DEAL_LOST', label: '丢单' },
  { value: 'AUTO_HOLD', label: '长期无更新自动暂缓' },
  { value: 'MERGED', label: '已合并至其他线索' },
  { value: 'OTHER', label: '其他' },
]

/** 商机阶段（需2 第 283 行；LOSE 只能从现有商机走丢单流程，新建时不可选） */
export const OPP_STAGE = [
  { value: 'NEED', label: '确认需求' },
  { value: 'QUOTE', label: '报价' },
  { value: 'BID', label: '投标' },
  { value: 'WIN_BID', label: '中标' },
  { value: 'LOSE', label: '丢单' },
]

export const OPP_STATUS = [
  { value: 'OPEN', label: '进行中', tagType: 'primary' },
  { value: 'WIN', label: '赢单', tagType: 'success' },
  { value: 'LOSE', label: '丢单', tagType: 'danger' },
]

/** 一级来源 7 大类 + 待确认（需2 5.2；「来源暂时无法确认」用统一待确认项） */
export const SOURCE_L1 = [
  { value: 'ONLINE_ORGANIC', label: '线上流量' },
  { value: 'ONLINE_PAID', label: '线上推广' },
  { value: 'OFFLINE_EVENT', label: '线下市场活动' },
  { value: 'PARTNER', label: '合作伙伴' },
  { value: 'REFERRAL', label: '客户转介绍' },
  { value: 'SELF_DEVELOPED', label: '销售自主开发' },
  { value: 'INTERNAL', label: '内部转介' },
  { value: 'OTHER', label: '其他' },
  { value: 'UNKNOWN', label: '来源待确认' },
]

/** 二级来源，挂在某个一级下（需2 5.2 联动）。400 归入线上流量 —— 400 是渠道不是模块 */
export const SOURCE_L2 = [
  { value: 'SEARCH_ENGINE', label: '搜索引擎', parent: 'ONLINE_ORGANIC' },
  { value: '400_INBOUND', label: '400 转接', parent: 'ONLINE_ORGANIC' },
  { value: 'WECHAT_MP', label: '微信公众号', parent: 'ONLINE_ORGANIC' },
  { value: 'WEBSITE_FORM', label: '官网留资', parent: 'ONLINE_ORGANIC' },
  { value: 'DOUYIN', label: '抖音', parent: 'ONLINE_ORGANIC' },
  { value: 'WECHAT_CHANNEL', label: '视频号', parent: 'ONLINE_ORGANIC' },
  { value: 'SEM', label: '搜索引擎推广', parent: 'ONLINE_PAID' },
  { value: 'INFO_FEED', label: '信息流广告', parent: 'ONLINE_PAID' },
  { value: 'INDUSTRY_EXPO', label: '行业展会', parent: 'OFFLINE_EVENT' },
  { value: 'SELF_SALON', label: '自办沙龙', parent: 'OFFLINE_EVENT' },
  { value: 'CHANNEL_AGENT', label: '渠道代理', parent: 'PARTNER' },
  { value: 'OEM', label: '厂商联合', parent: 'PARTNER' },
  { value: 'OLD_CUSTOMER', label: '老客户介绍', parent: 'REFERRAL' },
  { value: 'SALES_OUTREACH', label: '主动拜访', parent: 'SELF_DEVELOPED' },
  { value: 'COLD_CALL', label: '电话开发', parent: 'SELF_DEVELOPED' },
  { value: 'CROSS_DEPT', label: '跨部门转介', parent: 'INTERNAL' },
  { value: 'OTHER_L2', label: '其他', parent: 'OTHER' },
  { value: 'UNKNOWN_L2', label: '待确认', parent: 'UNKNOWN' },
]

/** 所属行业（需2 举例 + 安芯业务补充） */
export const INDUSTRY = [
  { value: 'AI_COMPUTE', label: 'AI算力中心' },
  { value: 'INTERNET', label: '互联网' },
  { value: 'CLOUD', label: '云服务' },
  { value: 'TELECOM', label: '电信' },
  { value: 'FINANCE', label: '金融' },
  { value: 'GOV', label: '政企' },
  { value: 'MANUFACTURE', label: '制造业' },
  { value: 'RESEARCH', label: '科研院所' },
  { value: 'OTHER', label: '其他' },
]

/** 客户类型（R09 第三维）。取值域由设置页字典维护，这里只是初始种子，业务可改 */
export const CUSTOMER_TYPE = [
  { value: 'NEW_BUYER', label: '新客户' },
  { value: 'EXISTING', label: '存量客户' },
  { value: 'CHANNEL', label: '渠道商' },
  { value: 'END_USER', label: '最终用户' },
  { value: 'INTEGRATOR', label: '集成商' },
  { value: 'OTHER', label: '其他' },
]

/** 来访/沟通方式（沿用 1.0 七值） */
export const FOLLOW_MODE = [
  { value: '电话', label: '电话' },
  { value: '微信', label: '微信' },
  { value: '上门', label: '上门' },
  { value: '线上沟通', label: '线上沟通' },
  { value: '邮件', label: '邮件' },
  { value: '短信', label: '短信' },
  { value: '其他', label: '其他' },
]

/** 跟进结果（过程结果，8 值，与「商机判断」不是一回事） */
export const FOLLOW_RESULT = [
  { value: '有效沟通', label: '有效沟通' },
  { value: '无人接听', label: '无人接听' },
  { value: '稍后联系', label: '稍后联系' },
  { value: '有意向', label: '有意向' },
  { value: '无意向', label: '无意向' },
  { value: '已报价', label: '已报价' },
  { value: '已签约意向', label: '已签约意向' },
  { value: '其他', label: '其他' },
]

/**
 * 跟进结果 → 商机判断(opportunity_flag) 的唯一映射表。
 *
 * 业务口径（已拍板）：商机判断不再由人工单独录入，一律由跟进结果推导，
 * 避免「档案页填一个、跟进填一个」两份结论互相打架。
 *   null = 不改变当前判断（无人接听/其他属于无信息量的结果，不能把已确认的结论冲掉）
 *
 * 「有意向」「已报价」「已签约意向」均视为有效商机，历史跟进保留判定依据。
 */
export const VALID_OPPORTUNITY_RESULTS = ['有意向', '已报价', '已签约意向']
export const FOLLOW_RESULT_FLAG = {
  有效沟通: 2,
  稍后联系: 2,
  有意向: 1,
  已报价: 1,
  已签约意向: 1,
  无意向: 4,
  无人接听: null,
  其他: null,
}

/** 区域：只做省市两级，够支撑「按区域分配」即可 */
export const REGIONS = [
  { value: '110000', label: '北京市', children: [{ value: '110100', label: '北京市' }] },
  { value: '310000', label: '上海市', children: [{ value: '310100', label: '上海市' }] },
  {
    value: '440000',
    label: '广东省',
    children: [
      { value: '440300', label: '深圳市' },
      { value: '440100', label: '广州市' },
      { value: '441900', label: '东莞市' },
    ],
  },
  { value: '330000', label: '浙江省', children: [{ value: '330100', label: '杭州市' }] },
  { value: '320000', label: '江苏省', children: [{ value: '320100', label: '南京市' }] },
  { value: '510000', label: '四川省', children: [{ value: '510100', label: '成都市' }] },
]

export const labelOf = (list, value) => {
  const hit = (list || []).find((x) => String(x.value) === String(value))
  return hit ? hit.label : ''
}

export const QUOTE_REVIEWER_ROLE = 'BUSINESS_CONTROL'
export const DEMO_QUOTE_REVIEWER = { userId: 1090, name: '经管演示账号', dept: '经管', role: QUOTE_REVIEWER_ROLE, region: '—', mobile: '', quoteApproverSeed: true }

/** 人员静态表：当前每角色保留一个演示账号，旧人员仅用于历史引用解析 */
export const STAFF = [
  { userId: 1001, name: '贝佳俊', dept: '市场品牌部', role: 'MARKET_ADMIN', region: '北京', mobile: '13800001001' },
  { userId: 1002, name: '郝丹雪', dept: '市场品牌部', role: 'MARKET_STAFF', region: '北京', mobile: '13800001002' },
  { userId: 1003, name: '祁丹雪', dept: '市场品牌部', role: 'MARKET_STAFF', region: '深圳', mobile: '13800001003' },
  { userId: 1004, name: '袁利琴', dept: '销售部', role: 'SALES_DIRECTOR', region: '深圳', mobile: '13800001004' },
  { userId: 1005, name: '卢聪', dept: '销售部', role: 'SALES', region: '深圳', mobile: '13800001005' },
  { userId: 1006, name: '陈志远', dept: '销售部', role: 'SALES', region: '北京', mobile: '13800001006' },
  { userId: 1007, name: '刘文杰', dept: '商务部', role: 'BIZ_MANAGER', region: '深圳', mobile: '13800001007' },
  { userId: 1008, name: '王海涛', dept: '管理层', role: 'BOSS', region: '深圳', mobile: '13800001008' },
  { userId: 1009, name: '系统管理员', dept: '信息部', role: 'SUPER_ADMIN', region: '—', mobile: '13800001009' },
  { userId: 1010, name: '韩雪', dept: '销售部', role: 'ASSISTANT', region: '北京', mobile: '13800001010' },
  { userId: 1011, name: '周涛', dept: '销售部', role: 'ASSISTANT', region: '深圳', mobile: '13800001011' },
  { userId: 1012, name: '郑工', dept: '技术服务部', role: 'ENGINEER', region: '北京', mobile: '13800001012' },
  { userId: 1013, name: '吴工', dept: '技术服务部', role: 'ENGINEER', region: '深圳', mobile: '13800001013' },
  { ...DEMO_QUOTE_REVIEWER },
]

/* 角色名一律照抄需求文档 5.9 的岗位表，不自创叫法 ——
 * 页面上写「销售总监」而文档写「销售负责人」，评审时会被问「到底几个人在管」。 */
// 历史人员保留用于解析既有归属/日志；不再作为当前演示账号或新指派选项。
export const ARCHIVED_DEMO_USER_IDS = new Set([1003,1006,1011,1013])
export const demoStaff = () => STAFF.filter(person=>!ARCHIVED_DEMO_USER_IDS.has(Number(person.userId)))

export const ROLE_LABEL = {
  SUPER_ADMIN: '系统管理员',
  MARKET_ADMIN: '市场部负责人',
  MARKET_STAFF: '市场部人员',
  SALES_DIRECTOR: '销售负责人',
  SALES: '销售人员',
  BIZ_MANAGER: '商务',
  [QUOTE_REVIEWER_ROLE]: '经管',
  ENGINEER: '工程师',
  BOSS: '管理层',
  ASSISTANT: '销售助理',
}

export const roleName = (r) => ROLE_LABEL[r] || r || '—'

/** 数据可见范围：页面按它裁剪 query，不在 mock 内部硬过滤（原型模拟，非鉴权） */
export const SCOPE_TEXT = {
  MARKET_STAFF: '只看本人录入',
  MARKET_ADMIN: '全部市场线索',
  SALES: '只看本人名下',
  SALES_DIRECTOR: '全部',
  BIZ_MANAGER: '全部',
  [QUOTE_REVIEWER_ROLE]: '本人审批单据',
  BOSS: '全部',
  SUPER_ADMIN: '全部',
  ENGINEER: '只看本人名下',
  ASSISTANT: '只看派给我的',
}

/* ============================================================
 * 动作 × 角色：谁能做哪个动作（需求 5.9 岗位职责）
 *
 * 只按状态判断不够 —— 状态允许不等于这个人有权限。
 * 未列出的动作默认所有角色可用（如 UPDATE）；列出即白名单。
 * 工程师与商务不在任何白名单里，即只读。
 * ============================================================ */
export const ACTION_ROLES = {
  /* 审核环节已删除（V1 反馈第 1 条），APPROVE / REJECT 一并移除 */
  MERGE: ['SUPER_ADMIN', 'MARKET_ADMIN'],
  REOPEN: ['SUPER_ADMIN', 'MARKET_ADMIN'],
  /* 分配：V1 反馈第 2 条「线索分配不应由市场部做」，收归销售侧。
     派给助理同样属于分配动作，一并收归，否则市场部可以靠「派给助理」绕过。 */
  ASSIGN: ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  DISPATCH_ASSISTANT: ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  // 销售侧动作：接收、退回、重分配、转交、跟进、暂缓、重启、关闭
  ACCEPT: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  RETURN: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  REQUEST_REASSIGN: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  TRANSFER: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  FOLLOW: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  HOLD: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  RESTART: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  CLOSE: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  // 商机与转客户：销售发起（文档 4.2「由销售人员手动将客户转为正式客户」）
  CONVERT_OPP: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  LINK_OPP: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  CONVERT_CLIENT: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  // 提交审核：市场侧
  SUBMIT_REVIEW: ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF'],
}

/* ============================================================
 * 状态机：一张过渡表，禁止在各业务方法里散写 if
 * ============================================================ */

/** 动作中文名（日志与提示文案用） */
export const ACTION_LABEL = {
  CREATE: '登记',
  UPDATE: '修改',
  /* 动作标识沿用 SUBMIT_REVIEW（历史日志、报表按 key 聚合），
     但中文名必须改成用户能懂的意思：审核环节没了，这一步只剩「补齐后提交」 */
  SUBMIT_REVIEW: '补全后提交',
  MERGE: '合并到已有线索',
  ASSIGN: '分配',
  AUTO_RETURN: '超时未接收自动退回',
  RETURN: '退回',
  ACCEPT: '接收',
  TRANSFER: '转交',
  FOLLOW: '写跟进',
  HOLD: '暂缓跟进',
  RESTART: '重启跟进',
  CONVERT_OPP: '转商机',
  WIN: '商机赢单',
  LOSE: '商机丢单',
  CONVERT_CLIENT: '转客户',
  CLOSE: '关闭',
  REOPEN: '重开',
  REQUEST_REASSIGN: '申请重新分配',
  DISPATCH_ASSISTANT: '派给销售助理',
  LINK_OPP: '关联已有商机',
}

/**
 * 过渡表。from 是允许的源状态数组，to 是目标状态（或函数），
 * guard 是额外前置条件（返回 true 才允许）。
 *
 * 2026-11 客户反馈 V1 第 1 条：删除审核环节。
 * 登记（资料齐全）与补全后提交都直接落到 PENDING_ASSIGN，
 * PENDING_REVIEW / APPROVE / REJECT 已整体移除，不再保留死分支。
 */
export const TRANSITIONS = {
  CREATE: { from: [], to: () => 'INCOMPLETE' },

  /* 只是「资料补全后提交」这一个动作，去向固定是待分配 */
  SUBMIT_REVIEW: { from: ['INCOMPLETE'], to: () => 'PENDING_ASSIGN' },

  MERGE: { from: ['PENDING_ASSIGN'], to: () => 'INVALID_CLOSED' },

  ASSIGN: { from: ['PENDING_ASSIGN'], to: () => 'PENDING_ACCEPT' },
  AUTO_RETURN: { from: ['PENDING_ACCEPT'], to: () => 'PENDING_ASSIGN' },
  RETURN: { from: ['PENDING_ACCEPT'], to: () => 'PENDING_ASSIGN' },
  ACCEPT: { from: ['PENDING_ACCEPT'], to: () => 'FOLLOWING' },

  /** 转交只换人，不改状态：to 返回当前状态 */
  TRANSFER: { from: ['PENDING_ACCEPT', 'FOLLOWING', 'ON_HOLD'], to: (lead) => lead.status },

  FOLLOW: { from: ['FOLLOWING'], to: () => 'FOLLOWING' },
  HOLD: { from: ['FOLLOWING'], to: () => 'ON_HOLD' },

  /** 重启必须带一条跟进记录：状态由暂缓回到跟进中，且新增 follow_log */
  RESTART: { from: ['ON_HOLD'], to: () => 'FOLLOWING' },

  CONVERT_OPP: {
    from: ['FOLLOWING'],
    to: () => 'CONVERTED',
    // 门禁：必须先人工标记「有效商机」，且尚未转过商机
    guard: (lead) => Number(lead.opportunity_flag) === 1 && !lead.opportunity_id,
  },

  WIN: { from: ['CONVERTED'], to: () => 'COMPLETED' },
  /* 丢单是流程正常结束，不是「无效关闭」；无效关闭只用于信息虚假 / 非目标 / 超范围 */
  LOSE: { from: ['CONVERTED'], to: () => 'COMPLETED' },

  /* 申请重新分配：销售主动要求换人（区别于「退回」，退回只允许待接收状态） */
  REQUEST_REASSIGN: { from: ['PENDING_ACCEPT', 'FOLLOWING', 'ON_HOLD'], to: () => 'PENDING_ASSIGN' },

  /* 派给销售助理：市场部把线索先派给助理做首轮电话核实，助理核实完再指派给销售 */
  DISPATCH_ASSISTANT: { from: ['PENDING_ASSIGN'], to: () => 'PENDING_ACCEPT' },

  /* 关联已有商机：线索已跟进但商机记录已存在时，直接挂到那条商机上，不重复建 */
  LINK_OPP: { from: ['FOLLOWING'], to: () => 'CONVERTED' },

  CLOSE: { from: ['INCOMPLETE', 'PENDING_ASSIGN', 'PENDING_ACCEPT', 'FOLLOWING', 'ON_HOLD'], to: () => 'INVALID_CLOSED' },
  REOPEN: { from: ['INVALID_CLOSED'], to: () => 'PENDING_ASSIGN' },

  /** 转客户不改状态（WON 是终态），只是写 md_client 并回填客户编码 */
  CONVERT_CLIENT: { from: ['COMPLETED'], to: (lead) => lead.status },
}

/** 同状态动作：允许发生且需要留痕（否则「写跟进」这种不改变状态的动作不会进状态日志） */
export const SAME_STATUS_ACTIONS = ['FOLLOW', 'TRANSFER', 'CONVERT_CLIENT', 'UPDATE', 'CREATE']

export const DEFAULT_CONFIG = {
  accept_hours: 24,
  first_follow_hours: 24,
  hold_days: 30,
  /* 5.7 提醒：管理员可逐类开关，避免消息中心变成刷屏墙。
     审核环节已删除（V1 反馈第 1 条），REVIEW 类别随之作废。 */
  alerts: {
    INCOMPLETE: true,
    ASSIGN: true,
    NOT_ACCEPTED: true,
    FIRST_OVERDUE: true,
    NEXT_DUE: true,
    STALE: true,
    RETURNED: true,
    RESULT: true,
  },
  /* 升级提醒：长期未处理超过 N 小时，把提醒扩大到部门负责人 */
  escalate_enabled: true,
  escalate_hours: 72,
  /* 提醒方式：系统消息默认开；邮件/飞书本期只登记开关（无真实通道） */
  channels: { system: true, email: false, feishu: false },
}
