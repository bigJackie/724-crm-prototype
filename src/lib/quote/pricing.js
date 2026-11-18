// ============================================================================
// 算价内核 —— 取价（三层解析）+ 两段独立公式（维保/备件 带年限、维修 不带年限）
//
// 来源：/Users/wangxinrui/WorkBuddy/安芯/quote-app/lib/pricing.js（原文件只读，本文件是搬入版）
// 改动只有一处：四个 resolver 原来是 db.prepare(SQL).get(...)，浏览器里没有 SQLite，
//   改成对普通对象 { models, priceList, rateMatrix, repairCodes } 的数组查询 ——
//   **筛选条件与 ORDER BY 的四把排序键原样复刻，顺序不变**；
//   取不到数据仍然抛 Q-1001 / Q-1004，绝不兜底给 0（原系统硬规矩：禁止兜底算）。
// 其余函数（deriveAgeBand / computeLineAmount / standardAmountFen / priceLine /
//   taxSplit 等保持原公式；2026-11-18 按确认需求扩展 summarizeLines，逐行税率倒拆后汇总。
//
// 所有入参出参都用**存储单位**（分 / e6 / bp），本文件不含任何元/百分数换算；
// 元与小数只在 DTO 层与入参层出现一次。
//
// 公式（PRD §7.1 / §7.2，team-lead 本轮口径逐字对齐）：
//   MAINT_SERVICE / SPARE：amount = round(unit_price_std × coef, 0) × service_years × quantity
//   REPAIR_ITEM          ：amount = round(unit_price_std × coef, 0) × quantity
//   coef 由 coefficient_bp 换算而来（money.bpToCoef），公式里不再出现 /100 或 /10000
// ============================================================================
import { AppError } from './errors.js';
import { roundDiv, decToFraction, fenToYuanInt, bpToFraction, BP_ONE } from './money.js';

/** 合法档位（DDL CHECK 同源） */
export const SERVICE_LEVELS = Object.freeze(['STANDARD', 'PRO', 'MAX', 'SPARE']);
/** 合法明细行类型（DDL CHECK 同源；注意维保行是 MAINT_SERVICE，不是 MAINT —— MAINT 是 quote_type） */
export const LINE_TYPES = Object.freeze(['MAINT_SERVICE', 'SPARE', 'REPAIR_ITEM']);
/** 年限制区间（DDL CHECK 同源） */
export const AGE_BANDS = Object.freeze(['AGE_1_3', 'AGE_4_5']);

/**
 * 年限 → 年限区间：**严格派生，不接受客户端指定，不外推**
 * 1–3 → AGE_1_3；4–5 → AGE_4_5；其它（>5、0、负数、空）→ Q-1002
 */
export function deriveAgeBand(serviceYears, configuredBands = []) {
  const y = serviceYears;
  if (!Number.isInteger(y)) {
    throw new AppError('Q-1002', `service_years 必须是整数，收到 ${JSON.stringify(y)}`);
  }
  if (configuredBands.length) {
    const hit = configuredBands.find((band) => {
      const match = /^AGE_(\d+)_(\d+)$/.exec(String(band.code || ''));
      const min = Number(band.min || (match && match[1]));
      const max = Number(band.max || (match && match[2]));
      return min > 0 && max >= min && y >= min && y <= max;
    });
    if (hit) return hit.code;
    throw new AppError('Q-1002', `service_years=${y}，不在当前已配置的年限区间内（${configuredBands.map((x) => x.label || x.code).join('、')}）`);
  }
  if (y >= 1 && y <= 3) return 'AGE_1_3';
  if (y >= 4 && y <= 5) return 'AGE_4_5';
  // 不外推：>5 年矩阵没有数据，凭空造区间等于编业务规则（PRD §7.1）
  throw new AppError('Q-1002', `service_years=${y}，已配置区间只有 1–3 年（AGE_1_3）与 4–5 年（AGE_4_5）`);
}

/**
 * 取费率行：三层解析（模型级例外 > 全局默认），点生效（effective_at <= asof 的最近一条）
 *
 * 原实现把顺序写进 SQL：
 *   WHERE age_band=? AND service_level_code=? AND status='ACTIVE'
 *     AND effective_at<=? AND model_id IN (?,0)
 *   ORDER BY (model_id=?) DESC, exception_flag DESC, effective_at DESC, id DESC LIMIT 1
 * 现在改成显式比较器，**四把排序键及其次序逐字照抄** —— 换实现的人不容易改错顺序（01 §10.4）：
 *   ① 型号级行优先于全局默认行（model_id=0）② 例外行优先 ③ 生效时间新的优先 ④ id 大的优先
 * effective_at 是 'YYYY-MM-DD HH:MM:SS' 定长字符串，字典序 = 时间序，与原 SQL 的 TEXT 比较同口径。
 */
