/* 菜单 = 范围的唯一事实来源。
 *
 * 结构只有两层，但没有二级菜单：
 *   侧边栏 → 6 个模块 → 模块页内用 tab 切换子功能
 * 详情页（线索档案 / 商机详情）不在菜单里，从列表点进去。
 *
 * 为什么这么分：子功能之间是「同一件事的不同视角」（线索池 vs 登记、四个报表），
 * 用 tab 切比在侧栏铺 17 项更省心；而详情页是「某一条数据的下钻」，必须独立路由，
 * 否则刷新、分享、后退都不成立。
 *
 * ★ tabs 的 key 同时用作 URL query（?tab=xxx），刷新后能停在同一个 tab。
 */

export const MODULES = [
  {
    key: 'workbench',
    group: 'plain',
    title: '工作台',
    icon: 'HomeFilled',
    desc: '今日待办与关键指标概览',
    /* 工作台用「上午好，某某」做页头，比模块标题更有温度；
       由页面自己渲染，ModuleShell 不再叠加一层标题 */
    ownHead: true,
    tabs: [{ key: 'home', label: '工作台', view: 'Workbench' }, { key:'approvals', label:'审批进度', view:'ApprovalProgress' }],
  },
  {
    key: 'lead',
    group: 'market',
    title: '线索管理',
    icon: 'Document',
    desc: '线索登记、查重与来源归因',
    tabs: [
      { key: 'pool', label: '线索池', view: 'LeadPool' },
      { key: 'import', label: '批量导入', view: 'LeadImport', phase: 'P1' },
    ],
  },
  {
    key: 'customer',
    group: 'market',
    /* 客户档案从「线索管理」的页签提成一级菜单。
       原因是位置问题不是结构问题：客户有独立编码、归属、作废/恢复，已被当成实体在管，
       塞在线索页签里第三个位置，演示时没人会想到去那里找。
       注意这不改变「主数据在 MES」——这里只是入口，字段仍由 MES 接口给。 */
    title: '客户',
    icon: 'User',
    desc: '客户档案、归属与作废',
    tabs: [{ key: 'list', label: '客户档案', view: 'CustomerList' }],
  },
  {
    key: 'assign',
    group: 'sales',
    title: '分配与跟进',
    icon: 'Share',
    desc: '按区域 / 行业 / 客户类型派单，销售接收与跟进',
    tabs: [
      { key: 'desk', label: '分配工作台', view: 'AssignDesk' },
      { key: 'my', label: '我的线索', view: 'MyLead' },
    ],
  },
  {
    /* key 同时是路由前缀：模块路径 = /opportunity，与详情 /opportunity/:id 保持一致。
       曾经用 'opp' 导致 /opportunity 落到 catch-all 被重定向回线索池。 */
    key: 'opportunity',
    group: 'sales',
    title: '商机', ownHead: true,
    icon: 'TrendCharts',
    desc: '商机阶段推进与跟进',
    tabs: [{ key: 'list', label: '商机列表', view: 'OpportunityList' }],
  },
  {
    key: 'quotes', group: 'sales', title: '报价单', icon: 'Document',
    desc: '服务报价单、客户反馈与报价预览', ownHead: true,
    tabs: [{ key: 'list', label: '报价单列表', view: 'QuoteList' }],
  },
  {
    /* 报价的配置中心：费率矩阵与维修报价代码是「定价格」的地方，
       与系统配置里的字典/账号不是一类事（一个改业务规则，一个改系统参数），
       所以独立成一级菜单；两项共用一个模块两个页签。 */
    key: 'quoteConfig',
    group: 'sales',
    title: '报价配置',
    icon: 'PriceTag',
    desc: '维保费率矩阵与维修报价代码，报价单取价的依据',
    tabs: [
      /* 两页已从占位转成真页面（数据层由 quote-config 那批接口支撑）：
         改价是「追加版本」，停用不删行，这两条语义都写在页面里。 */
      { key: 'rate', label: '维保费率矩阵', view: 'QuoteRateMatrix' },
      { key: 'repair', label: '维修报价代码', view: 'QuoteRepairCode' },
      { key: 'policy', label: '倍率与折扣策略', view: 'QuotePolicy' },
      { key: 'settings', label: '基础设置', view: 'QuoteSettings' },
    ],
  },
  {
    key: 'salesReport',
    group: 'sales',
    title: '业务报表',
    icon: 'DataLine',
    desc: '商机与报价统计',
    tabs: [
      { key: 'opportunity', label: '商机分析', view: 'ReportOpportunity' },
      { key: 'quote', label: '报价分析', view: 'ReportQuote' },
    ],
  },
  {
    key: 'activity',
    group: 'market',
    title: '市场活动',
    icon: 'Flag',
    desc: '活动的建立与线索归因，支撑渠道报表的活动维度',
    tabs: [{ key: 'list', label: '活动管理', view: 'ActivityList' }],
  },
  {
    key: 'report',
    group: 'market',
    title: '市场分析',
    icon: 'DataLine',
    desc: '线索、渠道、跟进与转化漏斗',
    tabs: [
      { key: 'overview', label: '市场线索总览', view: 'Dashboard' },
      { key: 'channel', label: '渠道贡献', view: 'ReportChannel' },
      { key: 'follow', label: '销售跟进分析', view: 'ReportFollow' },
      { key: 'funnel', label: '转化漏斗', view: 'ReportFunnel' },
    ],
  },
  {
    key: 'marketSettings',
    group: 'market',
    title: '线索与渠道设置',
    icon: 'Setting',
    desc: '线索字典、时限规则与进线接入',
    tabs: [
      { key: 'dict', label: '字典与规则', view: 'Settings' },
      { key: 'inbound', label: '进线接入', view: 'InboundConfig', phase: 'P1' },
    ],
  },
  {
    key: 'settings',
    group: 'system',
    title: '系统配置',
    icon: 'Setting',
    desc: '账号、角色与操作日志',
    tabs: [
      { key: 'staff', label: '账号与角色', view: 'StaffManage' },
      { key: 'oplog', label: '操作日志', view: 'OpLogList', phase: 'P1' },
    ],
  },
]

