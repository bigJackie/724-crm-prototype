const clone = value => JSON.parse(JSON.stringify(value))
export const SERVICE_COLUMNS = [
  { key:'serviceItem', label:'服务项目', width:22 }, { key:'category', label:'服务类别', width:16 },
  { key:'timeliness', label:'服务时效', width:26 }, { key:'content', label:'服务内容', width:36 },
]
export const INSPECTION_COLUMNS = [
  { key:'checkType', label:'检查类型', width:17 }, { key:'partName', label:'配件名称', width:17 }, { key:'criteria', label:'评测标准', width:66 },
]
export function serviceTemplate(group = {}, name = '') {
  return { ...clone(group), levelCode: group.levelCode || '', title: group.title ?? `${name || group.levelCode || ''}服务内容`,
    positioning: group.positioning || '', columns: clone(group.columns || SERVICE_COLUMNS), items: clone(group.items || []) }
}
export function inspectionTemplate(schema = {}, items = []) {
  return { title: schema.title ?? '验机标准（固定内容，导出即带）', columns: clone(schema.columns || INSPECTION_COLUMNS), items: clone(items) }
}
export function validateTemplate(template, kind = 'service') {
  const min = kind === 'inspection' ? 5 : 10, max = kind === 'inspection' ? 100 : 60
  if (!String(template.title || '').trim()) throw new Error('模板标题必填')
  if (!Array.isArray(template.columns) || !template.columns.length) throw new Error('模板至少保留一列')
  const keys = new Set()
  for (const column of template.columns) {
    if (!/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(column.key) || ['constructor','prototype'].includes(column.key) || keys.has(column.key)) throw new Error('模板列标识非法或重复')
    keys.add(column.key)
    if (!String(column.label || '').trim()) throw new Error('表头名称不能为空')
    if (!Number.isFinite(Number(column.width)) || Number(column.width) < min || Number(column.width) > max) throw new Error(`列宽须在 ${min}–${max} 之间`)
  }
  if (!Array.isArray(template.items) || template.items.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error('模板内容须为表格行')
  return clone(template)
}
export function modelPartOf(model) {
  if (model.model_part) return model.model_part
  const code = String(model.model_code || ''), series = String(model.series_family || '')
  return series && code.startsWith(series) && code.length > series.length ? code.slice(series.length) : code
}
