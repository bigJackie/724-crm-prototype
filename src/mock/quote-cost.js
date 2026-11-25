// 模拟未税单位成本，按维修代码维护，独立于标准售价版本。
export const repairQuoteCosts = {}
const demoCosts = {
  'AXNV-H-SXMS-0001': 600000,
  'AXNV-H-SXMS-0005': 550000,
  'AXNV-B-SXMS-0001': 620000,
  'AXNV-B-SXMS-0002': 500000,
}

export function repairQuoteCost(code) {
  return (Object.hasOwn(repairQuoteCosts, code) && repairQuoteCosts[code]) || (Object.hasOwn(demoCosts, code)
    ? { unitCostFen: demoCosts[code], version: 0, demo: true }
    : null)
}

export function quoteMargin(quoteType, lines) {
  if (quoteType !== 'REPAIR') return null
  const items = lines.map((line, index) => {
    const cost = repairQuoteCost(line.repairCode)
    return {
      lineNo: line.lineNo || index + 1,
      repairCode: line.repairCode,
      quantity: line.quantity,
      amountExclTaxFen: line.amountExclTaxFen,
      unitCostFen: cost?.unitCostFen ?? null,
      costVersion: cost?.version ?? null,
      totalCostFen: cost ? cost.unitCostFen * line.quantity : null,
    }
  })
  const missingLines = items.filter(item => item.unitCostFen === null).map(item => item.lineNo)
  const amountExclTaxFen = items.reduce((sum, item) => sum + (item.amountExclTaxFen || 0), 0)
  const costSum = items.reduce((sum, item) => sum + (item.totalCostFen || 0), 0)
  const costOverflow = !Number.isSafeInteger(costSum)
  const totalCostFen = items.length && !missingLines.length && !costOverflow ? costSum : null
  const grossProfitFen = totalCostFen === null ? null : amountExclTaxFen - totalCostFen
  return {
    items, missingLines, costOverflow, amountExclTaxFen, totalCostFen, grossProfitFen,
    grossMargin: grossProfitFen !== null && amountExclTaxFen > 0 ? grossProfitFen / amountExclTaxFen : null,
  }
}
