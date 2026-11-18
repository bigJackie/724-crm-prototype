import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import {quoteWorkbook,serializeQuoteWorkbook} from '../src/lib/quote/quote-workbook.js'
import {taxSplit} from '../src/lib/quote/pricing.js'
const disk=new Map()
globalThis.window={localStorage:{getItem:key=>disk.get(key)??null,setItem:(k,v)=>disk.set(k,v),removeItem:key=>disk.delete(key)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>disk.get(key)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
const maint={lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}
check('商机与工单均选填，维保维修可独立创建发出，负责人显示横线且创建人独立留存',()=>{
 Mock.saveQuotePolicy({defaultCoef:100})
 const rc=Mock.quoteEnums().data.repairCodes[0]
 for(const [quoteType,line] of [['MAINT',maint],['REPAIR',{lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:rc.repairCode,quantity:1,coefficient:100}]]){
  setCurrentUserId(1005)
  const result=Mock.saveQuote({quoteType,customerName:'独立报价回归',lines:[line]});assert.equal(result.code,200,result.msg)
  const created=result.data;assert.equal(created.opportunityId,null);assert.equal(created.salesOwnerName,'-');assert.equal(created.salesOwnerId,null);assert.equal(created.createByName,'卢聪');assert.ok(!created.workOrderNo)
  assert.equal(Mock.issueQuote(created.quoteNo).code,200)
  setCurrentUserId(1006);assert.equal(Mock.getQuote(created.quoteNo).code,403)
  setCurrentUserId(1009)
  const wb=quoteWorkbook([Mock.getQuote(created.quoteNo).data],Mock.quoteEnums().data)
  const rows=XLSX.utils.sheet_to_json(wb.Sheets.报价基础信息,{header:1})
  assert.equal(rows[1][9],'-')
 }
 assert.ok(!Mock.listQuotes({}).filterOptions.salesOwners.includes('-'))
})
check('非法商机关联仍拒绝且不改变原数据',()=>{
 const before=stored()
 for(const opportunityId of [999999,'bad',-1,0,1.5]){assert.notEqual(Mock.saveQuote({opportunityId,quoteType:'MAINT',customerName:'关联回归客户',lines:[maint]}).code,200);assert.equal(stored(),before)}
 setCurrentUserId(1007);assert.equal(Mock.saveQuote({opportunityId:9204,quoteType:'MAINT',customerName:'越界关联客户',lines:[maint]}).code,403);assert.equal(stored(),before);setCurrentUserId(1009)
})
check('助理代录保留最小商机目录，绑定不授予商机详情权限',()=>{
 setCurrentUserId(1010)
 const opp=Mock.listQuoteOpportunities().rows.find(o=>o.oppId===9201);assert.ok(opp);assert.equal(opp.amount,undefined)
 assert.equal(Mock.getOpportunity(9201).code,403)
 const r=Mock.saveQuote({opportunityId:9201,quoteType:'MAINT',projectName:'助理代录',customerName:'代录责任链客户',lines:[maint]});assert.equal(r.code,200,r.msg)
 assert.equal(r.data.salesOwnerName,'卢聪');assert.equal(Mock.getOpportunity(9201).code,403)
 setCurrentUserId(1009)
})
const created=Mock.saveQuote({opportunityId:9201,quoteType:'MAINT',projectName:'星河集群维保',customerName:'星河测试客户',lines:[maint,{...maint,quantity:2,taxRateBp:1300}]})
assert.equal(created.code,200,created.msg)
let q=created.data
check('销售负责人来自商机，录入人独立保留；绑定责任链快照',()=>{
 assert.equal(q.salesOwnerName,'卢聪');assert.equal(q.createByName,'系统管理员');assert.equal(q.opportunitySnapshot.ownerId,1005);assert.equal(q.opportunitySnapshot.opportunityId,9201);assert.ok(q.opportunitySnapshot.leadId)
})
check('已绑定后不可切换、清空；修订也保留绑定和责任快照',()=>{
 const before=stored()
 for(const id of [9204,null,'']){assert.notEqual(Mock.saveQuote({...q,opportunityId:id}).code,200);assert.equal(stored(),before)}
})
check('每行默认6%，混合税率按行倒拆并汇总到分，试算和保存相同',()=>{
 const input=[maint,{...maint,quantity:2,taxRateBp:1300}]
 const r=Mock.priceQuoteLines({quoteType:'MAINT',lines:input});assert.equal(r.code,200)
 assert.deepEqual(q.taxRatesBp,[600,1300]);assert.equal(q.lines[0].taxRateBp,600)
 for(const line of q.lines){const split=taxSplit(BigInt(line.lineAmountFen),line.taxRateBp);assert.equal(line.taxFen,Number(split.taxAmountFen));assert.equal(line.amountExclTaxFen,Number(split.amountExclTaxFen));assert.equal(line.taxFen+line.amountExclTaxFen,line.lineAmountFen)}
 assert.equal(q.taxFen,q.lines.reduce((sum,line)=>sum+line.taxFen,0));assert.equal(q.amountExclTaxFen+q.taxFen,q.amountInclTaxFen)
 assert.equal(r.data.summary.taxFen,q.taxFen);assert.equal(r.data.summary.amountInclTaxFen,q.amountInclTaxFen)
 assert.ok(r.data.lines.every(line=>line.priceAsOfAt&&line.pricedAt))
})
check('零税率合法，空值与越界税率失败不改变记录',()=>{
 const r=Mock.priceQuoteLines({quoteType:'MAINT',lines:[{...maint,taxRateBp:0}]});assert.equal(r.code,200);assert.equal(r.data.lines[0].taxFen,0)
 const before=stored()
 for(const rate of [null,'',-1,10001,600.5]){assert.notEqual(Mock.saveQuote({...q,lines:[{...maint,taxRateBp:rate}]}).code,200);assert.equal(stored(),before)}
})
check('维保默认365天，维修默认90天',()=>{
 const days=(from,to)=>(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000
 assert.equal(days(q.validFrom,q.validTo),365)
 const rc=Mock.quoteEnums().data.repairCodes[0]
 const repair=Mock.saveQuote({opportunityId:9201,quoteType:'REPAIR',projectName:'维修90天',customerName:'有效期客户',lines:[{lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:rc.repairCode,quantity:1,coefficient:100}]})
 assert.equal(repair.code,200);assert.equal(days(repair.data.validFrom,repair.data.validTo),90)
})
check('四项独立模糊筛选且销售用商机负责人，不用录入人',()=>{
 assert.equal(Mock.listQuotes({quoteNo:q.quoteNo.slice(-5),customer:'星河',project:'集群',salesOwner:'卢'}).rows[0].quoteNo,q.quoteNo)
 assert.equal(Mock.listQuotes({project:'星河',salesOwner:'系统管理员'}).total,0)
 assert.ok(Mock.listQuotes({}).filterOptions.salesOwners.includes('卢聪'))
})
let newCode
check('新增型号维修代码无需维保矩阵或市场价，直接取维修价格',()=>{
 const model=Mock.saveQuoteModel({seriesFamily:'X',modelPart:'700',modelName:'维修独立型号'});assert.equal(model.code,200)
 const r=Mock.saveRepairCode({createNew:true,scope:'MODEL',modelCode:'X700',faultSymptom:'型号专用维修',workDaysMin:1,workDaysMax:3,stdPriceFen:123456});assert.equal(r.code,200,r.msg);newCode=r.data
 assert.ok(Mock.quoteEnums().data.repairCodes.some(row=>row.repairCode===newCode.repair_code))
 const priced=Mock.priceQuoteLines({quoteType:'REPAIR',lines:[{lineType:'REPAIR_ITEM',modelCode:'X700',repairCode:newCode.repair_code,quantity:1,coefficient:100}]})
 assert.equal(priced.code,200,priced.msg);assert.equal(priced.data.lines[0].unitPriceStdFen,123456)
 assert.equal(priced.data.lines[0].taxRateBp,600);assert.ok(priced.data.lines[0].priceAsOfAt)
})
check('待生效维修代码不出现在可选项，取价错误有正确维修原因',()=>{
 const later=Mock.saveRepairCode({createNew:true,scope:'MODEL',modelCode:'X700',faultSymptom:'未来维修代码',workDaysMin:1,workDaysMax:3,stdPriceFen:88888,effectiveAt:'2099-01-01 00:00:00'});assert.equal(later.code,200)
 assert.ok(!Mock.quoteEnums().data.repairCodes.some(row=>row.repairCode===later.data.repair_code))
 const r=Mock.priceQuoteLines({quoteType:'REPAIR',lines:[{lineType:'REPAIR_ITEM',modelCode:'X700',repairCode:later.data.repair_code,quantity:1,coefficient:100}]});assert.notEqual(r.code,200);assert.match(r.msg,/维修报价代码/);assert.ok(!r.msg.includes('该年限/档位'));assert.equal(r.lineNo,1)
})
check('基础信息单表每张报价一行，金额为数值，包含创建人且不展开明细',()=>{
 const original=Mock.getQuote(q.quoteNo).data
 const second={...original,quoteNo:'EXPORT-SECOND',opportunityId:null,oppNo:'',salesOwnerName:'-',workOrderNo:'QY-B-20261118-01-C-1'}
 const read=XLSX.read(serializeQuoteWorkbook(quoteWorkbook([original,second],Mock.quoteEnums().data)),{type:'array'})
 assert.deepEqual(read.SheetNames,['报价基础信息'])
 const sheet=read.Sheets.报价基础信息,rows=XLSX.utils.sheet_to_json(sheet,{header:1,defval:''})
 assert.equal(rows.length,3);assert.equal(rows[0].length,13)
 assert.equal(rows[1][0],q.quoteNo);assert.equal(rows[1][1],'v1');assert.equal(rows[1][5],'卢聪');assert.equal(rows[1][6],'系统管理员')
 assert.equal(rows[1][8],q.amountInclTaxFen/100);assert.equal(typeof rows[1][8],'number');assert.equal(rows[1][9],q.oppNo)
 assert.equal(rows[2][5],'-');assert.equal(rows[2][9],'-');assert.equal(rows[2][10],'QY-B-20261118-01-C-1')
 assert.ok(!rows[0].includes('维修代码'));assert.equal(sheet['!merges'],undefined);assert.equal(sheet['!autofilter'].ref,'A1:M3')
 const empty=XLSX.read(serializeQuoteWorkbook(quoteWorkbook([],{})),{type:'array'});assert.equal(empty.Sheets.报价基础信息['!ref'],'A1:M1')
})
check('发出后税率税额冻结，修订继承原税率和不可更改的商机关联',()=>{
 assert.equal(Mock.issueQuote(q.revisionRef).code,200);const frozen=Mock.getQuote(q.revisionRef).data
 const r=Mock.createQuoteRevision(q.revisionRef,{reason:'税率版本回归',rowVersion:frozen.rowVersion});assert.equal(r.code,200);assert.deepEqual(r.data.opportunitySnapshot,frozen.opportunitySnapshot);assert.deepEqual(r.data.taxRatesBp,[600,1300])
 assert.deepEqual(Mock.getQuote(q.revisionRef).data.lines,frozen.lines)
 const before=stored();assert.notEqual(Mock.saveQuote({...r.data,quoteNo:r.data.revisionRef,opportunityId:9204}).code,200);assert.equal(stored(),before)
})
console.log(`PASS ${count}/${count}：商机绑定、人员筛选、税率、有效期、维修取价和单表导出`)
