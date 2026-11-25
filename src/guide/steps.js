/* 操作指引 —— 按「全流程主线」+「按角色」两条线组织。
 *
 * 为什么两条线都要有：
 *   新同事需要先知道「一条线索从进来到成交到底怎么走」，这是主线；
 *   老同事只关心「我这个岗位每天点哪里」，这是角色分支。
 *   只给角色分支，新人拼不出全局；只给主线，老同事要跳过一半无关步骤。
 *
 * 每一步的字段：
 *   route     到达该步骤前要跳到哪（可省，省略则停留当前页）
 *   target    要高亮的元素，取 data-guide 的值；找不到时降级为居中气泡
 *   placement 气泡位置 top / bottom / right / center
 *   title     这一步做什么
 *   desc      为什么做、做完会怎样
 *   op        可选：需要在页面上做的具体动作（写成可执行的短句）
 */

/* ============================================================
 * 一、主线 A：一条线索走完全程（从进线到成交转客户）
 * ============================================================ */
const CLOSURE = {
  key: 'CLOSURE',
  roleName: '完整业务闭环',
  who: '任意角色',
  summary: '从线索登记、销售跟进到商机签约与客户建档',
  steps: [
    {
      route: { path: '/workbench' },
      target: 'todos',
      placement: 'right',
      title: '① 先看今天该做什么',
      desc: '工作台按你的部门角色显示不同面板。市场与销售看「待跟进 / 今日待联系 / 本周新增 / 成交数」，管理层看经营报表。待办每条都能点进去直接处理，不是只做展示。',
    },
    {
      route: { path: '/lead', query: { tab: 'create' } },
      target: 'create-form',
      placement: 'bottom',
      title: '② 登记线索：必填 7 项',
      desc: '7 项必填带红色星号：联系人、联系方式（先选电话/邮箱/微信，再填值）、来源渠道、获取时间、行业、区域、需求描述。客户/公司名称不强制——一线常常先拿到联系人和电话，名称后面才补得出来。',
      op: '缺项也能保存，但系统会要求指定补全责任人，补全时限选填，线索进入「待补全」。',
    },
    {
      target: 'create-extra',
      placement: 'bottom',
      title: '③ 必填之外的补充信息',
      desc: '除必填项外，还可填设备类型、客户规模、需求紧迫度、预计采购时间、统一社会信用代码、微信号、接待单号。这些用于后续分层跟进，登记时不强制。',
      op: '填完点「保存」，资料齐全的线索直接进「待分配」，由销售负责人派单。',
    },
    {
      target: 'create-submit',
      placement: 'top',
      title: '④ 保存时自动查重',
      desc: '按统一社会信用代码、企业名称、联系人手机、邮箱、以及已存在的客户与商机记录五个维度查重。命中时列出已有记录的负责人、状态和最近跟进时间，由人来判断是否继续。',
      op: '同一客户因不同活动多次触达是正常业务：继续保存即可，来源记录各自保留。',
    },
    {
      route: { path: '/lead', query: { tab: 'import' } },
      target: 'tabbtn-import',
      placement: 'bottom',
      title: '⑤ 批量导入：展会名单一次进系统',
      desc: '下载标准模板，填完上传，系统逐行校验：必填缺失、联系方式全空、字典值不识别、日期格式错都会精确到行号告诉你。只导入通过校验的行，并生成批次记录。',
      op: '导入完成后可在本页下方查看历史批次，或到「系统配置 → 操作日志」按「批量导入」筛。',
    },
    {
      route: { path: '/lead', query: { tab: 'pool' } },
      target: 'pool-toolbar',
      placement: 'bottom',
      title: '⑥ 线索池工具栏',
      desc: '新增登记、批量导入、按当前筛选导出 Excel、导入 1.0 存量数据。导出的是当前筛选条件下的全部行，不是当前页 10 条。',
      op: '点「导出」可直接拿到 Excel，列含来源、活动、负责人、跟进时间、关闭原因等 22 列。',
    },
    {
      target: 'pool-filter',
      placement: 'bottom',
      title: '⑦ 线索池：多维筛选 + 列设置',
      desc: '可按状态、一级/二级来源、行业、区域、客户类型、商机判断、负责人、首跟超期、关键词、获取时间区间组合筛选。右上角「列设置」可勾选额外的 8 个列。',
      op: '列表行内直接能「档案 / 分配 / 关闭」，不用先进详情。',
    },
    {
      route: { path: '/assign' },
      target: 'assign-filters',
      placement: 'bottom',
      title: '⑧ 分配：按区域 / 行业 / 客户类型',
      desc: '三个维度各自独立筛选，可以只看「广东省 + AI 算力中心 + 存量客户」这一批。「已等待」按录入时间算，超过接收时限会标红。',
      op: '也可以先把线索派给「销售助理」做首轮电话核实，核实完由助理指派给具体销售。',
    },
    {
      target: 'assign-table',
      placement: 'bottom',
      title: '⑨ 批量分配',
      desc: '勾选多条后点「批量分配」一次派给同一个销售。分配后线索进「待接收」，首跟时限从分配时刻起算，同时会给接收人推一条站内消息。',
      op: '一条失败不影响其余，结果会汇总成「成功 n 条 / 失败 m 条 + 原因」。分配时间、分配人、接收人都写进分配链，在线索档案可查。',
    },
    {
      route: { path: '/assign', query: { tab: 'my' } },
      target: 'my-tabs',
      placement: 'bottom',
      title: '⑩ 销售侧：待接收 / 跟进中 / 暂缓',
      desc: '三个页签对应三种状态。待接收的线索要先点「接收」才开始算跟进时限；不想接可以「退回」（必须写原因），也可以「申请重新分配」由市场部换人。',
      op: '退回后线索回待分配池；申请重新分配会同时通知市场部负责人。',
    },
    {
      target: 'my-list',
      placement: 'bottom',
      title: '⑪ 写跟进：这一步决定能不能转商机',
      desc: '跟进记录含跟进时间、方式、沟通对象、沟通摘要、客户需求、跟进结果、下一步计划、下次跟进时间。',
      op: '跟进结果选「有意向」「已报价」或「已签约意向」会自动标记有效商机 —— 这是后续「转商机」按钮解锁的前提，最容易漏。',
    },
    {
      route: { path: '/lead/9105' },
      target: 'detail-basic',
      placement: 'bottom',
      title: '⑫ 打开线索档案',
      desc: '档案页是这条线索的全部历史：基本信息、跟进记录、分配链、状态流转、商机、客户。这里以 LD9105 为例。',
      op: '在列表点任意一行的「档案」都能进来；详情是独立地址，可以直接分享给别人。只能打开自己范围内的线索——看不到别人名下的不是 bug。',
    },
    {
      target: 'detail-actions',
      placement: 'bottom',
      title: '⑬ 动作按钮按状态自动置灰',
      desc: '共 18 个动作（不含返回），当前状态不该做的、或你的角色无权做的，都会置灰而不是隐藏 —— 让你知道「有这个动作、以及为什么现在不能点」。必须填原因的动作：关闭、暂缓、重启、退回、驳回、重开、申请重新分配。',
      op: '「重启跟进」填原因即可；想同时记一条沟通再填跟进，不填也不影响。',
    },
    {
      target: 'detail-status',
      placement: 'bottom',
      title: '⑭ 状态流转：谁、何时、从什么到什么',
      desc: '每次状态变化都留痕，含操作人、时间、前后状态与原因。这是「过程留痕」和「历史可查」两条业务规则的落点。',
      op: '字段级的修改（改金额、改负责人、改区域）在「系统配置 → 操作日志」里按「字段修改」筛。',
    },
    {
      target: 'detail-opp',
      placement: 'bottom',
      title: '⑮ 转商机 / 关联已有商机',
      desc: '线索必须「已标记有效商机 + 跟进中」才能转商机。如果这个客户已经有一笔在谈商机，用「关联已有商机」直接挂过去，不重复建。',
      op: '转商机后先生成待完善的商机草稿；补齐项目、客户、型号与数量、预计金额与签约月周等字段后正式保存。',
    },
    {
      route: { path: '/opportunity' },
      target: 'opp-stats',
      placement: 'bottom',
      title: '⑯ 商机统计：数量 / 预计金额 / 实际签约',
      desc: '列表展示正式商机、进行中、已签约、未签预计金额和实际签约金额。完整看板在「业务报表 → 商机分析」，草稿不计正式预测。',
    },
    {
      target: 'opp-table',
      placement: 'bottom',
      title: '⑰ 商机列表与合同信息',
      desc: '正式商机从10%开始，首次保存报价自动到30%，登记签约自动到50%。交付80%及验收完成100%由有权限的人推进。',
      op: '点「登记签约」，选择当前已接受的报价并填写签约日期，系统自动带出金额并锁定修订。丢单另行填写原因并确认。',
    },
    {
      route: { path: '/opportunity/9203' },
      target: 'oppd-info',
      placement: 'bottom',
      title: '⑱ 登记签约：锁定金额与报价修订',
      desc: '登记签约记录实际金额、合同/订单号及日期，来源线索回写为已完成；签约不会覆盖原预计金额。后续仍可推进交付、验收与登记款票。',
      op: '赢单不等于转客户 —— 客户档案要单独办理。',
    },
    {
      route: { path: '/lead', query: { tab: 'pool', status: 'COMPLETED' } },
      target: 'pool-table',
      placement: 'bottom',
      title: '⑲ 赢单后办理客户建档',
      desc: '把状态筛成「已完成」，打开赢单那条线索的档案，点「转客户」。只有「已完成」且商机是赢单的线索能转，转客户时按信用代码查重，商务承接人不强制填写。',
      op: '同一客户第二次成交会归并到已有客户档案，不重复建档；两条线索的来源记录各自保留，渠道贡献仍按触达次数算。',
    },
  ],
}

