/* 前端权限：菜单、页签、按钮的唯一事实来源
 *
 * 依据需求文档 5.9「建议权限」+「三级管理级别」：
 *
 *   市场部人员   新增、导入、查看授权范围内线索，维护来源及活动信息，查看跟进结果
 *   市场部负责人 查看市场线索总体情况、渠道表现及处理进度，管理授权范围内的线索
 *   销售人员     查看分配给自己的线索，更新跟进记录、需求及处理结果
 *   销售负责人   查看团队线索、跟进进度、超期情况及转化结果
 *   系统管理员   维护基础字典、用户权限、流程规则及系统配置
 *   管理层       按授权范围查看汇总报表及关键经营指标
 *
 *   一级·超管：全部权限、全部部门数据、全部账号与角色、系统配置
 *   二级·管理员：本部门全部数据 + 本部门账号
 *   普通·员工：只看、只操作自己名下的业务
 *
 * 三层结构：
 *   MODULE_ROLES  侧边栏显示哪些模块
 *   TAB_ROLES     模块内能看到哪些页签（未列出的页签继承模块权限）
 *   CAP_ROLES     按钮级能力（新增、导入、导出、审核、分配、字典维护…）
 *
 * ★ 这里只决定「界面给不给看/能不能点」；真正的拦截在 mock 层
 *   （guardMsg 判角色与归属、scopeFilter 判数据范围、saveStaff/saveDict 判部门）。
 */

import { QUOTE_REVIEWER_ROLE } from './mock/constants.js'

const MARKET = ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF']
const REPORT_ROLES = ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'BOSS']
const SALES_REPORT_ROLES = ['SUPER_ADMIN', 'SALES_DIRECTOR', 'BOSS']
const QUOTE_VIEW_ROLES = ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT', 'BIZ_MANAGER']
const APPROVAL_QUOTE_VIEW_ROLES = [...QUOTE_VIEW_ROLES, QUOTE_REVIEWER_ROLE]
const DEPT_ADMIN = ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR']

/** 模块 → 可见角色 */
export const MODULE_ROLES = {
  workbench: null, // null = 全部角色
  /* 线索管理：除管理层外都能进（管理层只看汇总报表）。
     商务与工程师看到的是「本人承接/名下」的线索（scopeFilter 已裁剪），
     给入口是为了让他们能打开自己那条的档案。 */
  lead: ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER', 'ENGINEER', 'ASSISTANT'],
  /* 客户：所有能建线索的角色都要能看到 —— 登记线索时就要查「这个客户有没有档案、归属谁」，
     看不到就没法判重。管理层（BOSS）只做汇总，不进。 */
  customer: ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER', 'ENGINEER', 'ASSISTANT'],
  /* 报价配置（费率矩阵 / 维修报价代码）：只有销售侧需要。
     销售必须能看——报价前要确认当前费率；改的权限留给负责人与超管（见 CAP_ROLES）。
     市场部与商务、工程师不进：他们不定价。 */
  quoteConfig: ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  /* 分配台给市场部与销售负责人；销售与助理只用「我的线索」 */
  assign: ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  /* 客户档案：**所有能建线索的角色都必须能看到** —— 登记线索时就要查「这个客户有没有档案、
     归属谁」，看不到就没法判重。所以它挂在线索管理模块下（见 TAB_ROLES['lead.customers']）。
     注意 opportunity 模块不含 MARKET_STAFF，不能把客户页签放那儿。
     这里没有 customer 模块：客户档案不是独立模块，是线索管理的一个页签 +
     一条详情路由（/customer/:code，meta.moduleKey = lead）。 */
  /* 商机：销售侧 + 商务（看合同金额）。管理层按文档只看汇总报表，不给明细 */
  /* 助理要能进：报价单是助理在录（建单、录明细、整理附件），
     但不给他赢单/丢单这类动作 —— 那些由 CAP_ROLES 控制，跟模块可见性是两件事。
     只给入口，不等于给权限。 */
  quotes: APPROVAL_QUOTE_VIEW_ROLES,
  opportunity: ['SUPER_ADMIN', 'SALES', 'SALES_DIRECTOR', 'BIZ_MANAGER', 'ASSISTANT'],
  /* 报表：市场部负责人看渠道与处理进度，销售负责人看团队转化，管理层看经营指标 */
  report: REPORT_ROLES,
  salesReport: SALES_REPORT_ROLES,
  activity: MARKET,
  marketSettings: [...MARKET, 'SALES_DIRECTOR'],
  settings: [...DEPT_ADMIN, 'MARKET_STAFF'],
}

const QUOTE_REPORT_ROLES = REPORT_ROLES.filter(role => QUOTE_VIEW_ROLES.includes(role))

