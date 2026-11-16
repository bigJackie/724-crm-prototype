/* 报价单的配置种子 + 枚举字典 + 单据集合（唯一来源）。
 *
 * 与「服务报价」系统（安芯/quote-app、prototype-quote）的关系：
 *   取价配置（型号 / 整机市场价 / 费率矩阵 / 维修报价代码）从
 *   prototype-quote/src/mock.js 抽出来，字段名**逐字对齐** quote-app/db/schema.sql
 *   的 q_model_config / q_price_list / q_rate_matrix / q_repair_code —— 因为
 *   src/lib/quote/pricing.js 是原取价引擎的搬入版，它读的就是这套字段名。
 *
 * 三条单位口径（照抄原系统 C7，不许在别处再换算一次）：
 *   金额  *_fen  整数分      来源是元 → ×100 存分（本文件是唯一的「元→分」点）
 *   费率  rate_e6 整数 1e-6  原型的 rate_pct=1.000（百分数）→ rate_e6 = 10000
 *   系数  *_bp   整数 1/万   原型写的是百分数（85 = 85 折），由 money.pctToBp 换算
 *
 * 两处**只在本文件成立**的转换，看清楚再用：
 *   1) effective_at 统一改写成 'YYYY-MM-DD HH:MM:SS'（DDL 口径）。
 *      原型写的是 '2026-10-01T09:00:00+08:00'，带 'T' 与 '+08:00'；
 *      取价是 `String(effective_at) <= String(asof)` 的字典序比较，
 *      'T'(0x54) > ' '(0x20)，带 T 的时间串与 asof 一比就永远「未生效」——
 *      这种错不会抛异常，只会全线报 Q-1001，所以在种子层就归一化好。
 *   2) 服务档位 STD → STANDARD：原型简称 STD，DDL 的 CHECK 是 STANDARD。
 *      存的一律是 STANDARD（SERVICE_LEVELS 同源），只在注释里保留简称对照。
 *
 * 「演示值」标注：原型没有的条目一律在行内注明 `演示值`，不假装是价格库的真值。
 * 已知缺口：q_repair_code.part_name 是 NOT NULL，原型没有这个字段，本种子**不编**
 *   （只在文件末尾记录了缺口），取价不读它。
 */

/* ============================================================
 * 一、枚举字典（集中在唯一一处定义，页面不许再写一份字面量）
 * ============================================================ */

/** 报价单类型 */
export const QUOTE_TYPES = [
  { value: 'MAINT', label: '维保' },
  { value: 'REPAIR', label: '维修' },
]

/** 报价单状态：**7 值，与 DDL CHECK 一一对应，不许出现第 8 个词** */
export const QUOTE_STATUSES = [
  { value: 'DRAFT', label: '草稿', tone: 'gray' }, // 可编辑
  { value: 'ISSUED', label: '已发出', tone: 'cyan' }, // 已发给客户，等反馈
  { value: 'ACCEPTED', label: '客户接受', tone: 'green' }, // 等转合同
  { value: 'REJECTED', label: '客户拒绝', tone: 'red' }, // 终态
  { value: 'CONTRACTED', label: '已转合同', tone: 'purple' }, // 终态
  { value: 'EXPIRED', label: '已过期', tone: 'amber' }, // 超有效期（默认 30 天）
  { value: 'VOID', label: '已作废', tone: 'gray' }, // 终态
]

/** 明细行类型（注意维保行是 MAINT_SERVICE，MAINT 是单据类型） */
export const QUOTE_LINE_TYPES = [
  { value: 'MAINT_SERVICE', label: '维保服务' },
  { value: 'SPARE', label: '备件服务' },
  { value: 'REPAIR_ITEM', label: '维修项' },
]

/** 服务档位：code 与 pricing.SERVICE_LEVELS 同源（STD 是原型的简称，存 STANDARD） */
export const QUOTE_SERVICE_LEVELS = [
  { code: 'STANDARD', name: '基础' },
  { code: 'PRO', name: '高级 Pro' },
  { code: 'MAX', name: '尊享 MAX' },
  { code: 'SPARE', name: '备件服务' },
]

/* ---------------- 三条配对关系（唯一来源，价算校验与页面下拉都读这里） ----------------
   写在一起的目的是：页面拿它渲染下拉、后端拿它做校验，两边不可能分叉。
   原来这套配对散在 pricing.js 的两处 if 里，页面只能靠猜 —— 猜错就是「选了备件档配维保行」
   这种后端一定拒、前端还以为自己对的组合。 */