/* ============================================================
 * 二、主线 B：配置、报表、提醒与留痕
 * ============================================================ */
const FEATURES = {
  key: 'FEATURES',
  roleName: '配置与报表',
  who: '管理员 / 管理岗',
  summary: '六维报表、八类提醒、操作日志、字典与账号',
  steps: [
    {
      route: { path: '/report', query: { tab: 'overview' } },
      target: 'report-filter',
      placement: 'bottom',
      title: '① 四张报表共用一套六维筛选',
      desc: '统计区间、一级来源、关联活动、行业、区域、责任人，所有报表口径一致，避免「同一个问题看出两个答案」。',
      op: '筛选后指标、图表、明细同步收窄。',
    },
    {
      target: 'tabbtn-overview',
      placement: 'bottom',
      title: '② 报表一：市场线索总览',
      desc: '线索总量、新增、待处理、已分配、已完成、有效商机六个指标，配来源 TOP 与 9 态分布。待处理 + 已分配 + 已完成 恒等于总量，对不上说明有状态没归类。',
    },
    {
      target: 'tabbtn-channel',
      placement: 'bottom',
      title: '③ 报表二：渠道贡献',
      desc: '按一级来源横向比线索量、有效线索、有效率、商机数、转化率，可下钻二级来源与具体活动。用来决定渠道预算怎么分。',
    },
    {
      target: 'tabbtn-follow',
      placement: 'bottom',
      title: '④ 报表三：销售跟进分析',
      desc: '按人比接收数、接收率、首跟及时率、超期数，下方还有跟进结果分布（有意向 / 有效沟通 / 稍后联系…）。',
    },
    {
      target: 'tabbtn-funnel',
      placement: 'bottom',
      title: '⑤ 报表四：转化漏斗',
      desc: '登记 → 已分配 → 销售跟进 → 有效商机 → 正式商机，五个阶段严格嵌套（后一阶段是前一阶段子集），每段有转化率与流失原因。',
    },
    {
      route: { path: '/settings', query: { tab: 'dict' } },
      target: 'dict-table',
      placement: 'bottom',
      title: '⑥ 字典：来源 / 行业 / 关闭原因 / 客户类型',
      desc: '来源分一级与二级两级维护，行业、关闭原因、客户类型各自独立。删除一律是「停用」不是物理删除 —— 否则历史线索里的编码会解析成空白。',
      op: '同一编码再次保存即可恢复启用。',
    },
    {
      target: 'cfg-rules',
      placement: 'bottom',
      title: '⑦ 时限与提醒规则：全部可配',
      desc: '接收时限、首跟时限、自动暂缓天数，加上各类提醒的逐项开关、升级提醒阈值、提醒方式（站内 / 邮件 / 飞书）。',
      op: '关掉某类提醒后，消息中心不再生成该类型；时限改动只影响之后派出的线索，历史不回溯。',
    },
    {
      route: { path: '/settings', query: { tab: 'oplog' } },
      target: 'oplog-filter',
      placement: 'bottom',
      title: '⑧ 操作日志：四类留痕合一',
      desc: '状态流转、分配流转、字段修改、批量导入合成一条时间线，可按类型、操作人、时间、关键词筛。排查问题时按线索维度看，比按类型翻更接近真实场景。',
    },
    {
      target: 'topbar-bell',
      placement: 'bottom',
      title: '⑧ 消息中心：八类提醒的落点',
      desc: '待补全、待分配、未及时接收、首跟超期、跟进到期、长期无更新、退回/重新分配、转商机或关闭结果。未读数显示在铃铛角标上，点消息直接跳对应线索。',
      op: '逾期类提醒在打开消息中心时结算一次，不依赖后台定时任务。',
    },
    {
      route: { path: '/settings', query: { tab: 'staff' } },
      target: 'staff-table',
      placement: 'bottom',
      title: '⑨ 账号与角色：三级权限',
      desc: '列表里有「管理级别」列：一级超管看全系统；二级管理员（市场部负责人、销售负责人）看本部门；普通员工只看自己名下。',
    },
    {
      target: 'staff-add',
      placement: 'right',
      title: '⑩ 新增与停用账号',
      desc: '新增、编辑、停用都在这里。停用而非删除 —— 历史线索的负责人姓名、分配链、操作日志仍要能解析出这个人。',
      op: '只有系统管理员能看到这个按钮；其他角色进来是只读列表。',
    },
    {
      target: 'tabbtn-inbound',
      placement: 'bottom',
      title: '⑪ 进线接入',
      desc: '官网表单、微信公众号、400 来电三个渠道的接入配置，含接入方式、字段映射、默认来源与启停开关。',
      op: '开启后由渠道自动建线索，接入时会自动记录呼叫时间与订单号。',
    },
  ],
}

