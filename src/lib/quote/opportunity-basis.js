export function modelTotals(rows, key = 'model') {
  const totals = new Map()
  for (const row of rows || []) {
    const model = String(row[key] || '').trim().toUpperCase()
    if (model) totals.set(model, (totals.get(model) || 0) + (Number(row.quantity) || 0))
  }
  return totals
}

export function quoteOpportunityBasis(opportunity) {
  const products = opportunity.products?.length ? opportunity.products : [{ model: opportunity.model, quantity: opportunity.quantity }]
  return {
    companyId: opportunity.service_company_id || '',
    projectName: opportunity.opp_name || '',
    customerCode: opportunity.customer_code || opportunity.customerCode || '',
    customerName: opportunity.customer_name || opportunity.customerName || '',
    taxRateBp: Number(opportunity.tax_rate_bp ?? 600),
    products: [...modelTotals(products)].sort(([a], [b]) => a.localeCompare(b)).map(([model, quantity]) => ({ model, quantity })),
  }
}

export function quantityDifferences(products, lines) {
  const requested = modelTotals(products)
  const quoted = modelTotals(lines, 'modelCode')
  return [...new Set([...requested.keys(), ...quoted.keys()])].map(model => ({
    model, requested: requested.get(model) || 0, quoted: quoted.get(model) || 0,
  })).filter(row => row.requested !== row.quoted)
}

export function planOverflowCleanup(differences, lines, editedRows, hasContent) {
  const changes = new Map()
  for (const { model, requested, quoted } of differences) {
    if (quoted <= requested) continue
    const rows = lines.filter(row => row.modelCode === model)
    const retained = requested > 0
      ? rows.find(row => row.uid === editedRows.get(model)) || rows.find(hasContent) || rows[0]
      : null
    let remaining = quoted
    if (retained && retained.quantity > requested) {
      changes.set(retained.uid, requested)
      remaining -= Number(retained.quantity) - requested
    }
    const candidates = rows.filter(row => row !== retained).reverse()
      .sort((a, b) => Number(hasContent(a)) - Number(hasContent(b)))
    for (const row of candidates) {
      if (remaining <= requested) break
      changes.set(row.uid, null)
      remaining -= Number(row.quantity)
    }
  }
  return changes
}

export function defaultQuoteServiceYears(bands) {
  return bands.length ? Math.min(...bands.map(band => Number(band.min))) : 1
}

export function syncQuoteQuantities(products, lines, makeLine, { dropRemoved = false } = {}) {
  const totals = modelTotals(products)
  const retained = lines.filter(row => Number(row.quantity) > 0 && (!dropRemoved || totals.has(row.modelCode)))
  const existing = modelTotals(retained, 'modelCode')
  for (const [model, quantity] of totals) {
    const remaining = quantity - (existing.get(model) || 0)
    if (remaining > 0) retained.push(makeLine(model, remaining))
  }
  return retained
}

export function quoteLineReady(line, quoteType) {
  if (!line.modelCode || !(Number(line.quantity) > 0)) return false
  const years = Number(line.serviceYears)
  return quoteType === 'REPAIR' ? Boolean(line.repairCode) : Boolean(line.levelCode && Number.isInteger(years) && years > 0)
}