/** 单据类型 → 允许的行类型（维修单里不许混维保行，反之亦然） */
export const QUOTE_TYPE_LINE_TYPES = Object.freeze({
  MAINT: Object.freeze(['MAINT_SERVICE', 'SPARE']),
  REPAIR: Object.freeze(['REPAIR_ITEM']),
})
/** 行类型 → 允许的服务档位（维修行没有档位概念，给空数组而不是缺键，读的人不用判 undefined） */
export const QUOTE_LINE_TYPE_LEVELS = Object.freeze({
  MAINT_SERVICE: Object.freeze(['STANDARD', 'PRO', 'MAX']),
  SPARE: Object.freeze(['SPARE']),
  REPAIR_ITEM: Object.freeze([]),
})

/** 年限区间：code 与 pricing.AGE_BANDS 同源；label 是给人看的 */
export const QUOTE_AGE_BANDS = [
  { code: 'AGE_1_3', label: '1–3 年', min: 1, max: 3 },
  { code: 'AGE_4_5', label: '4–5 年', min: 4, max: 5 },
]

/** 费率矩阵的两条轴（显式清单：矩阵按清单铺格子，不从矩阵反推，否则新增区间会看不见） */
export const QUOTE_RATE_AXIS = {
  ageBands: QUOTE_AGE_BANDS,
  levels: QUOTE_SERVICE_LEVELS,
}

/** 默认税率 6%（原型 MOCK.TAX_RATE = 0.06），单位基点 */
export const QUOTE_DEFAULT_TAX_RATE_BP = 600

/** 报价单默认有效期（天）。原型口径：超 30 天未反馈即「已过期」 */
export const QUOTE_VALID_DAYS = 30

/** 默认折扣系数（百分数）：原型 q_discount_policy.default_coef = 100 */
export const QUOTE_DEFAULT_COEF = 100
export const QUOTE_POLICY = { default_coef: 100, markup_tiers: [110, 115, 120] }

/* 原报价系统的服务主体配置；报价发出时会把所选主体冻结到单据快照。 */
export const QUOTE_COMPANIES = {
  defaultId: 'BJ',
  list: [
    { id: 'BJ', name_cn: '北京柒贰肆安芯技术服务有限公司', name_en: 'Beijing 724 Anxin Technology Service Co., Ltd.', address: '北京市昌平区天通苑三号院 2 号楼 38A', phone: '400-898-9178', enabled: true },
    { id: 'SZ', name_cn: '深圳市安芯技术服务有限公司', name_en: 'Shenzhen Anxin Technology Service Co., Ltd.', address: '深圳市龙华区福城街道福花路9号富城科创大厦701', phone: '400-898-9178', enabled: true },
  ],
}

/* ============================================================
 * 二、取价配置种子
 * ============================================================ */

/** 配置生效时点：所有配置行统一从此日起生效（点生效：effective_at <= asof 的最近一条） */
const CONFIG_AT = '2026-10-30 00:00:00'
/** 价格最早生效时点（原型 2026-10-01T09:00 归一化） */
const BASE_AT = '2026-10-01 09:00:00'

/* ---------- q_model_config：型号白名单（停用即不可报） ---------- */
export const QUOTE_MODELS = [
  { id: 1, model_code: 'B300', model_name: 'B300 整机', series_family: 'B', status: 'ENABLED' },
  { id: 2, model_code: 'B200', model_name: 'B200 整机', series_family: 'B', status: 'ENABLED' },
  { id: 3, model_code: 'H200', model_name: 'Hopper H200', series_family: 'H', status: 'ENABLED' },
  { id: 4, model_code: 'H100', model_name: 'Hopper H100', series_family: 'H', status: 'ENABLED' },
  { id: 5, model_code: 'H800', model_name: 'Hopper H800', series_family: 'H', status: 'ENABLED' },
  { id: 6, model_code: 'H20', model_name: 'Hopper H20', series_family: 'H', status: 'ENABLED' },
  { id: 7, model_code: 'A100', model_name: 'Ampere A100', series_family: 'A', status: 'ENABLED' },
  { id: 8, model_code: 'A800', model_name: 'Ampere A800', series_family: 'A', status: 'ENABLED' },
  { id: 9, model_code: '4090', model_name: 'GeForce 4090', series_family: 'GB', status: 'ENABLED' },
  { id: 10, model_code: '5090', model_name: 'GeForce 5090', series_family: 'GB', status: 'DISABLED' },
]

