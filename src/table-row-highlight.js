/** 原生 HTML 表格的行选中行为；Element Plus 表格使用 highlight-current-row。 */
export function installTableRowHighlight(root = document) {
  const selectRow = (event) => {
    const row = event.target instanceof Element ? event.target.closest('tbody tr') : null
    if (!row || row.closest('.el-table, .el-picker-panel, .el-descriptions')) return
    const table = row.closest('table')
    if (!table) return
    for (const body of table.tBodies) {
      for (const sibling of body.rows) sibling.classList.toggle('crm-current-row', sibling === row)
    }
  }
  root.addEventListener('click', selectRow)
  return () => root.removeEventListener('click', selectRow)
}