/** 页签 → 可见角色（未列出的页签继承模块权限） */
export const TAB_ROLES = {
  'workbench.approvals': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT', 'BIZ_MANAGER', QUOTE_REVIEWER_ROLE],
  'salesReport.quote': QUOTE_REPORT_ROLES,
  'lead.create': MARKET,
  'lead.import': MARKET,
  /* 分配台：市场部负责人保留只读可见（他要看自己渠道线索的处理进度），
     但分配动作已按 V1 反馈第 2 条收归销售侧，见 CAP_ROLES['lead.assign'] */
  'assign.desk': DEPT_ADMIN,
  'assign.my': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  /* 账号：二级管理员管本部门账号，所以部门负责人也能进（数据范围由 mock 层限制） */
  'settings.staff': DEPT_ADMIN,
  /* 进线接入属渠道接入，市场部负责人可配 */
  'marketSettings.inbound': ['SUPER_ADMIN', 'MARKET_ADMIN'],
  /* 客户档案：宿主模块是「线索管理」（MARKET_STAFF 无 opportunity 权限，
     放商机模块会让建档的人自己看不到客户档案）。
     ★ 键就是 menu.js 里页签的完整 key：'customer.list'（带模块前缀的写法）。
       canTab 拼出来的 'lead.customer.list' 查不到，会回落到「原样键」查找（见 canTab），
       所以这里必须写 customer.list，写成 lead.customers 之类的组合永远匹配不上，
       然后静默退化成「继承 lead 模块权限」——表现为商务/工程师也能看到客户页签却点进去 403。 */
  'customer.list': ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
}

/** 按钮能力 → 允许角色 */
export const CAP_ROLES = {
  'lead.create': MARKET,
  'lead.import': MARKET,
  'lead.export': ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF', 'SALES_DIRECTOR'],
  /* 分配动作收归销售侧（V1 反馈第 2 条：分配不应由市场部做） */
  'lead.assign': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  'activity.write': MARKET,
  /* 流程规则与时限：管理员级（超管、部门负责人） */
  'config.write': DEPT_ADMIN,
  /* 账号：超管管全部；部门负责人管本部门（mock 层再判部门与角色上限） */
  'staff.write': DEPT_ADMIN,
  /* 字典：市场部维护来源；其余字典（行业/关闭原因/客户类型）仅超管 */
  'dict.source': MARKET,
  'dict.other': ['SUPER_ADMIN'],
  'inbound.write': ['SUPER_ADMIN', 'MARKET_ADMIN'],
  /* 客户档案按钮级能力。建档给市场部（线索是他们录的），
     改资料只给负责人级（客户名称/信用代码是合同口径，随手改会出事），
     作废与转交只给管理员与销售负责人（涉及业绩归属）。 */
  'customer.view': ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  'customer.create': ['SUPER_ADMIN', 'MARKET_ADMIN', 'MARKET_STAFF'],
  'customer.edit': ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR'],
  'customer.invalidate': ['SUPER_ADMIN', 'MARKET_ADMIN'],
  'customer.transfer': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  /* 报价单（商机与报价 → 报价单）。
     · 看得见的人里含市场部负责人、助理 —— 他们要能查已报价情况，但不能改价。
     · 改/建只给销售侧（含助理代录，录入不改价：折扣系数在行上，改价等于改钱）。
     · 发出与删除只给销售与负责人：发出=对外承诺，删单=毁凭证。 */
  /* 商务也要能看：合同金额本来就是商务盯的口径，而报价是它的上游 ——
     打开商机只看到「有没有合同」却看不到「报过几次价、报了多少钱」，等于把因果截断。
     只给 view，不给任何写能力。 */
  'quote.view': APPROVAL_QUOTE_VIEW_ROLES,
  'quote.repair.view': QUOTE_VIEW_ROLES,
  'quote.report': QUOTE_REPORT_ROLES,
  'quote.create': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT', 'BIZ_MANAGER'],
  'quote.edit': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT', 'BIZ_MANAGER'],
  'quote.revise': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  'quote.issue': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  'quote.delete': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  /* 客户反馈三件事（接受 / 拒绝 / 转合同）一起给：都是「把客户答复落到单子上」，
     拆成三个键只会让页面各判一次、迟早判漏。转合同在状态机上只有 ACCEPTED 能进。 */
  'quote.accept': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  'quote.reject': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  'quote.contract': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  /* 作废凭证：只给负责人级（销售自己单据能删草稿，但已发出的单不许自己作废） */
  'quote.void': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  /* 改折扣（coefficient ≠ 100）：助理能建单录明细，但只能按原价——
     否则他能造一张低价单让销售发出，钱从折扣口子漏出去。 */
  'quote.price': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER'],
  /* 维护报价配置（费率矩阵 / 维修报价代码）。按本文件顶部 MODULE_ROLES.quoteConfig 的口径：
     销售要能**看**当前费率（报价前确认），**改**只给负责人与超管 —— 改一格费率会改变后续
     所有报价的金额，这是定价权，不该与录单权同级。 */
  'quote.cost.view': ['SUPER_ADMIN', 'BIZ_MANAGER', 'SALES_DIRECTOR', QUOTE_REVIEWER_ROLE],
  'quote.approval.all': ['SUPER_ADMIN'],
  'quote.approval.review': ['SUPER_ADMIN', 'SALES_DIRECTOR', QUOTE_REVIEWER_ROLE],
  'quote.config': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  'quote.model.delete': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  'quote.repair.delete': ['SUPER_ADMIN', 'SALES_DIRECTOR'],
  /* 商机的三个写动作：只给销售侧。
     商务（BIZ_MANAGER）能读商机（看合同口径的上游），但**不能推进阶段/赢单/丢单** ——
     商务管合同与回款，销售阶段是销售的事实，让商务替他推进等于把过程与结果混成一个人。
     助理可代录报价，且可确认本人创建项目的完成情况。 */
  'opportunity.grantQuote': ['SUPER_ADMIN'],
  'opportunity.create': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  'opportunity.edit': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  'opportunity.finance': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'BIZ_MANAGER'],
  'opportunity.repairOrders': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'BIZ_MANAGER', 'ASSISTANT'],
  'opportunity.complete': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'],
  'opportunity.stage': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  'opportunity.win': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
  'opportunity.lose': ['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES'],
}