/** 模块索引：key → module */
export const MODULE_MAP = Object.fromEntries(MODULES.map((m) => [m.key, m]))

/**
 * 详情路由：不在侧栏、不在 tab 里，只为「某条数据」服务。
 * path 用 /:id 收尾，且必须排在模块路由之后注册。
 */
export const DETAIL_ROUTES = [
  { key: 'lead-detail', path: '/lead/:id', view: 'LeadDetail', title: '线索档案', moduleKey: 'lead', tab: 'pool' },
  { key: 'opp-detail', path: '/opportunity/:id', view: 'OpportunityDetail', title: '商机详情', moduleKey: 'opportunity', tab: 'list' },
  /* 报价单独立入口；新建与编辑共用 /quote/:id，修订引用用 主单号~vN 定位。 */
  { key: 'quote-detail', path: '/quote/:id', view: 'QuoteEdit', title: '报价单', moduleKey: 'quotes', tab: 'list' },
  /* 客户交付件的预览/打印版：和编辑页同一个单据，两条独立路由
     （/quote/:id 只有两段，匹配不到这个三段路径，注册顺序无所谓）。 */
  { key: 'quote-preview', path: '/quote/:id/preview', view: 'QuotePreview', title: '报价单预览', moduleKey: 'quotes', tab: 'list' },
  /* 客户档案的宿主模块是「客户」。路径里放客户编码而不是 MES 内部 id，
     URL 能直接看出是哪家客户，分享给同事也认得出；
     参数名仍叫 :id —— App.vue 的面包屑靠 route.params.id 判断「这是详情页」。 */
  { key: 'customer-detail', path: '/customer/:id', view: 'CustomerDetail', title: '客户档案', moduleKey: 'customer', tab: 'list' },
]

/** 模块首页路径 */
export const modulePath = (key, tab) => {
  const m = MODULE_MAP[key]
  if (!m) return '/lead'
  const t = tab || (m.tabs[0] && m.tabs[0].key)
  return t && m.tabs.length > 1 ? `/${key === 'lead' ? 'lead' : key}?tab=${t}` : `/${key === 'lead' ? 'lead' : key}`
}

/** 每个模块的落地路径（不带 tab，由模块页自己决定默认 tab） */
export const moduleBasePath = (key) => `/${key}`

export const DEFAULT_MODULE = 'workbench'
export const DEFAULT_PATH = '/workbench'

/** 全部可路由项（模块 + 详情），供 router 生成 */
export const ROUTE_ITEMS = [
  ...MODULES.map((m) => ({ key: m.key, path: `/${m.key}`, module: m, detail: false })),
  ...DETAIL_ROUTES.map((d) => ({ key: d.key, path: d.path, detail: d, isDetail: true })),
]