/* ============================================================
 * 三、按角色
 * ============================================================ */
export const ROLE_GUIDES = [
  {
    key: 'MARKET_STAFF',
    roleName: '市场部人员',
    who: '郝丹雪',
    summary: '录线索、补信息、盯自己被驳回的',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'todos',
        placement: 'right',
        title: '先看「待我处理」',
        desc: '只会出现与你有关的待办：待补全、被驳回的线索。别人名下的不会打扰你。',
      },
      {
        route: { path: '/lead', query: { tab: 'create' } },
        target: 'create-form',
        placement: 'bottom',
        title: '登记新线索',
        desc: '7 项必填齐全直接进待分配；缺项也能存，但必须指定补全责任人（时限改为选填）。',
        op: '必填项带红星；缺项保存时至少要指定补全责任人，别把线索长期留在自己手上。',
      },
      {
        target: 'create-submit',
        placement: 'top',
        title: '查重只看提示，不影响保存',
        desc: '同一个客户从不同活动进来是正常的，来源记录会各自保留，方便后续算渠道贡献。',
      },
      {
        route: { path: '/lead', query: { tab: 'pool' } },
        target: 'pool-filter',
        placement: 'bottom',
        title: '线索池里只能看到自己录的',
        desc: '状态列能看出每条卡在哪一步：待补全、待分配、待接收、跟进中、暂缓、已完成、无效关闭。',
      },
      {
        target: 'tabbtn-import',
        placement: 'bottom',
        title: '批量导入',
        desc: '展会、活动拿到名单时用这个：先下模板，填完上传，系统逐行校验并告诉你哪几行有问题。',
      },
      {
        /* 审核环节已删除，「待我审核」页签不复存在；
           这里指向「线索池 + 待补全」，看的是自己登记的缺项线索。 */
        route: { path: '/lead', query: { tab: 'pool', status: 'INCOMPLETE' } },
        target: 'pool-filter',
        placement: 'bottom',
        title: '自己登记的缺项线索在「待补全」里',
        desc: '筛「待补全」就是你要补的那批；补全保存后自动提交并进入待分配，不用再手动点一次。',
      },
    ],
  },
  {
    key: 'MARKET_ADMIN',
    roleName: '市场部负责人',
    who: '贝佳俊',
    summary: '盯处理进度、看渠道效果',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'todos',
        placement: 'right',
        title: '待办就是你的工作清单',
        desc: '待补全、待分配积压、首跟超期——每条都能点进去处理；分配动作现在归销售负责人。',
      },
      {
        route: { path: '/assign' },
        target: 'assign-filters',
        placement: 'bottom',
        title: '分配台：只读盯进度',
        desc: '审核环节已按反馈删除，分配动作也收归销售负责人。这个页面现在用来盯渠道线索的处理进度：哪些还没派出去、派了多久没接收。',
        op: '你能看到全部待分配与在跟线索，但「分配」按钮不可用——需要催办时找销售负责人。',
      },
      {
        route: { path: '/assign' },
        target: 'assign-filters',
        placement: 'bottom',
        title: '分配工作台：三个维度独立筛',
        desc: '区域、行业、客户类型各自筛选，可以只看某一类。已等待超过接收时限的会标红。',
      },
      {
        target: 'assign-table',
        placement: 'bottom',
        title: '批量分配 / 派给助理',
        desc: '勾选多条一次派给同一个销售；也可以先派给销售助理做电话核实，核实完由助理指派给销售。',
      },
      {
        route: { path: '/report', query: { tab: 'channel' } },
        target: 'tabbtn-channel',
        placement: 'bottom',
        title: '看渠道产出',
        desc: '哪条渠道线索多、有效率低，一眼能看出来，用来决定明年的预算怎么分。',
      },
      {
        route: { path: '/report', query: { tab: 'follow' } },
        target: 'tabbtn-follow',
        placement: 'bottom',
        title: '看销售接得快不快',
        desc: '按人比接收率与首跟及时率。市场部在授权范围内可以看跟进进度，不用反复向销售要进展。',
      },
      {
        route: { path: '/settings', query: { tab: 'dict' } },
        target: 'dict-table',
        placement: 'bottom',
        title: '维护来源与客户类型',
        desc: '一级来源 8 类固定语义，二级来源挂在一级下；客户类型的取值域也在这里定。改动立即生效于登记页与分配台。',
      },
    ],
  },
  {
    key: 'SALES',
    roleName: '销售人员',
    who: '卢聪',
    summary: '接收线索、跟进、转商机、推到成交',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'kpi-pendingFollow',
        placement: 'bottom',
        title: '待跟进 = 今天该联系的',
        desc: '点这个卡片直接跳到对应线索，不用先找。旁边还有今日待联系与本周新增。',
      },
      {
        route: { path: '/assign', query: { tab: 'my' } },
        target: 'my-tabs',
        placement: 'bottom',
        title: '待接收的线索在这里',
        desc: '分配给你的线索要先「接收」才开始算跟进时限；不想接可以「退回」并写原因，或「申请重新分配」请市场部换人。',
        op: '三个页签分别是：待接收、跟进中、暂缓跟进。',
      },
      {
        target: 'my-list',
        placement: 'bottom',
        title: '写跟进时记录有效结果',
        desc: '跟进结果选择有意向、已报价或已签约意向，会自动形成有效商机判断；转商机还需补齐信用代码并满足当前状态。',
        op: '记得设「下次跟进时间」，到期会提醒，超期会进报表三的红区。',
      },
      {
        route: { path: '/lead/9105' },
        target: 'detail-actions',
        placement: 'bottom',
        title: '线索档案里做动作',
        desc: '动作按钮按「状态 + 你的角色」自动置灰。转交（换负责人）、暂缓（填原因）、重启（填原因，跟进可选）、关闭（填原因）；不是自己名下的线索，处置类动作直接不可点。',
      },
      {
        target: 'detail-opp',
        placement: 'bottom',
        title: '转商机 / 关联已有商机',
        desc: '客户已有一笔在谈商机就用「关联已有商机」，不重复建；否则「转商机」新建。',
      },
      {
        route: { path: '/opportunity' },
        target: 'opp-table',
        placement: 'bottom',
        title: '推进商机与登记签约',
        desc: '先完善正式商机。保存首份报价、登记签约分别自动推进报价和商务阶段，签约后手动推进交付与验收。',
      },
      {
        /* 商机详情是独立路由，不补 route 会停在列表页，锚点找不到 */
        route: { path: '/opportunity/9203' },
        target: 'oppd-info',
        placement: 'bottom',
        title: '赢单后回线索档案转客户',
        desc: '赢单只把线索写成「已完成」，客户档案要单独办理：回到来源线索档案点「转客户」，按信用代码查重建档或关联已有客户。',
      },
    ],
  },
  {
    key: 'SALES_DIRECTOR',
    roleName: '销售负责人',
    who: '袁利琴',
    summary: '盯团队跟进质量与转化，不亲自跟进单条',
    steps: [
      {
        route: { path: '/report', query: { tab: 'follow' } },
        target: 'tabbtn-follow',
        placement: 'bottom',
        title: '先看团队跟进及时率',
        desc: '按人对比接收率、首跟及时率、超期数。谁的动作慢一眼看得出来。',
      },
      {
        target: 'tabbtn-funnel',
        placement: 'bottom',
        title: '再看漏斗哪一段漏得最多',
        desc: '有效线索到销售跟进掉得厉害，问题在指派或接收；跟进到商机掉得厉害，问题在话术和方案。',
      },
      {
        route: { path: '/assign' },
        target: 'assign-table',
        placement: 'bottom',
        title: '积压的可以自己调',
        desc: '长期没人接的线索可以直接改派。也可以先看「已等待」排序，找出最久没动的。',
      },
      {
        route: { path: '/opportunity' },
        target: 'opp-stats',
        placement: 'bottom',
        title: '商机预计与实际签约金额',
        desc: '商机列表看当前数量和金额；完整分析在「业务报表 → 商机分析」，支持销售、归属、类别、预计签约月周和六个维度 TAB。',
      },
    ],
  },
  {
    key: 'BIZ_MANAGER',
    roleName: '商务',
    who: '刘文杰',
    summary: '承接已成交客户，负责合同、回款、续约',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'nav-workbench',
        placement: 'right',
        title: '商务面板说明',
        desc: '商机详情可手工登记累计回款、开票和预计回款日期；真实合同、银行流水和续约系统尚未接入。可以通过下方步骤核对当前经营记录。',
      },
      {
        route: { path: '/lead', query: { tab: 'pool', status: 'COMPLETED' } },
        target: 'pool-filter',
        placement: 'bottom',
        title: '从「已完成」筛出待承接客户',
        desc: '已完成的线索里，商机赢单的才能转客户。打开档案可核对客户编码、订单号和来源记录。',
      },
      {
        route: { path: '/opportunity' },
        target: 'opp-table',
        placement: 'bottom',
        title: '看合同金额与订单号',
        desc: '赢单商机上有合同金额、订单号、签约日期，可作为后续合同台账的对接凭据。',
      },
      {
        target: 'opp-stats',
        placement: 'bottom',
        title: '核对实际签约金额',
        desc: '商机统计的「合同金额」只算已赢单且落定合同的，在谈金额不能拿来当已签。',
      },
      {
        route:{path:'/opportunity/9203'},target:'oppd-actions',placement:'bottom',
        title:'更新累计回款与开票',desc:'已签约商机可点「更新款票」，分别登记累计回款和开票。未回款、未开票按实际签约金额倒算；未登记与零区分，更新记录会留痕。',
      },
    ],
  },
  {
    key: 'ENGINEER',
    roleName: '工程师',
    who: '郑工',
    summary: '现场服务看客户与设备信息，工单与报告在 Case 系统',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'nav-workbench',
        placement: 'right',
        title: '工程师面板的入口在这里',
        desc: '按需求 5.10，工程师登录应看到「待处理工单、待跟进客户、待上传报告」。工单与报告数据在 Case / K2 系统，CRM 里只保留入口。',
        op: '切身份到「郑工」即可看到这个面板。',
      },
      {
        target: 'sidebar-user',
        placement: 'right',
        title: '数据范围：只看本人名下',
        desc: '按 5.9 的三级权限，工程师属于普通员工，只能看指派给自己的业务。切换身份能直接对照不同角色的差别。',
      },
      {
        route: { path: '/lead', query: { tab: 'pool' } },
        target: 'pool-filter',
        placement: 'bottom',
        title: '本人名下客户的设备与需求',
        desc: '现场服务前需要确认：设备类型、客户规模、需求紧迫度、所在区域。这些在登记时录入，跟着线索一路带过来。',
        op: '当前种子里没有指派给工程师的客户，所以列表是空的 —— 这正是数据范围生效的表现。',
      },
    ],
  },
  {
    key: 'BOSS',
    roleName: '管理层',
    who: '王海涛',
    summary: '只看汇总，不看单条线索',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'kpi-total',
        placement: 'bottom',
        title: '你的工作台是经营报表页',
        desc: '管理层登录直接进汇总视图，不提供线索编辑入口。',
      },
      {
        route: { path: '/report', query: { tab: 'overview' } },
        target: 'report-filter',
        placement: 'bottom',
        title: '先选口径再看数',
        desc: '统计区间、来源、活动、行业、区域、责任人六维筛选。看「本月」和「本季」的转化率不能混着比。',
      },
      {
        target: 'tabbtn-overview',
        placement: 'bottom',
        title: '三个分组相加就是总量',
        desc: '待处理 + 已分配 + 已完成 恒等于线索总量。看趋势前先确认三组之和与总量一致，不一致说明有状态没归类。',
      },
      {
        target: 'tabbtn-funnel',
        placement: 'bottom',
        title: '转化漏斗看整体效率',
        desc: '从登记到正式商机每一段的转化率和流失原因都在这里。',
      },
      {
        route: { path: '/report', query: { tab: 'channel' } },
        target: 'tabbtn-channel',
        placement: 'bottom',
        title: '渠道投入产出',
        desc: '哪条渠道带来的有效线索多、转化率高，直接对应市场费用怎么分。',
      },
    ],
  },
  {
    key: 'SUPER_ADMIN',
    roleName: '系统管理员',
    who: '系统管理员',
    summary: '维护字典、时限规则、账号、查日志',
    steps: [
      {
        route: { path: '/settings', query: { tab: 'dict' } },
        target: 'dict-table',
        placement: 'bottom',
        title: '字典维护',
        desc: '来源、行业、关闭原因、客户类型都在这里维护。删字典项是「停用」不是删除，历史线索仍显示中文。',
        op: '客户类型的取值域要业务方定，系统不预置假设值。',
      },
      {
        target: 'cfg-rules',
        placement: 'bottom',
        title: '时限与提醒规则',
        desc: '接收时限、首跟时限、自动暂缓天数，各类提醒逐项开关，升级提醒阈值与提醒方式。改完立刻生效，历史不回溯。',
        op: '审核环节已按反馈删除，登记齐全的线索直接进待分配，由销售负责人派单。',
      },
      {
        route: { path: '/settings', query: { tab: 'staff' } },
        target: 'staff-table',
        placement: 'bottom',
        title: '账号与角色',
        desc: '三级权限：超管全系统、二级管理员看本部门、普通员工只看自己名下。停用账号不删除，历史记录仍能解析出姓名。',
      },
      {
        route: { path: '/settings', query: { tab: 'oplog' } },
        target: 'oplog-filter',
        placement: 'bottom',
        title: '操作日志',
        desc: '状态流转、分配、字段修改、批量导入四类合一。按线索串起来查，比按类型翻更接近排查场景。',
      },
      {
        target: 'tabbtn-inbound',
        placement: 'bottom',
        title: '进线接入',
        desc: '官网表单、公众号、400 来电的接入配置。开启后渠道数据可直接进线索池。',
      },
      {
        target: 'topbar-bell',
        placement: 'bottom',
        title: '消息中心',
        desc: '提醒规则改了之后，用这里验证某类提醒是否真的不再生成。',
      },
    ],
  },
  {
    key: 'ASSISTANT',
    roleName: '销售助理',
    who: '韩雪',
    summary: '接手销售负责人派来的线索，电话核实后再交给销售',
    steps: [
      {
        route: { path: '/workbench' },
        target: 'todos',
        placement: 'right',
        title: '派给你的核实任务',
        desc: '销售负责人把线索派给你后，这里会出现待接收提醒，铃铛也会有消息。',
      },
      {
        route: { path: '/assign', query: { tab: 'my' } },
        target: 'my-tabs',
        placement: 'bottom',
        title: '接收后打电话核实',
        desc: '接收 → 写跟进，把预算、决策人、真实需求问清楚。核实结果会作为销售跟进的起点。',
      },
      {
        target: 'my-list',
        placement: 'bottom',
        title: '核实完转交给销售',
        desc: '在线索档案点「转交」选对应销售。状态不变，只换负责人，跟进记录全部带过去。',
        op: '核实记录保留原操作人与时间，转交不会清空历史。',
      },
      {
        target: 'sidebar-user',
        placement: 'right',
        title: '助理能做的动作有限',
        desc: '接收、写跟进、转交、暂缓、关闭可以点；转商机与转客户由销售办理，按钮直接置灰。数据范围是「只看派给我的」，没派单时列表为空是正常的。',
      },
    ],
  },
]