/* ---------- q_price_list：整机市场价（按日版本化，一天可多条） ----------
   market_price_fen = 原型 market_price（元）× 100。B300 有两条，用来验证
   「取 effective_at 最新的那条」以及 price_asof_at 精确到秒。 */
export const QUOTE_PRICE_LIST = [
  { id: 1, model_id: 1, model_code: 'B300', market_price_fen: 1800000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 1800 万元
  { id: 2, model_id: 1, model_code: 'B300', market_price_fen: 1900000000, effective_at: '2026-10-30 14:00:00', status: 'ACTIVE' }, // 1900 万元（当日调价）
  { id: 3, model_id: 2, model_code: 'B200', market_price_fen: 900000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 900 万元
  { id: 4, model_id: 3, model_code: 'H200', market_price_fen: 600000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 600 万元
  { id: 5, model_id: 4, model_code: 'H100', market_price_fen: 360000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 360 万元
  { id: 6, model_id: 5, model_code: 'H800', market_price_fen: 300000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 300 万元
  { id: 7, model_id: 6, model_code: 'H20', market_price_fen: 280000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 280 万元
  { id: 8, model_id: 7, model_code: 'A100', market_price_fen: 120000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 120 万元
  { id: 9, model_id: 8, model_code: 'A800', market_price_fen: 120000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 120 万元
  { id: 10, model_id: 9, model_code: '4090', market_price_fen: 48000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 48 万元
  /* 5090 在 q_model_config 里已停用，市场价仍留着（历史价不删），取价会先被型号白名单挡掉 */
  { id: 11, model_id: 10, model_code: '5090', market_price_fen: 55000000, effective_at: BASE_AT, status: 'ACTIVE' }, // 55 万元
]

/* ---------- q_rate_matrix：费率矩阵 ----------
   轴 = 年限区间（age_band）× 服务档位（service_level_code），共 2×4 = 8 格。
   model_id = 0 表示「全局默认行」（DDL 规定禁止用 NULL）。
   费率来自原型 STD_RATES（百分数）：{ '1-3': STD 1.000 / PRO 1.200 / MAX 1.500 / SPARE 0.300,
                                        '4-5': STD 1.500 / PRO 1.700 / MAX 2.000 / SPARE 0.400 }
   rate_e6 = 百分数 × 10000，即 1.000% → 10000。
   ★ 费率的**基数**是上面 q_price_list 的**整机市场价**：1.000% = 整机价的 1%（不是 1 倍）。
     例：H100 整机价 360 万 × 1.000% = 3.6 万/台/年；× 0.300%（备件）= 1.08 万。
     倍数写法是 rate_e6 ÷ 1e6（10000 → 0.01），与百分数写法差 100 倍，别混。
   取价顺序（pricing.resolveRateRow）：型号级例外行 > 全局默认行；同层再比 exception_flag、
   effective_at、id —— 所以型号例外必须给 model_id，不能靠「后写的覆盖先写的」。 */
export const QUOTE_RATE_MATRIX = [
  // —— 全局默认行：AGE_1_3（1–3 年）——
  { id: 1, model_id: 0, model_code: '', age_band: 'AGE_1_3', service_level_code: 'STANDARD', price_mode: 'RATE_OF_LIST', rate_e6: 10000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 2, model_id: 0, model_code: '', age_band: 'AGE_1_3', service_level_code: 'PRO', price_mode: 'RATE_OF_LIST', rate_e6: 12000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 3, model_id: 0, model_code: '', age_band: 'AGE_1_3', service_level_code: 'MAX', price_mode: 'RATE_OF_LIST', rate_e6: 15000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 4, model_id: 0, model_code: '', age_band: 'AGE_1_3', service_level_code: 'SPARE', price_mode: 'RATE_OF_LIST', rate_e6: 3000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  // —— 全局默认行：AGE_4_5 ——
  { id: 5, model_id: 0, model_code: '', age_band: 'AGE_4_5', service_level_code: 'STANDARD', price_mode: 'RATE_OF_LIST', rate_e6: 15000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 6, model_id: 0, model_code: '', age_band: 'AGE_4_5', service_level_code: 'PRO', price_mode: 'RATE_OF_LIST', rate_e6: 17000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 7, model_id: 0, model_code: '', age_band: 'AGE_4_5', service_level_code: 'MAX', price_mode: 'RATE_OF_LIST', rate_e6: 20000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  { id: 8, model_id: 0, model_code: '', age_band: 'AGE_4_5', service_level_code: 'SPARE', price_mode: 'RATE_OF_LIST', rate_e6: 4000, fixed_unit_price_fen: null, exception_flag: 0, exception_reason: null, effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
  /* —— 型号例外（FIXED_UNIT_PRICE，仅留机制）——
     原型 RATE_EXCEPTIONS：B200 / 1-3 / SPARE 一口价 3.6 万元/台/年，
     与全局 0.4% 档不一致（0.4% × 900 万 = 3.6 万，实际是 0.4% 而非 0.3%）。
     D2 未关闭，维持原值并显式标 exception_flag=1。 */
  { id: 9, model_id: 2, model_code: 'B200', age_band: 'AGE_1_3', service_level_code: 'SPARE', price_mode: 'FIXED_UNIT_PRICE', rate_e6: null, fixed_unit_price_fen: 3600000, exception_flag: 1, exception_reason: '型号例外：0.4% 而非 0.3%（D2 未关闭，维持原值）', effective_at: CONFIG_AT, version_no: 1, status: 'ACTIVE' },
]

/* ---------- q_repair_code：维修报价代码 ----------
   std_price_fen = 原型 standard_price（元）× 100。
   原型只有 7 条（6 条 ENABLED + 1 条 DISABLED），下面 id 8/9 是补足演示样本的
   **演示值**：故障现象与价格沿用 H 系列同名条目，接真价格库前必须由价格库维护人确认。
   demoValue: true 不是给人看的注释，是**给页面用的标记** —— quoteEnums 会把它透出来，
   明细行选中该代码时页面显示灰字「演示值」，避免演示单被当成真报价。 */
export const QUOTE_REPAIR_CODES = [
  { id: 1, repair_code: 'AXNV-H-SXMS-0001', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: 'GPU 更换', work_days_min: 3, work_days_max: 10, std_price_fen: 1000000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 2, repair_code: 'AXNV-H-SXMS-0002', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: 'PCBA 更换', work_days_min: 3, work_days_max: 10, std_price_fen: 1900000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 3, repair_code: 'AXNV-H-SXMS-0003', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: 'ECC 报错', work_days_min: 3, work_days_max: 5, std_price_fen: 1400000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 4, repair_code: 'AXNV-H-SXMS-0004', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: 'NVLINK 报错', work_days_min: 3, work_days_max: 7, std_price_fen: 1400000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 5, repair_code: 'AXNV-H-SXMS-0005', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: '显卡不识别', work_days_min: 3, work_days_max: 7, std_price_fen: 800000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 6, repair_code: 'AXNV-H-SXMS-0006', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: '诊断报错', work_days_min: 3, work_days_max: 7, std_price_fen: 1400000, effective_at: BASE_AT, status: 'ENABLED' },
  { id: 7, repair_code: 'AXNV-H-SXMS-0007', series_code: 'H', subsystem_code: 'SXMS', fault_symptom: '显卡运行不稳定', work_days_min: 3, work_days_max: 5, std_price_fen: 1400000, effective_at: BASE_AT, status: 'DISABLED' },
  /* ↓↓ 演示值（原型无此两条，为凑足 8 条 ENABLED 样本而加，价格沿用 H 系列同名故障现象） */
  { id: 8, repair_code: 'AXNV-B-SXMS-0001', series_code: 'B', subsystem_code: 'SXMS', fault_symptom: 'GPU 更换', work_days_min: 3, work_days_max: 10, std_price_fen: 1000000, effective_at: BASE_AT, status: 'ENABLED', demoValue: true },
  { id: 9, repair_code: 'AXNV-B-SXMS-0002', series_code: 'B', subsystem_code: 'SXMS', fault_symptom: 'PCBA 更换', work_days_min: 3, work_days_max: 10, std_price_fen: 1900000, effective_at: BASE_AT, status: 'ENABLED', demoValue: true },
]

/**
 * 取价引擎的「库」：pricing.js 的四个 resolver 只认这四张表（数组）。
 * 每次取价都现拼一个 —— 配置数组本身就是权威源，不另存一份缓存，
 * 否则改配置（删行/停用）后报价还按旧价算，属于最难查的那种不一致。
 */
export function quotePriceDb() {
  return {
    models: QUOTE_MODELS,
    ageBands: QUOTE_AGE_BANDS,
    priceList: QUOTE_PRICE_LIST,
    rateMatrix: QUOTE_RATE_MATRIX,
    repairCodes: QUOTE_REPAIR_CODES,
  }
}

/* ============================================================
 * 三、报价单集合（种子为空）
 *
 * 为什么空：示例单会让人以为「系统里已经有业务」，而金额是假的。
 * 演示时由页面自己建单（建单即走取价引擎，金额是真的）。
 * 明细内嵌在单头里（lines），不单开 quoteLines 集合：
 * 明细只在所属单据上下文里有意义，拆表后必须靠 quoteNo 手工 join，
 * 删单/改单时两个集合的一致性就得自己保证 —— 内嵌没有这个问题。
 * ============================================================ */
export const quotes = []

// Migrated verbatim from quote-app/db/seed.sql; source marks this content illustrative.
export const QUOTE_SERVICE_CONTENT = [
  { levelCode:'STANDARD', items:[
    { serviceItem:'硬件排障及技术支持', category:'远程技术服务', timeliness:'7×24 小时电话响应，72 小时内定位故障', content:'远程诊断系统/机头/GPU 硬件故障；排查性能与稳定性问题；提供方案与技术指导' },
    { serviceItem:'服务器故障处理及维修', category:'硬件维修服务', timeliness:'14 天内完成维修与检测，修复后 24 小时内出报告', content:'记录全流程日志；更换同规格同性能兼容配件；出具设备可用性报告' },
    { serviceItem:'预防性维护', category:'巡检运维服务', timeliness:'每季度 1 次定期巡检', content:'健康状态全面检查；季度运行报告；统计集群状态/故障率/修复率' },
  ]},
  { levelCode:'PRO', items:[
    { serviceItem:'硬件排障及技术支持', category:'现场技术服务', timeliness:'7×24 响应，工程师 4 小时内到达现场', content:'现场排查系统/机头/GPU 性能与稳定性问题，提供解决方案' },
    { serviceItem:'服务器故障处理', category:'故障处理服务', timeliness:'24 小时内定位，72 小时内完成更换', content:'机头/模组部件更换保障整机可用；故障处理日志 + 修复后 24 小时内完整分析报告；配件同规格同性能' },
    { serviceItem:'硬件维修服务', category:'维修检测服务', timeliness:'14 天内完成故障配件维修与检测，出具可用性报告', content:'故障配件维修与检测，修复后出具设备可用性报告' },
    { serviceItem:'备品备件服务', category:'备件保障服务', timeliness:'现场备品备件', content:'提供 CPU/内存/硬盘/电源/主板/GPU 等备件，与现场设备 100% 兼容' },
  ]},
  { levelCode:'MAX', items:[
    { serviceItem:'硬件排障及技术支持', category:'现场技术服务', timeliness:'7×24 响应，驻场工程师 1 小时内到达', content:'现场排查系统/机头/GPU 性能与稳定性问题，提供解决方案' },
    { serviceItem:'服务器故障处理', category:'故障处理服务', timeliness:'24 小时内定位，48 小时内完成更换', content:'机头/模组部件更换；故障处理日志 + 修复后 24 小时内完整分析报告' },
  ]},
]
export const QUOTE_INSPECTION_STANDARD = [
  { checkType:'外观检查', partName:'HGX 底板', criteria:'结构完整，无磕碰/变形/断裂；PCB 面无烧毁、电容鼓包、焊盘脱落、飞线补焊等维修痕迹；Switch 单元、CPU 主板无物理损坏及维修痕迹；部件齐全，风扇/电源/背板/板卡在位且工作正常' },
  { checkType:'外观检查', partName:'GPU 模组', criteria:'结构完整，无磕碰/变形/断裂，无私自维修改装痕迹；PCB 面无元器件烧毁、电容鼓包、焊盘脱落、飞线补焊等维修痕迹' },
  { checkType:'系统检查', partName:'HGX 底板', criteria:'系统可正常识别底板上所有 GPU 设备，无私自维修改装痕迹；D2H 数值在合理范围，无链路异常或数值低于合理范围' },
  { checkType:'系统检查', partName:'HGX 底板', criteria:'nvidia-smi 输出的 GPU 型号、数量、显存等信息与设备实际配置完全一致' },
]
export const QUOTE_OPERATION_LOGS = []

/* 已知缺口（不编，记录在此）：
 *   q_repair_code.part_name NOT NULL —— 原型没这个字段，本种子未填，取价不读它。
 *   q_repair_code.model_scope —— 原型用 scope='ALL'（全型号可用），字段名不同，
 *     且取价不读它，故未搬；接真配置时按 DDL 补 model_scope 再迁移。
 */
