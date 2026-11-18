import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { createRateWorkbook } from '../src/lib/quote/rate-workbook.js'
import { beijingTime } from '../src/quote-display.js'
const mem = new Map()
globalThis.window = { localStorage: { getItem: k => mem.get(k) ?? null, setItem: (k,v) => mem.set(k,v), removeItem: k => mem.delete(k) } }
const { default: Mock } = await import('../src/mock/index.js')
const { setCurrentUserId } = await import('../src/mock/engine.js')
setCurrentUserId(1009)
const now = () => beijingTime(new Date())
let passed = 0
const check = (label, fn) => { fn(); passed++; console.log('PASS ' + label) }
const future = seconds => beijingTime(new Date(Date.now() + seconds * 1000))
const current = Mock.listPriceVersions(3).data.currentPrice
const save = (at, fen) => Mock.savePriceVersion({ modelId: 3, effectiveAt: at, marketPriceFen: fen })
const before = JSON.stringify(Mock.listPriceVersions(3).rows)
check('最近待生效版本拒绝与当前同价且不改数据', () => {
  assert.equal(save(future(3600), current.market_price_fen).field, 'marketPriceFen')
  assert.equal(JSON.stringify(Mock.listPriceVersions(3).rows), before)
})
const next = save(future(3600), current.market_price_fen + 1000000)
check('最近待生效版本允许不同价格', () => assert.equal(next.code, 200))
const later = save(future(7200), current.market_price_fen)
check('较晚版本允许回到当前价格', () => assert.equal(later.code, 200))
check('当前生效版本不能删除且不改数据', () => {
  const snapshot = JSON.stringify(Mock.listPriceVersions(3).rows)
  assert.notEqual(Mock.deletePriceVersion(current.id).code, 200)
  assert.equal(JSON.stringify(Mock.listPriceVersions(3).rows), snapshot)
})
setCurrentUserId(1005)
check('无配置权限不能删除', () => assert.equal(Mock.deletePriceVersion(next.data.id).code, 403))
setCurrentUserId(1009)
check('删除未来版本并持久化且保留留痕', () => {
  assert.equal(Mock.deletePriceVersion(next.data.id).code, 200)
  assert.ok(!Mock.listPriceVersions(3).rows.some(row => row.id === next.data.id))
  const saved = JSON.parse(mem.get(`crm-mock:v${Mock.storageVersion}:crm`))
  assert.equal(saved.QUOTE_PRICE_LIST.find(row => row.id === next.data.id).status, 'DELETED')
  assert.equal(Mock.quoteOperationLogs().at(-1).action, 'DELETE_PRICE_VERSION')
})
check('缺少市场价返回对应字段错误', () => assert.equal(save(future(4000), 0).field, 'marketPriceFen'))
check('重复时点返回日期字段错误', () => assert.equal(save(later.data.effective_at, current.market_price_fen + 999).field, 'effectiveAt'))
const old = Mock.listPriceVersions(2).data.currentPrice
const adjusted = Mock.savePriceVersion({ modelId: 2, effectiveAt: '2020-01-01 00:00:00', marketPriceFen: old.market_price_fen + 1000000 })
check('过去时间改为当前时间', () => {
  assert.equal(adjusted.code, 200)
  assert.equal(adjusted.adjustedToNow, true)
  assert.ok(adjusted.data.effective_at >= future(-5) && adjusted.data.effective_at <= now())
})
const exported = Mock.getRateMatrixExport({ modelId: 2, asof: now() })
check('导出使用当前市场价并生成单价', () => {
  assert.equal(exported.code, 200)
  assert.equal(exported.data.currentPrice.market_price_fen, adjusted.data.market_price_fen)
  assert.ok(exported.data.rows.every(row => !row.error && row.unitPriceFen > 0))
})
const wb = createRateWorkbook(exported.data)
const bytes = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
const restored = XLSX.read(bytes, { type: 'buffer' })
check('真实 xlsx 往返保留两个中文工作表', () => assert.deepEqual(restored.SheetNames, ['维保费率与单价', '当前生效市场价']))
const rates = XLSX.utils.sheet_to_json(restored.Sheets[restored.SheetNames[0]])
const market = XLSX.utils.sheet_to_json(restored.Sheets[restored.SheetNames[1]])
check('费率单价与市场价 sheet 使用同一价格时点', () => {
  assert.equal(market[0]['市场价（元）'], adjusted.data.market_price_fen / 100)
  assert.equal(rates[0]['单价（元/台/年，原价）'], exported.data.rows[0].unitPriceFen / 100)
  assert.equal(rates[0].市场价生效时间, market[0].生效时间)
  assert.ok(!('固定单价（元/台/年）' in rates[0]))
  assert.ok(!('说明' in rates[0]))
  assert.ok(market.length > 1)
  assert.ok(market.every(row => row.生效时间 <= exported.data.asof))
})
check('市场价工作表包含历史并排除未生效价格', () => {
  const pending = Mock.savePriceVersion({ modelId: 2, effectiveAt: '2099-01-01 00:00:00', marketPriceFen: adjusted.data.market_price_fen + 2000000 })
  assert.equal(pending.code, 200)
  const data = Mock.getRateMatrixExport({ modelId: 2, asof: now() }).data
  const rows = XLSX.utils.sheet_to_json(createRateWorkbook(data).Sheets['当前生效市场价'])
  assert.ok(rows.some(row => row.状态 === '当前生效'))
  assert.ok(rows.some(row => row.状态 === '历史价格'))
  assert.ok(rows.every(row => row.生效时间 <= data.asof))
  assert.ok(!rows.some(row => row.生效时间 === pending.data.effective_at))
})
const fixed = Mock.saveRateCell({ modelId: 2, ageBand: 'AGE_1_3', levelCode: 'STANDARD', priceMode: 'FIXED_UNIT_PRICE', fixedUnitPriceFen: 1234500, effectiveAt: '2030-01-01 00:00:00', exceptionReason: '导出固定单价校验' })
check('固定单价例外保留统一单价且无已删除列', () => {
  assert.equal(fixed.code, 200)
  const data = Mock.getRateMatrixExport({ modelId: 2, asof: '2030-01-01 00:00:00' }).data
  const row = XLSX.utils.sheet_to_json(createRateWorkbook(data).Sheets['维保费率与单价'])[0]
  assert.ok(!('固定单价（元/台/年）' in row))
  assert.ok(!('说明' in row))
  assert.equal(row.计价方式, '固定单价')
  assert.equal(row['单价（元/台/年，原价）'], 12345)
  assert.equal(row.市场价生效时间, '不依赖市场价')
})
console.log(`PASS ${passed}/${passed}：价格策略、删除保护、Excel 双工作表`)
