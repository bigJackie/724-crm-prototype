import assert from 'node:assert/strict'
import { repairExportRows } from '../src/lib/quote/repair-export.js'
import { beijingTime } from '../src/date.js'
const mem = new Map()
globalThis.window = { localStorage: { getItem:k=>mem.get(k)??null, setItem:(k,v)=>mem.set(k,v), removeItem:k=>mem.delete(k) } }
const { default:Mock } = await import('../src/mock/index.js')
const { setCurrentUserId } = await import('../src/mock/engine.js')
setCurrentUserId(1009)
let pass=0
const check=(label,fn)=>{fn();pass++;console.log('PASS '+label)}
const now=beijingTime(new Date())
const base={createNew:true,scope:'ALL',faultSymptom:'回归验证故障',workDaysMin:1,workDaysMax:3,effectiveAt:'2026-01-01 00:00:00'}
const preview=Mock.previewRepairCode({scope:'ALL'})
check('通用编号按 ALL 三位流水且预览不占号',()=>{
 assert.equal(preview.data.repairCode,'AXNV-ALL-001')
 assert.equal(Mock.previewRepairCode({scope:'ALL'}).data.repairCode,preview.data.repairCode)
})
const first=Mock.saveRepairCode({...base,repairCode:preview.data.repairCode})
const second=Mock.saveRepairCode({...base,repairCode:preview.data.repairCode})
check('并发旧预览在写入口重算号码且默认一千元',()=>{
 assert.equal(first.code,200);assert.equal(second.code,200)
 assert.equal(first.data.repair_code,'AXNV-ALL-001');assert.equal(second.data.repair_code,'AXNV-ALL-002')
 assert.equal(first.data.std_price_fen,100000)
})
check('维修时限必填、整数、范围与先后顺序',()=>{
 for(const range of [{workDaysMin:null},{workDaysMax:null},{workDaysMin:4,workDaysMax:3},{workDaysMin:0},{workDaysMax:366},{workDaysMin:1.5}]) assert.equal(Mock.saveRepairCode({...base,...range}).field,'workDays')
})
const model=Mock.quoteEnums().data.allModels.find(row=>row.status==='ENABLED')
const scoped=Mock.saveRepairCode({...base,scope:'MODEL',modelCode:model.model_code})
check('指定型号按系列和型号自动编号',()=>{assert.equal(scoped.code,200);assert.equal(scoped.data.repair_code,`AXNV-${model.series_family}-${model.model_part}-001`)})
check('不可复制到自己且不改变数据',()=>{
 const snapshot=JSON.stringify(Mock.listRepairCodes().rows)
 assert.equal(Mock.saveRepairCodeCopy({sourceId:scoped.data.id,targetModelCode:model.model_code}).field,'modelCode')
 assert.equal(Mock.saveRepairCodeCopy({sourceId:scoped.data.id,targetModelCode:model.model_code.toLowerCase()}).field,'modelCode')
 assert.equal(JSON.stringify(Mock.listRepairCodes().rows),snapshot)
})
const target=Mock.quoteEnums().data.allModels.find(row=>row.status==='ENABLED'&&row.model_code!==model.model_code)
const copied=Mock.saveRepairCodeCopy({sourceId:scoped.data.id,targetModelCode:target.model_code,effectiveAt:now})
check('复制到其他型号保留时限与报价并生成新号',()=>{
 assert.equal(copied.code,200);assert.equal(copied.data.repair_code,`AXNV-${target.series_family}-${target.model_part}-001`)
 assert.equal(copied.data.std_price_fen,scoped.data.std_price_fen)
 assert.equal(copied.data.work_days_min,1);assert.equal(copied.data.work_days_max,3)
})
assert.equal(Mock.setRepairCodeStatus({repairCode:first.data.repair_code,status:'DISABLED',reason:'回归改价前停用'}).code,200)
const secondVersion=Mock.saveRepairCode({...base,createNew:false,repairCode:first.data.repair_code,stdPriceFen:100000,effectiveAt:'2026-02-01 00:00:00'})
assert.equal(secondVersion.code,200)
assert.equal(secondVersion.data.status,'DISABLED')
assert.equal(Mock.setRepairCodeStatus({repairCode:first.data.repair_code,status:'ENABLED'}).code,200)
const quote=Mock.saveQuote({opportunityId:9201,quoteType:'REPAIR',customerName:'维修快照回归',lines:[{lineType:'REPAIR_ITEM',repairCode:first.data.repair_code,quantity:1,coefficient:100}]})
check('新编号贯通维修报价取价与发出',()=>{assert.equal(quote.code,200);assert.equal(quote.data.amountInclTaxFen,100000);assert.equal(Mock.issueQuote(quote.data.quoteNo).code,200)})
const snapshot=JSON.stringify(Mock.getQuote(quote.data.quoteNo).data.lines)
setCurrentUserId(1005)
check('销售无删除权限且数据不变',()=>{const old=JSON.stringify(Mock.listRepairCodes().rows);const denied=Mock.deleteRepairCode({repairCode:first.data.repair_code});assert.equal(denied.code,403);assert.equal(denied.cap,'quote.repair.delete');assert.equal(JSON.stringify(Mock.listRepairCodes().rows),old)})
setCurrentUserId(1004)
check('销售负责人可软删除，保留已发报价快照',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:first.data.repair_code,status:'DISABLED',reason:'回归删除前停用'}).code,200)
 assert.equal(Mock.deleteRepairCode({repairCode:first.data.repair_code}).code,200)
 assert.ok(!Mock.listRepairCodes().rows.some(row=>row.repair_code===first.data.repair_code))
 const stored=JSON.parse(mem.get(`crm-mock:v${Mock.storageVersion}:crm`)).QUOTE_REPAIR_CODES.filter(row=>row.repair_code===first.data.repair_code)
 assert.equal(stored.length,2);assert.ok(stored.every(row=>row.status==='DELETED'))
 setCurrentUserId(1009)
 assert.equal(JSON.stringify(Mock.getQuote(quote.data.quoteNo).data.lines),snapshot)
 assert.ok(!Mock.quoteEnums().data.repairCodes.some(row=>row.repairCode===first.data.repair_code))
 assert.equal(Mock.quoteOperationLogs().at(-1).action,'DELETE_REPAIR_CODE')
})
check('管理员可删除且删除后流水不复用',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:second.data.repair_code,status:'DISABLED',reason:'回归删除前停用'}).code,200)
 assert.equal(Mock.deleteRepairCode({repairCode:second.data.repair_code}).code,200)
 assert.equal(Mock.previewRepairCode({scope:'ALL'}).data.repairCode,'AXNV-ALL-003')
})
const legacy=Mock.listRepairCodes().rows.find(row=>/^AXNV-[A-Z0-9]+-[A-Z0-9]+-\d{4}$/.test(row.repair_code)&&row.scope!=='MODEL')
check('历史旧格式代码仍可追加版本',()=>{
 assert.equal(Mock.setRepairCodeStatus({repairCode:legacy.repair_code,status:'DISABLED',reason:'回归旧代码改价'}).code,200)
 const r=Mock.saveRepairCode({repairCode:legacy.repair_code,faultSymptom:legacy.fault_symptom,stdPriceFen:legacy.std_price_fen,workDaysMin:1,workDaysMax:2,effectiveAt:'2099-01-01 00:00:00',scope:legacy.scope||'ALL'})
 assert.equal(r.code,200);assert.equal(r.data.repair_code,legacy.repair_code)
})
check('导出表头、范围、状态为中文，报价金额转元',()=>{
 const exported=repairExportRows([scoped.data,copied.data])
 assert.equal(exported[0][0],'报价代码');assert.equal(exported[1][1],'指定型号');assert.equal(exported[1][7],1000);assert.equal(exported[1][9],'启用')
})
check('历史四位流水达到999时不重用编号且写入失败不改数据',()=>{
 const key=`crm-mock:v${Mock.storageVersion}:crm`,data=JSON.parse(mem.get(key))
 data.QUOTE_REPAIR_CODES.push({...data.QUOTE_REPAIR_CODES[0],id:999999,repair_code:'AXNV-ALL-0999',status:'DELETED'})
 mem.set(key,JSON.stringify(data));Mock.saveQuotePolicy({defaultCoef:100})
 const before=mem.get(key)
 assert.match(Mock.previewRepairCode({scope:'ALL'}).msg,/三位流水已用尽/)
 assert.notEqual(Mock.saveRepairCode(base).code,200);assert.equal(mem.get(key),before)
})
console.log(`PASS ${pass}/${pass}：维修代码、权限、复制、取价与导出`)