const inList = (list, role) => !list || list.indexOf(role) >= 0

/** 该角色能不能看到某个模块 */
export const canModule = (role, key) => inList(MODULE_ROLES[key], role)

/** 该角色能不能看到某个页签
 *
 * 两种键都支持：
 *   · `${模块}.${页签}`（如 lead.create）—— 常规写法
 *   · 页签的完整 key 本身（如 customer.list）—— 页签 key 自带模块前缀,
 *     语义上要独立于宿主模块授权时用（客户档案挂在 lead 下，但可见角色按「客户」这件事定）。
 * 不查原样键的话，TAB_ROLES 里写了 customer.list 也永远匹配不上，
 * 会静默退化成「继承模块权限」——这类 fail-open 最难发现。
 */
export const canTab = (role, moduleKey, tabKey) => {
  const own = TAB_ROLES[`${moduleKey}.${tabKey}`]
  if (own) return inList(own, role)
  const literal = TAB_ROLES[tabKey]
  if (literal) return inList(literal, role)
  return canModule(role, moduleKey)
}

/** 该角色有没有某个按钮能力 */
export const canCap = (role, cap) => inList(CAP_ROLES[cap], role)

/** 字典类型 → 该角色能不能维护（来源类给市场部，其余只给超管） */
export const canEditDict = (role, dictType) => {
  const t = String(dictType || '').toUpperCase()
  const isSource = t.indexOf('SOURCE') === 0
  return isSource ? canCap(role, 'dict.source') : canCap(role, 'dict.other')
}

/* 谁能改线索档案字段
 *
 * 为什么需要这条单独判定：字段编辑不是「某个按钮的开关」，而是「这条数据归不归你」——
 * 登录了市场部角色不等于能改别人录的线索。规则对齐文档 5.9 的数据范围：
 *   系统管理员   全部
 *   市场部负责人 本部门录入的（他管授权范围内的线索）
 *   市场部人员   本人录入的
 *   其他人       仅当本人是这条线索的「补全责任人」（缺项登记指派给他，他必须能补）
 * 销售只通过「写跟进」更新需求与结果，不改档案字段，所以不在名单里。
 *
 * staff 传 STAFF 数组（前端用 enums.staff），用于反查录入人所属部门。
 */
export function canEditLead(role, lead, meId, staff) {
  if (!lead || !meId) return false
  if (role === 'SUPER_ADMIN') return true
  if (Number(lead.incomplete_owner_id) === Number(meId)) return true
  const creator = (staff || []).find((s) => Number(s.userId) === Number(lead.create_by))
  if (role === 'MARKET_STAFF') return Number(lead.create_by) === Number(meId)
  if (role === 'MARKET_ADMIN') {
    const me = (staff || []).find((s) => Number(s.userId) === Number(meId))
    return !!creator && !!me && creator.dept === me.dept
  }
  return false
}


/** 销售侧补全信用代码：只允许线索当前负责人补，不开放其它字段。
 *  与 canEditLead 分开，避免为了补一个信用代码把整张资料表开放给销售。 */
export function canEditLeadCredit(role, lead, meId) {
  if (!lead || !meId) return false
  if (!['SUPER_ADMIN', 'SALES_DIRECTOR', 'SALES', 'ASSISTANT'].includes(role)) return false
  return Number(lead.owner_user_id) === Number(meId)
}

/** 按角色过滤模块列表，顺序不变 */
export const filterModules = (modules, role) => modules.filter((m) => canModule(role, m.key))

/** 按角色过滤某模块的页签 */
export const filterTabs = (moduleKey, tabs, role) => tabs.filter((t) => canTab(role, moduleKey, t.key))
