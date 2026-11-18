import * as XLSX from 'xlsx'

/** 数据层已完成取价；此处只做工作簿结构、金额显示单位和中文列头。 */
export function createRateWorkbook(data) {
  const workbook = XLSX.utils.book_new()
  const rates = data.rows.map(row => ({
    型号: row.modelCode,
    使用年限区间: row.ageBand,
    服务档位: row.levelName,
    计价方式: row.error ? '未配置' : row.priceMode === 'FIXED_UNIT_PRICE' ? '固定单价' : '整机市场价费率',
    '费率（%）': row.error || row.priceMode === 'FIXED_UNIT_PRICE' ? '不适用' : Number(row.rateE6) / 10000,
    '单价（元/台/年，原价）': row.error ? '未配置' : Number(row.unitPriceFen) / 100,
    费率生效时间: row.rateEffectiveAt || '未配置',
    市场价生效时间: row.priceMode === 'FIXED_UNIT_PRICE' ? '不依赖市场价' : data.currentPrice?.effective_at || '未配置',
    取价时间: data.asof,
  }))
  const market = (data.effectivePrices || (data.currentPrice ? [data.currentPrice] : [])).map(price => ({
    型号: data.modelCode, 状态: price.id === data.currentPrice?.id ? '当前生效' : '历史价格',
    '市场价（元）': Number(price.market_price_fen) / 100,
    '市场价（万元）': Number(price.market_price_fen) / 1000000,
    生效时间: price.effective_at, 创建人: price.created_by || '—', 取价时间: data.asof,
  }))
  if (!market.length) market.push({ 型号: data.modelCode, 状态: '无已生效市场价', '市场价（元）': '未配置', '市场价（万元）': '未配置', 生效时间: '—', 创建人: '—', 取价时间: data.asof })
  const rateSheet = XLSX.utils.json_to_sheet(rates)
  const priceSheet = XLSX.utils.json_to_sheet(market)
  rateSheet['!cols'] = [12,18,18,22,14,26,22,24,22].map(wch => ({ wch }))
  priceSheet['!cols'] = [12,24,20,20,22,18,22].map(wch => ({ wch }))
  for (let row = 2; row <= rates.length + 1; row++) {
    for (const column of ['F']) if (typeof rateSheet[`${column}${row}`]?.v === 'number') rateSheet[`${column}${row}`].z = '#,##0.00'
  }
  for (let row = 2; row <= market.length + 1; row++) {
    for (const column of ['C', 'D']) if (typeof priceSheet[`${column}${row}`]?.v === 'number') priceSheet[`${column}${row}`].z = column === 'C' ? '#,##0.00' : '#,##0.######'
  }
  rateSheet['!autofilter'] = { ref: rateSheet['!ref'] }
  XLSX.utils.book_append_sheet(workbook, rateSheet, '维保费率与单价')
  XLSX.utils.book_append_sheet(workbook, priceSheet, '当前生效市场价')
  return workbook
}