export function resolveRateRow(db, { modelId, ageBand, levelCode, asof }) {
  const rows = (db.rateMatrix || []).filter((r) =>
    r.age_band === ageBand
    && r.service_level_code === levelCode
    && r.status === 'ACTIVE'
    && String(r.effective_at) <= String(asof)
    && (Number(r.model_id) === Number(modelId) || Number(r.model_id) === 0));

  const isModelRow = (r) => (Number(r.model_id) === Number(modelId) ? 1 : 0);
  rows.sort((a, b) =>
    isModelRow(b) - isModelRow(a)
    || (Number(b.exception_flag) || 0) - (Number(a.exception_flag) || 0)
    || cmpTextDesc(a.effective_at, b.effective_at)
    || Number(b.id) - Number(a.id));

  const row = rows[0];

  if (!row) {
    throw new AppError('Q-1001',
      `费率矩阵无命中行：model_id=${modelId} age_band=${ageBand} level=${levelCode} asof=${asof}（禁止兜底算）`);
  }
  return row;
}

/** 取整机市场价行：effective_at <= asof 的最近一条 ACTIVE（ORDER BY effective_at DESC, id DESC） */
export function resolvePriceRow(db, { modelId, asof }) {
  const rows = (db.priceList || []).filter((r) =>
    Number(r.model_id) === Number(modelId)
    && r.status === 'ACTIVE'
    && String(r.effective_at) <= String(asof));
  rows.sort((a, b) =>
    cmpTextDesc(a.effective_at, b.effective_at)
    || Number(b.id) - Number(a.id));

  const row = rows[0];

  if (!row) {
    throw new AppError('Q-1001', `整机市场价无命中行：model_id=${modelId} asof=${asof}（禁止兜底算）`);
  }
  return row;
}

/** 取维修报价代码行（WHERE repair_code=? AND status='ENABLED' AND effective_at<=?
 *   ORDER BY effective_at DESC, id DESC） */
export function resolveRepairCodeRow(db, { repairCode, modelCode, asof }) {
  const rows = (db.repairCodes || []).filter((r) =>
    String(r.repair_code) === String(repairCode)
    && (r.scope !== 'MODEL' || String(r.model_code || '') === String(modelCode || ''))
    && r.status === 'ENABLED'
    && String(r.effective_at) <= String(asof));
  rows.sort((a, b) =>
    cmpTextDesc(a.effective_at, b.effective_at)
    || Number(b.id) - Number(a.id));

  const row = rows[0];
  if (!row) {
    throw new AppError('Q-1001', `维修报价代码无命中行：repair_code=${repairCode} asof=${asof}（禁止兜底算）`, {priceKind:'REPAIR'});
  }
  return row;
}

/** 型号白名单查询（停用即不可报）：WHERE model_code=? AND status='ENABLED'，唯一索引保证最多一条 */
export function resolveModelRow(db, modelCode) {
  const row = (db.models || []).find((m) =>
    String(m.model_code) === String(modelCode) && m.status === 'ENABLED');
  if (!row) {
    throw new AppError('Q-1004', `型号不存在或已停用：model_code=${modelCode}（在 q_model_config 中 ENABLED 才可报）`);
  }
  return row;
}

/** 定长时间字符串降序（等价于 SQL 的 `col DESC`）：大者在前 */
function cmpTextDesc(a, b) {
  const x = String(a == null ? '' : a);
  const y = String(b == null ? '' : b);
  if (x === y) return 0;
  return x > y ? -1 : 1;
}

/**
 * 单价与行金额。coef 是**已换算**的十进制小数字符串（'0.85'），见 money.bpToCoef。
 * 返回 分（整数，行金额已是整元 → 必为 100 的整数倍）
 */
