export function groupRepairQuoteLines(lines, defaultTaxRateBp) {
  const groups = new Map()
  const rows = []
  for (const line of lines) {
    const row = { ...line, lineNo:rows.length + 1 }
    if (!line.modelCode || !line.repairCode || !Number.isSafeInteger(line.unitPriceFinalFen)
      || !Number.isSafeInteger(line.lineAmountFen)) {
      rows.push(row)
      continue
    }
    const key = JSON.stringify([
      line.modelCode, line.modelName || '', line.repairCode, line.unitPriceFinalFen,
      Number(line.taxRateBp ?? defaultTaxRateBp), line.faultSymptom || '',
      line.repairLeadtime || '', String(line.remark || '').trim(),
    ])
    const existing = groups.get(key)
    if (!existing) {
      groups.set(key, { row, serials:new Set(line.serialNo ? [line.serialNo] : []) })
      rows.push(row)
      continue
    }
    existing.row.quantity = Number(existing.row.quantity) + Number(line.quantity)
    existing.row.lineAmountFen += line.lineAmountFen
    if (line.serialNo) existing.serials.add(line.serialNo)
    existing.row.serialNo = existing.serials.size > 1
      ? `${existing.serials.size} 个设备序列号`
      : existing.serials.values().next().value || ''
  }
  return rows
}

export function isRepairWorkOrderSlot(line) {
  return !line.workOrderNo && !line.repairCode && !line.serialNo && !line.remark && !line.discountReason
}

export function allocateRepairWorkOrders(lines, orders, makeLine) {
  const used = new Set(lines.map(line => line.workOrderNo).filter(Boolean))
  const slots = new Map()
  for (const row of lines.filter(isRepairWorkOrderSlot)) {
    slots.set(row.modelCode, (slots.get(row.modelCode) || 0) + Number(row.quantity))
  }
  const byModel = new Map()
  for (const order of orders) {
    if (!order.workOrderNo || used.has(order.workOrderNo) || !slots.get(order.modelCode)) return null
    used.add(order.workOrderNo)
    slots.set(order.modelCode, slots.get(order.modelCode) - 1)
    const group = byModel.get(order.modelCode) || []
    group.push(order)
    byModel.set(order.modelCode, group)
  }
  return lines.flatMap(row => {
    const queue = byModel.get(row.modelCode)
    if (!queue?.length || !isRepairWorkOrderSlot(row)) return [row]
    const assigned = queue.splice(0, Number(row.quantity))
    const remaining = row.quantity - assigned.length
    return [
      ...assigned.map(order => makeLine(row, order)),
      ...(remaining > 0 ? [{...row, quantity:remaining}] : []),
    ]
  })
}
