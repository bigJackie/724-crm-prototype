import assert from 'node:assert/strict'
import fs from 'node:fs'
import * as XLSX from 'xlsx/xlsx.mjs'
import catalog from './fixtures/repair-catalog-analysis.json' with {type:'json'}
import {inspectRepairWorkbook,normalizeRepairFault} from '../src/lib/quote/repair-catalog.js'
import {appendRepairFaultDefaults,rollbackCancelledRepairCatalog} from '../src/mock/repair-fault-defaults.js'
const disk=new Map();globalThis.window={localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js'),{setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
let count=0;function check(name,fn){fn();count++;console.log('PASS '+name)}
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>disk.get(key)
check('实际源文件五页完整解析，合并名称补齐，211行、71缺码、18组重码和工期归一',()=>{
 const report=inspectRepairWorkbook(XLSX.read(fs.readFileSync(new URL('./fixtures/repair-leadtime-20261110.xlsx',import.meta.url)),{type:'buffer'}))
 assert.deepEqual(report.rows,catalog.rows);assert.equal(report.total,211);assert.equal(report.missingCodes,71);assert.equal(Object.keys(report.duplicateCodes).length,18);assert.equal(report.invalidDays,0)
 assert.ok(report.rows.every(row=>row.itemName&&row.daysMin>0&&row.daysMax>=row.daysMin))
 assert.ok(report.rows.some(row=>row.rawDays==='7-15天'&&row.daysMin===7&&row.daysMax===15));assert.ok(report.rows.some(row=>row.rawDays==='3'&&row.daysMin===3&&row.daysMax===3))
})
check('只初始化故障现象，不导入任何维修代码、价格或型号',()=>{
 assert.equal(Mock.listRepairCodes().rows.length,9);assert.equal(Mock.quoteEnums().data.allModels.length,10)
 assert.ok(Mock.listRepairCodes().rows.every(row=>!row.catalog_source_id));assert.ok(Mock.quoteEnums().data.allModels.every(row=>!row.catalog_source))
})
check('60个故障选项、格式及等义词归纳，拒绝重复名称',()=>{
 const faults=Mock.listQuoteRepairFaults().rows;assert.equal(faults.length,60);assert.equal(new Set(faults.map(f=>f.name)).size,60)
 assert.equal(normalizeRepairFault('GPU 更换'),'GPU更换');assert.equal(normalizeRepairFault('更换GPU'),'GPU更换')
 assert.equal(Mock.saveQuoteRepairFault({name:' GPU 更换 '}).code,500)
})
check('重复初始化保留已编辑/停用字典，只回退取消导入的数据且保护已有引用',()=>{
 const codes=[{repair_code:'LEGACY',fault_symptom:'GPU 更换',std_price_fen:777}],policy={}
 appendRepairFaultDefaults({codes,policy});policy.repair_faults[0].status='DISABLED';const before=JSON.stringify(codes)
 assert.deepEqual(appendRepairFaultDefaults({codes,policy}),{added:0});assert.equal(policy.repair_faults[0].status,'DISABLED');assert.equal(JSON.stringify(codes),before)
 const imported=[...codes,{repair_code:'IMPORTED',model_code:'B3SXM6',catalog_source_id:'repair-20261110-v1:1',created_by:'内置维修工期目录'},{repair_code:'USED',model_code:'GB3CT',catalog_source_id:'repair-20261110-v1:2',created_by:'内置维修工期目录'}]
 const models=[{model_code:'B300'},{model_code:'B3SXM6',catalog_source:'repair-20261110-v1'},{model_code:'GB3CT',catalog_source:'repair-20261110-v1'}]
 const result=rollbackCancelledRepairCatalog({models,codes:imported,policy:{},quotes:[{lines:[{repairCode:'USED',modelCode:'GB3CT'}]}]})
 assert.equal(result.removedCodes,1);assert.equal(result.removedModels,1);assert.equal(imported[0].std_price_fen,777);assert.ok(imported.some(row=>row.repair_code==='USED'));assert.ok(models.some(row=>row.model_code==='B300'))
})
check('故障配置遵循先停用再改删，引用保护，权限及失败逐字不改',()=>{
 const referenced=Mock.listQuoteRepairFaults().rows.find(f=>f.references>0);let before=stored()
 assert.notEqual(Mock.saveQuoteRepairFault({id:referenced.id,name:'不应修改'}).code,200);assert.equal(stored(),before)
 assert.equal(Mock.setQuoteRepairFaultStatus({id:referenced.id,enabled:false}).code,200);before=stored();assert.notEqual(Mock.deleteQuoteRepairFault({id:referenced.id}).code,200);assert.equal(stored(),before)
 assert.equal(Mock.saveQuoteRepairFault({name:'测试独立故障现象'}).code,200);const added=Mock.listQuoteRepairFaults().rows.find(f=>f.name==='测试独立故障现象')
 assert.equal(Mock.setQuoteRepairFaultStatus({id:added.id,enabled:false}).code,200);assert.equal(Mock.saveQuoteRepairFault({id:added.id,name:'修改后的独立故障'}).code,200);assert.equal(Mock.deleteQuoteRepairFault({id:added.id}).code,200)
 setCurrentUserId(1005);before=stored();assert.equal(Mock.saveQuoteRepairFault({name:'越权故障新增'}).code,403);assert.equal(Mock.setQuoteRepairFaultStatus({id:referenced.id,enabled:true}).code,403);assert.equal(stored(),before)
})
check('旧代码在故障现象改名后仍保留引用保护，恢复默认后字典与引用完整',()=>{
 setCurrentUserId(1009)
 const fault=Mock.listQuoteRepairFaults().rows.find(f=>f.name==='GPU更换')
 const codes=Mock.listRepairCodes({includeHistory:true}).rows.filter(row=>row.fault_catalog_id===fault.id)
 assert.ok(codes.length>0)
 assert.equal(Mock.setQuoteRepairFaultStatus({id:fault.id,enabled:false}).code,200)
 assert.equal(Mock.saveQuoteRepairFault({id:fault.id,name:'GPU更换（字典改名回归）'}).code,200)
 assert.equal(Mock.listQuoteRepairFaults().rows.find(f=>f.id===fault.id).references,codes.length)
 const before=stored();assert.notEqual(Mock.deleteQuoteRepairFault({id:fault.id}).code,200);assert.equal(stored(),before)
 assert.equal(Mock.listRepairCodes({includeHistory:true}).rows.find(row=>row.id===codes[0].id).fault_symptom,codes[0].fault_symptom)
 assert.equal(Mock.restoreQuoteDefaults().code,200)
 assert.equal(Mock.listQuoteRepairFaults().rows.length,60)
 assert.ok(Mock.listRepairCodes().rows.every(code=>Number.isInteger(code.fault_catalog_id)))
 assert.equal(Mock.listRepairCodes().rows.length,9);assert.equal(Mock.quoteEnums().data.allModels.length,10)
})
check('维修代码多选按 ID 保存，复制、取价和已发快照保留全部故障',()=>{
 const faults=Mock.listQuoteRepairFaults().rows.filter(f=>f.status==='ENABLED').slice(0,2)
 const faultIds=faults.map(f=>f.id), names=faults.map(f=>f.name).join('、')
 const input={createNew:true,scope:'ALL',faultIds,workDaysMin:1,workDaysMax:3,effectiveAt:'2026-01-01 00:00:00'}
 const before=stored()
 for(const invalid of [[],[999999],null]){
  assert.equal(Mock.saveRepairCode({...input,faultIds:invalid}).field,'faultIds')
  assert.equal(stored(),before)
 }
 const saved=Mock.saveRepairCode(input)
 assert.equal(saved.code,200,saved.msg)
 assert.deepEqual(saved.data.fault_catalog_ids,faultIds)
 assert.equal(saved.data.fault_symptom,names)
 const copy=Mock.saveRepairCodeCopy({sourceId:saved.data.id,targetModelCode:'H100',effectiveAt:input.effectiveAt})
 assert.equal(copy.code,200,copy.msg)
 assert.deepEqual(copy.data.fault_catalog_ids,faultIds)
 assert.equal(copy.data.fault_symptom,names)
 setCurrentUserId(1005)
 assert.equal(Mock.quoteEnums().data.repairCodes.find(row=>row.repairCode===saved.data.repair_code).faultSymptom,names)
 assert.equal(Mock.saveRepairCode(input).code,403)
 const quote=Mock.saveQuote({opportunityId:9201,quoteType:'REPAIR',customerName:'故障快照回归',lines:[{lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:saved.data.repair_code,quantity:1,coefficient:100}]})
 assert.equal(quote.code,200,quote.msg)
 assert.equal(quote.data.lines[0].unitPriceStdFen,100000)
 assert.equal(quote.data.lines.length,1)
 assert.equal(Mock.issueQuote(quote.data.revisionRef).code,200)
 setCurrentUserId(1009)
 assert.equal(Mock.setQuoteRepairFaultStatus({id:faults[1].id,enabled:false}).code,200)
 const disabled=stored()
 assert.equal(Mock.saveRepairCode(input).field,'faultIds')
 assert.equal(Mock.deleteQuoteRepairFault({id:faults[1].id}).code,500)
 assert.equal(stored(),disabled)
 assert.equal(Mock.setRepairCodeStatus({repairCode:saved.data.repair_code,status:'DISABLED',reason:'改选故障回归'}).code,200)
 const updated=Mock.saveRepairCode({...input,createNew:false,repairCode:saved.data.repair_code,faultIds:[faultIds[0]],effectiveAt:'2099-01-01 00:00:00'})
 assert.equal(updated.code,200,updated.msg)
 assert.equal(Mock.getQuote(quote.data.revisionRef).data.lines[0].faultSymptom,names)
})
console.log(`PASS ${count}/${count}：源文件归纳、故障字典与取消导入保护`)