export function computeLineAmount({ lineType, unitPriceStdFen, coef, serviceYears, quantity }) {
  if (!LINE_TYPES.includes(lineType)) {
    throw new AppError('Q-1004', `line_type 非法：${lineType}（允许 ${LINE_TYPES.join('/')}）`);
  }
  const std = BigInt(unitPriceStdFen);
  const { n, d } = decToFraction(coef);

  // round(unit_price_std × coef, 0) —— 只在货币层取整一次，且取整到**元**（不是分）
  // 单位换算：分→元 就是 ×100，与 coef 的分子分母合并成一次整数除法
  const unitFinalYuan = roundDiv(std * n, d * 100n);
  const unitFinalFen = unitFinalYuan * 100n;

  let amountFen;
  if (lineType === 'REPAIR_ITEM') {
    // 维修：不乘年限（PRD §7.2）。与维保是两段公式，不是同一段里的 if 分支（C8）
    amountFen = unitFinalFen * BigInt(quantity);
  } else {
    // 维保 / 备件：乘年限（SPARE 的费率本身按年限分档，C8）
    if (!Number.isInteger(serviceYears)) {
      throw new AppError('Q-1004', `${lineType} 行必须给 service_years（整数）`);
    }
    amountFen = unitFinalFen * BigInt(serviceYears) * BigInt(quantity);
  }

  return {
    unitPriceFinalFen: unitFinalFen,
    unitPriceFinalYuan: unitFinalYuan,
    amountFen,
  };
}

/** 折扣前标准金额（用于签发时冻结 standard_amount_total）：同样先取整单价再乘年限与数量 */
export function standardAmountFen({ lineType, unitPriceStdFen, serviceYears, quantity }) {
  const stdYuan = fenToYuanInt(unitPriceStdFen);
  const stdFen = stdYuan * 100n;
  const years = lineType === 'REPAIR_ITEM' ? 1n : BigInt(serviceYears);
  return stdFen * years * BigInt(quantity);
}

/**
 * 取价 + 算价（一行）。返回可直接落 q_quote_line 的存储值。
 *
 * price_asof_at 口径（PRD §6.4 / C18）：存**实际命中的那条价格版本的 effective_at 原值**。
 *   - RATE_OF_LIST：取整机市场价那行的 effective_at（费率命中哪行由 price_source_ref_id 可查）
 *   - FIXED_UNIT_PRICE：无需整机价，取费率行的 effective_at
 */
export function priceLine(db, {
  lineType, modelCode, serviceYears, levelCode, repairCode, asof, coefficientBp,
}) {
  if (!LINE_TYPES.includes(lineType)) {
    throw new AppError('Q-1004', `line_type 非法：${lineType}（允许 ${LINE_TYPES.join('/')}）`);
  }

  if (lineType === 'REPAIR_ITEM') {
    const rc = resolveRepairCodeRow(db, { repairCode, modelCode, asof });
    // 维修单价：报价代码表只读带入，单位已是分（std_price_fen）
    const unitPriceStdFen = BigInt(rc.std_price_fen);
    return {
      price_asof_at: rc.effective_at,
      price_source_type: 'REPAIR_TIER',
      price_source_ref_id: rc.id,
      price_source_version: null,
      market_price_snapshot_fen: null,
      rate_snapshot_e6: null,
      unit_price_std_fen: unitPriceStdFen,
      repair_code_row: rc,
    };
  }

  // 维保 / 备件
  const model = resolveModelRow(db, modelCode);
  const ageBand = deriveAgeBand(serviceYears, db.ageBands || []);
  if (levelCode === 'SPARE' && lineType === 'MAINT_SERVICE') {
    throw new AppError('Q-1004', 'line_type=MAINT_SERVICE 不接受 service_level_code=SPARE（备件服务请用 line_type=SPARE）');
  }
  if (levelCode !== 'SPARE' && lineType === 'SPARE') {
    throw new AppError('Q-1004', `line_type=SPARE 的档位必须是 SPARE，收到 ${levelCode}`);
  }

  const rateRow = resolveRateRow(db, { modelId: model.id, ageBand, levelCode, asof });

  if (rateRow.price_mode === 'FIXED_UNIT_PRICE') {
    return {
      price_asof_at: rateRow.effective_at,
      price_source_type: 'MATRIX',
      price_source_ref_id: rateRow.id,
      price_source_version: rateRow.version_no,
      market_price_snapshot_fen: null,
      rate_snapshot_e6: null,
      unit_price_std_fen: BigInt(rateRow.fixed_unit_price_fen),
      rate_row: rateRow,
      age_band: ageBand,
      model_id: model.id,
    };
  }

  /* RATE_OF_LIST：unit_price_std = market_price × rate（分 × e6 / 1e6 仍是分）
   *
   * ★★ 费率的**基数**是「整机市场价」（`q_price_list.market_price_fen`，按型号、按生效日取最新一条）。
   *    不是成本，不是售价，也不是"标准单价自己"——标准单价是这条公式**算出来的结果**。
   *    这一句是最容易被略过、然后又反过来怀疑金额错了的地方（本模块就被误读过一次：
   *    把算出来的 3.6 万当基数，于是以为 1.000% 应该是 100%）。看到金额和预期差 100 倍时，
   *    先回来确认基数用的是不是整机价。
   *
   * ★ rate_e6 到底是什么（务必按这两行读）：
   *     rate_e6 ÷ 1,000,000 = **倍数**      10000 → 0.01    3000 → 0.003
   *     rate_e6 ÷    10,000 = **百分数**    10000 → 1.000%  3000 → 0.300%
   *   所以 10000 表示「整机价的 1%」，不是「整机价的 1 倍」，两者差 100 倍。
   *   实测量级校准：H100 整机价 360 万 → ×0.01 = 3.6 万/台/年（维保）、×0.003 = 1.08 万（备件），
   *   与业务口径一致。若要展示给人看，请把**倍数与百分数一起给**并写明基准是整机价
   *   （见 mock/quote.js 的 rateTextOf），只给 `1.000%` 会被读成「1.000 倍」。
   *
   * ★ 例外：`price_mode = FIXED_UNIT_PRICE` 的行**不走这条公式**，也不看整机价
   *   （见上方 FIXED_UNIT_PRICE 分支：直接取 `fixed_unit_price_fen`，整机价快照为此为 null）。 */
  const priceRow = resolvePriceRow(db, { modelId: model.id, asof });
  const unitPriceStdFen = roundDiv(BigInt(priceRow.market_price_fen) * BigInt(rateRow.rate_e6), 1_000_000n);

  return {
    price_asof_at: priceRow.effective_at,
    price_source_type: 'MATRIX',
    price_source_ref_id: rateRow.id,
    price_source_version: rateRow.version_no,
    market_price_snapshot_fen: BigInt(priceRow.market_price_fen),
    rate_snapshot_e6: BigInt(rateRow.rate_e6),
    unit_price_std_fen: unitPriceStdFen,
    rate_row: rateRow,
    price_row: priceRow,
    age_band: ageBand,
    model_id: model.id,
  };
}

