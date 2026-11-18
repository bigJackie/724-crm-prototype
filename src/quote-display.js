/* 报价单的「显示口径」—— 金额格式、枚举反查、状态色映射。
 *
 * 只放展示规则，不放业务规则：
 *   · 状态/类型的枚举值与中文名由 `Mock.quoteEnums()` 给，这里不复制一份（字典改一处就够）
 *   · 这里只决定「同一个值在列表和详情里长什么样」—— 两个页面都要展示报价单，
 *     格式和颜色各写一套，迟早出现「列表 ¥1,234.00、详情 1234 元」这种不一致
 *
 * ★ 金额字段是「分」（amountInclTaxFen），显示一律走 fenToYuanText，
 *   不要在任何页面里自己写 /100 或 toFixed(2)。
 */

/** 分 → 「¥12,345.00」。空值给「—」，避免把「没填金额」显示成 0 元 */
export const fenToYuanText = (fen) => {
  if (fen === null || fen === undefined || fen === '') return '—'
  const n = Number(fen)
  if (!Number.isFinite(n)) return '—'
  return '¥' + (n / 100).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 枚举反查中文名。查不到时原样返回 value（不编造文案），空值给空串由调用方显示「—」 */
export const enumLabel = (list, value) => {
  if (!value) return ''
  const hit = (list || []).find((x) => x.value === value)
  return hit ? hit.label : String(value)
}

/** 有效期一行显示：起~止，缺一头就只显示另一头 */
export const validityText = (from, to) => {
  if (from && to) return `${from} ~ ${to}`
  return from || to || ''
}

/**
 * 状态 → el-tag 视觉。**只在前端定义**：后端给的是业务状态，颜色是界面决定的事，
 * 让后端返回 tagType 会把 UI 决策塞进数据契约里，换主题时要改两个仓库。
 *
 * 草稿/已过期/已作废都用灰：它们共同的含义是「这张单现在不参与流转」，
 * 过程状态（已发出/已接受/已拒绝）才需要抢注意力。
 */
const STATUS_TAG = {
  DRAFT: { type: 'info' },
  ISSUED: { type: 'primary' },
  ACCEPTED: { type: 'success' },
  /* 已签约是终态，用实心绿与「已接受」的浅绿拉开层级（见 QuoteStatusTag.vue 的样式） */
  CONTRACTED: { type: 'success', solid: true },
  REJECTED: { type: 'danger' },
  EXPIRED: { type: 'warning' },
  VOID: { type: 'info' },
}

/** 未知状态（后端新增了枚举但前端没跟上）按灰处理，不报错也不隐藏该行 */
export const quoteStatusTag = (status) => STATUS_TAG[status] || { type: 'info' }

/**
 * 金额口径说明，直接显示在「含税金额」列头上。
 *
 * 为什么必须有：报价单存的是**含税**金额（amountInclTaxFen），而商机列表里的「金额」
 * 是不含税的业务金额 —— 同一屏里两种口径并排出现时，看报表的人一定会把含税当未税。
 * 税率取自 `quoteEnums().caliber.defaultTaxRateBp`（bp = 万分之一，600 = 6%），
 * 后端改默认税率时这里跟着变，不在页面上写死 6%。
 *
 * caliber 取不到（老接口 / 权限不足）时只显示「含税价」，不猜税率。
 */
export const taxRateText = (caliber) => {
  const bp = Number(caliber && caliber.defaultTaxRateBp)
  if (!Number.isFinite(bp) || bp <= 0) return ''
  return `${Number((bp / 100).toFixed(2))}%`
}

export { beijingTime } from './date.js'

export const fenToWanText = (fen) => (Number(fen) / 1000000).toLocaleString('zh-CN', { maximumFractionDigits: 6 })
export const priceInputToFen = (amount, unit) => Math.round(Number(amount) * (unit === '万元' ? 1000000 : 100))
