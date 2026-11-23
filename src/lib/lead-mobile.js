const MOBILE_PATTERN = /^1[3-9]\d{9}$/

export function leadMobileError(value) {
  return value && !MOBILE_PATTERN.test(String(value))
    ? '手机号须为 11 位数字，第一位为 1，第二位为 3–9'
    : ''
}