/**
 * 整单三层金额（未税 / 税额 / 含税），全部落库为持久值（C2）。
 *
 * ★ 口径决定（本轮唯一一处需要写清的地方）：
 *   明细行金额 = 纸面「合计金额（含税）」（见 prototype/quote/quote-sheet.html#v1：
 *   ¥80,000 × 100 × 5 = 40,000,000 = 合计金额（含税））。所以：
 *     amount_incl_tax = Σ 行金额
 *     新报价逐行 amount_excl_tax = round(行含税金额 ÷ (1 + 行税率))，再按行汇总；
 *     旧调用未给行税率时保留整单倒拆的兼容路径。
 *     tax_amount      = incl − excl
 *   PRD §6.2 把 amount_excl_tax 与 amount_incl_tax 都写成「= Σ明细最终金额」，
 *   两条同时成立会让未税 == 含税、税额恒为 0，属文档自相矛盾（已列为待决项，见 README）。
 */
export function taxSplit(amountInclTaxFen, taxRateBp) {
  const incl = BigInt(amountInclTaxFen);
  const { n, d } = bpToFraction(taxRateBp);      // 600/10000 = 6%
  const denom = d + n;                           // 1 + 税率
  const excl = roundDiv(incl * d, denom);
  return { amountInclTaxFen: incl, amountExclTaxFen: excl, taxAmountFen: incl - excl };
}

/** 整单金额汇总：Σ 行金额 + 三层金额 */
export function summarizeLines(lines, taxRateBp) {
  let amountFen = 0n;
  let standardFen = 0n;
  let minCoefBp = null;
  for (const l of lines) {
    amountFen += BigInt(l.amount_fen);
    standardFen += standardAmountFen({
      lineType: l.line_type,
      unitPriceStdFen: l.unit_price_std_fen,
      serviceYears: l.service_years,
      quantity: l.quantity,
    });
    const coef = l.coefficient_bp == null ? Number(BP_ONE) : Number(l.coefficient_bp);
    minCoefBp = minCoefBp == null ? coef : Math.min(minCoefBp, coef);
  }
  const perLine=lines.some(line=>line.tax_rate_bp!=null);
  const excl=perLine?lines.reduce((sum,line)=>sum+taxSplit(line.amount_fen,line.tax_rate_bp??taxRateBp).amountExclTaxFen,0n):null;
  const split = perLine?{amountInclTaxFen:amountFen,amountExclTaxFen:excl,taxAmountFen:amountFen-excl}:taxSplit(amountFen, taxRateBp);
  return {
    amountFen,
    standardAmountTotalFen: standardFen,
    minCoefficientBp: minCoefBp,
    ...split,
  };
}