const QUOTE_FLOW = {
  key:'QUOTE_FLOW', kind:'flow', roleName:'商机与报价闭环', who:'销售、销售负责人和商务',
  summary:'商机录入、报价、修订、签约及报表核对',
  steps:[
    {route:{path:'/opportunity'},target:'opp-create',placement:'bottom',title:'新建或完善商机',desc:'可直接新建商机，也可从有效线索转入草稿。按必填项补齐项目、客户、服务主体、税率及型号数量。项目类别选维修或维保，税率选 6% 或 13%。'},
    {target:'opp-stats',placement:'bottom',title:'分开看预计金额与实际签约',desc:'草稿不计正式预测。未签项目看预计金额，已签项目看实际签约金额，元与万元同时显示，二者不相互覆盖。'},
    {route:{path:'/opportunity/9201'},target:'oppd-actions',placement:'bottom',title:'从商机发起报价',desc:'从「编辑商机」旁发起报价，选择负责人后带入商机和明细。已有报价时打开原主单。'},
    {route:{path:'/quote/new'},target:'quote-form',placement:'bottom',title:'核对基本信息',desc:'从报价列表新建时，先选已完善的正式商机。确认报价负责人、联系人和电话；服务主体、客户、项目与税率由商机带入。已有报价时打开原主单。'},
    {target:'quote-lines',placement:'bottom',title:'补齐报价明细',desc:'按型号核对数量。维保选档位并确认使用年限。维修已有工单时可批量关联，代码和序列号自动带出；未建工单时，同型号同代码可用一行填总数量。'},
    {target:'quote-summary',placement:'top',title:'预览并提交审批',desc:'预览客户版，核对报价金额和明细。提交经管初审后，可由经管点击提交加签并选择加签人。维修毛利率低于报价配置中的阈值时须加签。右侧悬浮窗显示审批流程与记录。审批通过后可发出。'},
    {route:{path:'/quotes'},target:'quote-table',placement:'bottom',title:'记录反馈与改价修订',desc:'发出后登记客户反馈。改价按最新配置生成下一修订，也可在历史版本预览中复用原快照，新修订须重新审批，通过后再发出。'},
    {route:{path:'/opportunity/9201'},target:'oppd-actions',placement:'bottom',title:'登记签约',desc:'下拉展示本商机报价单的修订、状态和金额。只有当前已被客户接受的报价可选；选中后自动带出实际签约金额，签约保存准确的修订引用。'},
    {route:{path:'/opportunity/9203'},target:'oppd-actions',placement:'bottom',title:'签约后跟踪交付、验收与款票',desc:'签约后手动推进交付。维修商机在详情的「维修工单」区按签约型号和数量批量补关联；工单有缺口时，验收须填写未关联原因和凭据。验收仍须记录实际结束日期和项目结束依据，并确认回款结清。'},
    {route:{path:'/salesReport',query:{tab:'opportunity'}},target:'opp-analysis',placement:'top',title:'六个维度核对商机看板',desc:'按维度查看数量和金额，或切到「月度趋势」查看实际签约金额。'},
    {route:{path:'/salesReport',query:{tab:'quote'}},target:'quote-analysis',placement:'top',title:'查看报价分析',desc:'查看各维度的主单数量和金额，或切到「月度趋势」查看新增主单和首次发出主单。'},
    {route:{path:'/quoteConfig',query:{tab:'rate'}},target:'tabbtn-rate',placement:'bottom',title:'维护价格与费率',desc:'整机市场价按版本生效，未来价格不提前命中；费率修改后统一保存。配置变化不会回写已发报价。导入向导目前只演示流程，不解析真实文件。'},
    {route:{path:'/quoteConfig',query:{tab:'settings'}},target:'tabbtn-settings',placement:'bottom',title:'基础设置与维修故障现象',desc:'基础设置维护型号、维保模板、验机标准、服务主体及维修故障现象。启用中的配置先停用再改删，有业务引用时保留关联保护。'},
  ],
}

/** 面板分组：全流程在前，角色在后 */
export const GUIDE_GROUPS = [
  { title: '全流程', items: [CLOSURE, QUOTE_FLOW, FEATURES] },
  { title: '按角色', items: ROLE_GUIDES },
]

export const GUIDE_BY_ROLE = Object.fromEntries(ROLE_GUIDES.map((g) => [g.key, g]))
export const GUIDE_BY_KEY = Object.fromEntries([CLOSURE, QUOTE_FLOW, FEATURES, ...ROLE_GUIDES].map((g) => [g.key, g]))
