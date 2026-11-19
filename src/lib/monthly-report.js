import { beijingTime } from '../date.js'

function monthIndex(value) {
  const month = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/.exec(value || '')
  return month ? Number(month[1]) * 12 + Number(month[2]) - 1 : null
}

export function reportMonth(value) {
  if (!value) return ''
  const text = String(value)
  const month = (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? beijingTime(text) : text).slice(0, 7)
  return monthIndex(month) === null ? '' : month
}

export function monthlyBuckets({ monthFrom, monthTo } = {}, initial) {
  const current = monthIndex(reportMonth(beijingTime(new Date())))
  const first = monthIndex(monthFrom) ?? current - 11
  const last = monthIndex(monthTo) ?? current
  const buckets = new Map()
  for (let index = first; index <= last; index++) {
    const month = `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
    buckets.set(month, { month, ...initial })
  }
  return buckets
}
