/* 日期小工具 —— 只放「本地时区的日期字符串」这一件事。
 *
 * 为什么单独一个文件：报价单编辑页、费率配置、维修代码都要算「今天」「默认生效时点」，
 * 各写一份 addDays 迟早出现「一个用 toISOString 一个用本地构造」的时区差一天。
 *
 * ★ 一律用本地构造（new Date(y, m-1, d)），不要用 toISOString().slice(0,10)：
 *   后者是 UTC，东八区在 00:00–08:00 之间会差一天。
 */

/** 今天：YYYY-MM-DD（本地时区） */
export const todayStr = () => {
  const d = new Date()
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 'YYYY-MM-DD' + n 天，返回同格式 */
export const addDays = (dateStr, n) => {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const p = (x) => String(x).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}

/** 把 Date 对象格式化成 'YYYY-MM-DD'（日期选择器 disabledDate 里用） */
export const dateToStr = (d) => {
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** 无时区的存档日期按业务北京时间解释；ISO 时戳转换为北京时间。 */
export const beijingTime = (value) => {
  if (!value) return '—'
  const raw = String(value)
  const input = value instanceof Date ? value : new Date(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? raw : raw.replace(' ', 'T') + '+08:00')
  if (!Number.isFinite(input.getTime())) return '—'
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(input)
}
