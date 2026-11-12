// ============================================================================
// 单位换算与金额算术 —— 全系统**唯一**的换算点
//
// 存储单位（库内 / 快照 / 留痕 / 中间层，一律用这三个）：
//   金额  *_fen   INTEGER  分        （元 × 100）
//   费率  rate_e6 INTEGER  1e-6     （0.012000 → 12000，配 decimal(9,6)）
//   系数  *_bp    INTEGER  万分之一  （0.8500 → 8500，配 decimal(5,4)）
//
// 展示/入参单位（只在 API 出参、导出纸面、前端录入出现）：
//   金额  元（字符串十进制，如 "135000000.00"）
//   费率  小数（number，如 0.015）
//   系数  百分数（如 85.00 = 85 折）—— 业务语言就是「85 折」，不改成 0.85（PRD §7.5）
//
// 铁律（C7 / PRD §7.1「换算各一次」）：
//   换算函数只允许出现在本文件；算价公式里**不许再出现 /100、/10000、×10000**。
//   多换一次就是 100 倍或 10000 倍的错，且这种错不会抛异常，只会算出「看起来也像个价」的数。
//
// 算术：全部走 BigInt 精确整数，四舍五入只在货币层做一次（C11）。
// ============================================================================

export const FEN_PER_YUAN = 100n;      // 1 元 = 100 分
export const E6_ONE = 1_000_000n;      // 费率 1.0 = 1_000_000（1e-6 单位）
export const BP_ONE = 10_000n;         // 系数 1.0 = 10_000（万分之一）

/** BigInt → 可安全写入 SQLite/JSON 的 Number（超 2^53 直接报错，不静默丢精度） */
export function toSafeNumber(v) {
  const n = typeof v === 'bigint' ? Number(v) : v;
  if (!Number.isSafeInteger(n)) throw new Error(`金额超出安全整数范围，拒绝写入：${v}`);
  return n;
}

/** 四舍五入（half-up，仅非负数）：round(a / b) */
export function roundDiv(a, b) {
  if (b <= 0n) throw new Error('roundDiv 分母必须为正');
  if (a < 0n) throw new Error('roundDiv 不支持负数金额');
  const q = a / b;
  const r = a % b;
  return r * 2n >= b ? q + 1n : q;
}

// ---------------------------------------------------------------- 金额：分 ↔ 元
/** 分 → 元字符串（两位小数），API 出参唯一用法 */
export function fenToYuan(fen) {
  const v = BigInt(fen);
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const yuan = abs / FEN_PER_YUAN;
  const cents = abs % FEN_PER_YUAN;
  return `${neg ? '-' : ''}${yuan}.${cents.toString().padStart(2, '0')}`;
}

/** 元（number 或十进制字符串）→ 分。入参可以带小数，最多两位，多余精度报错不四舍五入 */
export function yuanToFen(input, field = 'amount') {
  const s = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  const m = /^(-)?(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`${field} 不是合法的元金额（允许最多两位小数）：${input}`);
  const sign = m[1] ? -1n : 1n;
  const frac = (m[3] || '').padEnd(2, '0');
  return sign * (BigInt(m[2]) * FEN_PER_YUAN + BigInt(frac));
}

/** 分 → 整数元（四舍五入到元）。整单/行金额一律取整到元（PRD §7.1 可对账性） */
export function fenToYuanInt(fen) {
  return roundDiv(BigInt(fen), FEN_PER_YUAN);
}

// ---------------------------------------------------------------- 费率：e6 ↔ 小数
/** rate_e6 → 小数（number，最多 6 位小数，如 12000 → 0.012） */
export function e6ToRate(e6) {
  return Number((Number(e6) / 1_000_000).toFixed(6));
}

/** 小数费率（number/string）→ rate_e6。0.012 → 12000。超 6 位小数报错（存储精度不够就静默失真） */
export function rateToE6(input, field = 'rate') {
  const s = typeof input === 'number' ? input.toFixed(6) : String(input ?? '').trim();
  const m = /^(\d+)(?:\.(\d{1,6}))?$/.exec(s);
  if (!m) throw new Error(`${field} 不是合法的小数费率（最多 6 位小数，如 0.012）：${input}`);
  return BigInt(m[1]) * E6_ONE + BigInt((m[2] || '').padEnd(6, '0'));
}

// ---------------------------------------------------------------- 系数：bp ↔ 小数（算价用）
/**
 * coefficient_bp → coef（已换算的十进制小数字符串，如 8500 → '0.85'）。
 *
 * **这是全系统唯一把「万分之一」变成「小数」的地方**（对应 PRD §7.1「入算价函数前换算一次」）。
 * 返回字符串而不是 number：算价公式要用精确整数运算，'0.85' 可以无损转成 85/100，
 * 而浮点 0.85 在乘大金额时会带来 1e-12 级误差，刚好落在 .5 边界就会错 1 分钱。
 */
export function bpToCoef(bp) {
  const v = BigInt(bp);
  const whole = v / BP_ONE;
  const frac = (v % BP_ONE).toString().padStart(4, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

/** 百分数（如 85.00 / "85" ）→ coefficient_bp（8500）。前端若按 PRD 传百分数，在这里换算一次 */
export function pctToBp(input, field = 'coefficient_pct') {
  const s = typeof input === 'number' ? String(input) : String(input ?? '').trim();
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) throw new Error(`${field} 不是合法的百分数（最多两位小数，如 85.00）：${input}`);
  const frac = (m[2] || '').padEnd(2, '0');
  return BigInt(m[1]) * 100n + BigInt(frac);  // 百分数 ×100 = 万分之一（85.00 → 8500）
}

/**
 * 十进制小数字符串 → 精确分数 {n, d}。
 * 只做「写法解析」，不含任何业务单位语义（不知道 bp、不知道 %），因此不算第二次业务换算。
 * '0.85' → {n:85n, d:100n}；'1' → {n:1n, d:1n}
 */
export function decToFraction(str) {
  const m = /^(\d+)(?:\.(\d+))?$/.exec(String(str).trim());
  if (!m) throw new Error(`不是合法的十进制小数：${str}`);
  const frac = m[2] || '';
  return { n: BigInt(m[1] + frac), d: 10n ** BigInt(frac.length) };
}

/** 税率 bp（600 = 6%）→ 精确分数 {n:600n, d:10000n} */
export function bpToFraction(bp) {
  return { n: BigInt(bp), d: BP_ONE };
}
