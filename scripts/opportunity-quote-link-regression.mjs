import assert from 'node:assert/strict'
import { allocateRepairWorkOrders, groupRepairQuoteLines } from '../src/lib/quote/repair-lines.js'
import { todayStr } from '../src/date.js'
import { planOverflowCleanup, quantityDifferences, syncQuoteQuantities } from '../src/lib/quote/opportunity-basis.js'

const memory = new Map()
globalThis.window = {localStorage:{getItem:key=>memory.get(key)??null,setItem:(key,value)=>memory.set(key,value),removeItem:key=>memory.delete(key)}}
const {default:Mock} = await import('../src/mock/index.js')
const {setCurrentUserId:as} = await import('../src/mock/engine.js')
const ok = result => { assert.equal(result.code,200,result.msg); return result.data }
function approveAndIssue(ref) {
  const submitter = Mock.crmMe().data.userId
  const quote = ok(Mock.getQuote(ref))
  let reviewed = ok(Mock.submitQuoteApproval(ref, { rowVersion: quote.rowVersion }))
  try {
    as(Mock.listStaff().find(person => person.role === 'BUSINESS_CONTROL').userId)
    reviewed = ok(Mock.getQuote(ref))
    if (reviewed.approval.canEscalate) {
      reviewed = ok(Mock.updateQuoteApproval(ref, { rowVersion: reviewed.rowVersion, action: 'escalate', assigneeId:submitter===1004 ? 1009 : 1004 }))
      as(submitter === 1004 ? 1009 : 1004)
    }
    ok(Mock.updateQuoteApproval(ref, { rowVersion: reviewed.rowVersion, action: 'approve' }))
  } finally {
    as(submitter)
  }
  ok(Mock.issueQuote(ref))
  return ok(Mock.getQuote(ref))
}
const storage = () => memory.get('crm-mock:v'+Mock.storageVersion+':crm')
const save = fields => ok(Mock.saveOpportunity(fields)).opp
const detail = id => ok(Mock.getOpportunity(id)).opp
const line = (quantity, fields={}) => ({lineType:'REPAIR_ITEM',modelCode:'H100',quantity,coefficient:100,...fields})
let count = 0
const check = (label, fn) => { fn(); count++; console.log('PASS '+label) }

as(1009)
const service = Mock.opportunityPipelineEnums().data.companies[0]
const customer = Mock.listCustomers({pageSize:100}).rows.find(row=>row.customerCode==='XN-A')
assert.ok(service && customer)
const base = {opp_name:'受控维修项目',customer_name:customer.customerName,customer_code:customer.customerCode,
  service_company_id:service.id,project_type:'维修',customer_category:'NEW_LOGO',owner_user_id:1005,
  project_source:'自主挖掘',expected_month:'2026-12',expected_week:'第三周',tax_rate_bp:600,
  expected_amount:1000,products:[{model:'H100',quantity:5}]}
const unassigned = save({...base,opp_name:'未授权维修项目'})
let opp = save({...base,business_owner_id:1007,quote_collaborator_ids:[1007]})
const saveQuote = (fields={}) => Mock.saveQuote({opportunityId:opp.oppId,quoteType:'REPAIR',...fields})
let quote
check('商务按商机授权读取和建报价，范围外拒绝且原始存档不变',()=>{
  as(1007)
  assert.equal(Mock.getOpportunity(unassigned.oppId).code,403)
  assert.ok(!Mock.listQuoteOpportunities().rows.some(row=>row.oppId===unassigned.oppId))
  const before=storage()
  assert.equal(Mock.saveQuote({opportunityId:unassigned.oppId,quoteType:'REPAIR',lines:[]}).code,403)
  assert.equal(storage(),before)
  const prefill=ok(Mock.getOpportunityQuotePrefill(opp.oppId))
  assert.equal(prefill.businessOwnerId,1007)
  assert.equal(prefill.companyId,service.id)
  assert.deepEqual(prefill.products,base.products)
  quote=ok(saveQuote({companyId:'FORGED',customerName:'伪造客户',projectName:'伪造名称',taxRateBp:1300,lines:[]}))
  assert.equal(quote.createBy,1007)
  assert.equal(quote.quoteOwnerId,1007)
  assert.equal(quote.projectName,base.opp_name)
  assert.equal(quote.customerName,customer.customerName)
  assert.equal(quote.companyId,service.id)
  assert.equal(quote.taxRateBp,600)
  assert.equal(quote.lines[0].quantity,5)
  assert.equal(Mock.issueQuote(quote.revisionRef).code,500)
})
check('两个入口共用主单且可改选授权销售，拆分自动补空行',()=>{
  assert.equal(saveQuote({lines:[]}).existingQuoteRef,quote.revisionRef)
  const before=storage()
  assert.equal(saveQuote({...quote,quoteOwnerId:1010}).field,'quoteOwnerId')
  assert.equal(storage(),before)
  quote=ok(saveQuote({...quote,quoteOwnerId:1005,lines:[line(3,{repairCode:'AXNV-H-SXMS-0001',serialNo:'前端伪造SN'})]}))
  assert.equal(quote.createBy,1007)
  assert.equal(quote.quoteOwnerId,1005)
  assert.deepEqual(quote.lines.map(row=>row.quantity),[3,2])
  assert.equal(quote.lines[0].serialNo,'')
  assert.equal(quote.lines[1].repairCode,undefined)
})
check('同一工单数量为 1，后端覆盖报价代码和 SN，缺项或超量禁止发出',()=>{
  const workOrderNo='QY-B-20261118-01-C-1'
  const before=storage()
  assert.notEqual(saveQuote({...quote,lines:[line(2,{workOrderNo})]}).code,200)
  assert.notEqual(saveQuote({...quote,lines:[line(1,{workOrderNo:'YK-A-20261117-01-C-1'})]}).code,200)
  assert.notEqual(saveQuote({...quote,lines:[line(1,{workOrderNo}),line(1,{workOrderNo})]}).code,200)
  assert.equal(storage(),before)
  quote=ok(saveQuote({...quote,lines:[line(1,{workOrderNo,repairCode:'FORGED',serialNo:'FORGED'}),line(5,{repairCode:'AXNV-H-SXMS-0001'})]}))
  assert.equal(quote.lines[0].repairCode,'AXNV-H-SXMS-0001')
  assert.equal(quote.lines[0].serialNo,'GPU-2401-0017')
  assert.deepEqual(quote.opportunityChanges.quantities,[{model:'H100',requested:5,quoted:6}])
  assert.notEqual(Mock.issueQuote(quote.revisionRef).code,200)
  quote=ok(saveQuote({...quote,lines:[quote.lines[0],line(4,{repairCode:'AXNV-H-SXMS-0001'})]}))
  assert.equal(quote.opportunityChanges,null)
  approveAndIssue(quote.revisionRef)
})
check('商机数量增加须确认，已发保留快照，新修订按现行资料补量并只重拆税',()=>{
  as(1005)
  opp=detail(opp.oppId)
  const quantityUpdate={oppId:opp.oppId,rowVersion:opp.rowVersion,products:[{model:'H100',quantity:6}],tax_rate_bp:1300}
  assert.equal(Mock.saveOpportunity(quantityUpdate).confirmQuoteChange,true)
  opp=save({...quantityUpdate,confirm_quote_change:true})
  const issued=ok(Mock.getQuote(quote.revisionRef))
  assert.equal(issued.taxRateBp,600)
  assert.deepEqual(issued.opportunityChanges.quantities,[{model:'H100',requested:6,quoted:5}])
  assert.ok(issued.opportunityChanges.fields.includes('taxRateBp'))
  quote=ok(Mock.createQuoteRevision(issued.revisionRef,{reason:'按新需求调整',rowVersion:issued.rowVersion}))
  assert.deepEqual(quote.lines.map(row=>row.quantity),[1,4,1])
  assert.equal(quote.lines[2].workOrderNo,undefined)
  assert.equal(quote.lines[2].repairCode,undefined)
  assert.equal(quote.taxRateBp,1300)
  assert.equal(quote.amountInclTaxFen,issued.amountInclTaxFen)
  assert.notEqual(quote.taxFen,issued.taxFen)
  assert.equal(ok(Mock.getQuote(issued.revisionRef)).taxRateBp,600)
})
check('保留原有登记签约，签署后锁定商机和报价',()=>{
  quote=ok(saveQuote({...quote,lines:[...quote.lines.slice(0,2),line(1,{repairCode:'AXNV-H-SXMS-0001'})]}))
  approveAndIssue(quote.revisionRef);ok(Mock.acceptQuote(quote.revisionRef))
  opp=detail(opp.oppId)
  opp=ok(Mock.saveOpportunitySigning(opp.oppId,{rowVersion:opp.rowVersion,quote_ref:quote.revisionRef,sign_date:todayStr()})).opp
  assert.equal(opp.status,'WIN')
  assert.equal(Mock.saveOpportunity({oppId:opp.oppId,rowVersion:opp.rowVersion,expected_amount:10}).code,500)
  assert.equal(Mock.createQuoteRevision(quote.revisionRef,{rowVersion:quote.rowVersion,reason:'锁定检查'}).code,500)
  assert.equal(ok(Mock.getQuote(quote.revisionRef)).status,'CONTRACTED')
  assert.equal(ok(Mock.getQuote(quote.revisionRef)).commercialLocked,true)
  as(1009)
})
check('一个代码关联两个故障，维修仍按一台一条明细和一个标准单价计价',()=>{
  const faultIds=Mock.listQuoteRepairFaults().rows.filter(row=>row.status==='ENABLED').slice(0,2).map(row=>row.id)
  const code=ok(Mock.saveRepairCode({createNew:true,scope:'MODEL',modelCode:'H100',faultIds,
    stdPriceFen:135000,workDaysMin:1,workDaysMax:2,effectiveAt:'2026-01-01 00:00:00'}))
  const repair=save({...base,opp_name:'双故障维修',products:[{model:'H100',quantity:1}]})
  const result=ok(Mock.saveQuote({opportunityId:repair.oppId,quoteType:'REPAIR',quoteOwnerId:1005,lines:[line(1,{repairCode:code.repair_code})]}))
  assert.equal(result.lines.length,1)
  assert.equal(result.lines[0].quantity,1)
  assert.equal(result.lines[0].faultSymptom,code.fault_symptom)
  assert.equal(result.amountInclTaxFen,135000)
})
check('首次存草稿锁定项目和客户，报价联系人修改不回写商机',()=>{
 const before=storage()
 assert.equal(Mock.saveOpportunity({...base,is_draft:true,opp_name:'',customer_name:''}).code,500)
 assert.equal(storage(),before)
 const draft=save({...base,opp_name:'首存草稿即锁定',is_draft:true})
 assert.equal(draft.commercial_identity_locked,true)
 assert.equal(Mock.saveOpportunity({oppId:draft.oppId,rowVersion:draft.rowVersion,is_draft:true,opp_name:'换项目'}).code,500)
 const input={opportunityId:unassigned.oppId,quoteType:'REPAIR',
   contactName:'本张报价联系人',contactPhone:'13800001111',lines:[line(5,{repairCode:'AXNV-H-SXMS-0001'})]}
 const beforeQuote=storage()
 assert.equal(Mock.saveQuote({...input,quoteOwnerId:null}).field,'quoteOwnerId')
 assert.equal(storage(),beforeQuote)
 const candidates=ok(Mock.getOpportunityQuotePrefill(unassigned.oppId)).quoteOwners
 assert.ok(candidates.some(person=>person.userId===1005))
 assert.ok(candidates.some(person=>person.userId===1007))
 const assigned=ok(Mock.saveQuote({...input,quoteOwnerId:1007}))
 assert.equal(assigned.contactName,'本张报价联系人')
 assert.equal(assigned.quoteOwnerId,1007)
 assert.equal(assigned.createBy,1009)
 as(1007)
 assert.equal(Mock.getOpportunity(unassigned.oppId).code,200)
 assert.equal(Mock.getQuote(assigned.revisionRef).code,200)
 as(1009)
 assert.notEqual(ok(Mock.getOpportunityQuotePrefill(unassigned.oppId)).contactName,'本张报价联系人')
})
check('减少需求保留原行和超量差值，移除有内容的型号需确认',()=>{
 const initial=save({...base,opp_name:'增减量提示验证',products:[{model:'H100',quantity:5},{model:'B300',quantity:1}]})
 const quote=ok(Mock.saveQuote({opportunityId:initial.oppId,quoteType:'REPAIR',quoteOwnerId:1005,
   lines:[line(5,{repairCode:'AXNV-H-SXMS-0001'}),{...line(1,{repairCode:'AXNV-B-SXMS-0001'}),modelCode:'B300'}]}))
 const current=detail(initial.oppId)
 const updates={oppId:current.oppId,rowVersion:current.rowVersion,products:[{model:'H100',quantity:4}]}
 const before=storage()
 assert.equal(Mock.saveOpportunity(updates).confirmQuoteChange,true)
 assert.equal(storage(),before)
 save({...updates,confirm_quote_change:true})
 const changed=ok(Mock.getQuote(quote.revisionRef))
 assert.deepEqual(changed.lines.map(row=>row.quantity),[5,1])
 assert.deepEqual(changed.opportunityChanges.quantities,[{model:'H100',requested:4,quoted:5},{model:'B300',requested:0,quoted:1}])
 assert.equal(Mock.issueQuote(quote.revisionRef).code,500)
})
check('超量行被删除后补空行并恢复精确数量',()=>{
 const products=[{model:'B300',quantity:5}]
 const rows=[{modelCode:'B300',quantity:4,repairCode:'原代码'},{modelCode:'B300',quantity:3,workOrderNo:'原工单'}]
 assert.deepEqual(quantityDifferences(products,rows),[{model:'B300',quoted:7,requested:5}])
 const after=syncQuoteQuantities(products,rows.slice(0,1),(modelCode,quantity)=>({modelCode,quantity}))
 assert.deepEqual(after,[rows[0],{modelCode:'B300',quantity:1}])
 assert.deepEqual(quantityDifferences(products,after),[])
})
check('从持久化的最大商机 ID 继续编号，已有主单不会被串用',()=>{
 const fixture=JSON.parse(storage())
 const other=fixture.opportunities.find(row=>row.oppId===unassigned.oppId)
 const assigned=fixture.quotes.find(row=>row.opportunityId===other.oppId)
 other.oppId=9000000
 assigned.opportunityId=other.oppId
 memory.set('crm-mock:v'+Mock.storageVersion+':crm',JSON.stringify(fixture))
 const created=save({...base,opp_name:'独立编号核验'})
 assert.equal(created.oppId,9000001)
 assert.equal(Mock.listQuotesByOpportunity(created.oppId).rows.length,0)
 assert.equal(Mock.listQuotesByOpportunity(other.oppId).rows[0].quoteNo,assigned.quoteNo)
})
check('批量清理优先保留刚编辑的行，并只删除解除超量所需的明细',()=>{
 const demand=[{model:'H100',quantity:5},{model:'B300',quantity:1}]
 const rows=[
   {uid:1,modelCode:'H100',quantity:1,workOrderNo:'保留的工单'},
   {uid:2,modelCode:'H100',quantity:4,repairCode:'刚编辑的维修代码'},
   {uid:3,modelCode:'H100',quantity:2},
   {uid:4,modelCode:'B300',quantity:1},
 ]
 const edited=new Map([['H100',2]])
 const plan=()=>planOverflowCleanup(quantityDifferences(demand,rows),rows,edited,row=>row.repairCode||row.workOrderNo)
 assert.deepEqual(plan(),new Map([[3,null]]))
 rows[1].quantity=10
 assert.deepEqual(plan(),new Map([[2,5],[3,null],[1,null]]))
 const single=[{uid:9,modelCode:'H100',quantity:12,workOrderNo:'报价明细'}]
 assert.deepEqual(planOverflowCleanup(quantityDifferences(demand,single),single,new Map(),()=>true),new Map([[9,5]]))
})
check('维保草稿自动补默认年限，配置调整后阻止旧草稿绕过校验发出',()=>{
 const maint=save({...base,opp_name:'维保使用年限',project_type:'维保'})
 const saved=ok(Mock.saveQuote({opportunityId:maint.oppId,quoteType:'MAINT',quoteOwnerId:1005,lines:[]}))
 assert.equal(saved.lines[0].serviceYears,1)
 const priced=ok(Mock.saveQuote({...saved,lines:[{...saved.lines[0],levelCode:'STANDARD'}]}))
 const bands=ok(Mock.quoteEnums()).rateAxis.ageBands
 assert.equal(Mock.saveQuoteAgeBands({rows:[{min:2,max:5}]}).code,200)
 try {
   const before=storage()
   const rejected=Mock.issueQuote(priced.revisionRef)
   assert.equal(rejected.field,'serviceYears')
   assert.equal(rejected.lineNo,1)
   assert.equal(storage(),before)
 } finally {
   assert.equal(Mock.saveQuoteAgeBands({rows:bands}).code,200)
 }
})
check('报价发出一次列出整单及各行错误，失败不新增草稿或推进商机',()=>{
 const current=save({...base,opp_name:'整单发出校验'})
 const order=ok(Mock.getMesWorkOrder('QY-B-20261118-01-C-1'))
 const input={opportunityId:current.oppId,quoteType:'REPAIR',quoteOwnerId:1005,
   contactPhone:'bad',lines:[
     line(1,{repairMode:'CODE',coefficient:45}),
     line(1,{repairMode:'ORDER'}),
     line(1,{repairMode:'ORDER',workOrderNo:order.workOrderNo,repairCode:'伪造',serialNo:''}),
     line(1,{repairMode:'ORDER',workOrderNo:order.workOrderNo,repairCode:order.repairCode,serialNo:order.serialNo}),
   ]}
 const before=storage()
 const bad=Mock.validateQuoteIssue(input)
 assert.notEqual(bad.code,200)
 for (const [lineNo,field] of [[undefined,'contactPhone'],[undefined,'quantity'],[1,'repairCode'],[1,'coefficient'],[1,'discountReason'],[2,'repairCode'],[3,'serialNo'],[3,'repairCode'],[3,'workOrderNo'],[4,'workOrderNo']]) {
   assert.ok(bad.issues.some(issue=>issue.lineNo===lineNo&&issue.field===field),`缺少 ${lineNo} / ${field}`)
 }
 assert.notEqual(Mock.issueEditedQuote(input).code,200)
 assert.equal(storage(),before)
 assert.equal(detail(current.oppId).successRate,10)
 const saved=ok(Mock.saveQuote({...input,contactPhone:'',lines:[
   line(1,{workOrderNo:order.workOrderNo}),
   line(4,{repairCode:order.repairCode}),
 ]}))
 const issued=approveAndIssue(saved.revisionRef)
 assert.equal(issued.status,'ISSUED')
 assert.equal(issued.lines[0].serialNo,order.serialNo)
 assert.equal(issued.lines[0].repairCode,order.repairCode)
 assert.equal(issued.lines[1].serialNo,'')
 assert.ok(issued.appendixSnapshot)
 assert.equal(detail(current.oppId).successRate,30)
 assert.equal(Mock.listQuotesByOpportunity(current.oppId).rows.length,1)
})
check('100 台同维修代码和计价条件的工单合并为客户版一行，内部工单明细完整',()=>{
 const same = {modelCode:'H100',repairCode:'AXNV-H-SXMS-0001',unitPriceFinalFen:100001,lineAmountFen:100001,quantity:1,taxRateBp:600}
 const lines = Array.from({length:100},(_,index)=>({...same,lineNo:index+1,workOrderNo:`ORDER-${index+1}`,serialNo:`SN-${index+1}`}))
 const excluded = [
   {...lines[0],workOrderNo:'ORDER-OTHER-RATE',taxRateBp:1300},
   {...lines[0],workOrderNo:'ORDER-OTHER-PRICE',unitPriceFinalFen:120001,lineAmountFen:120001},
   {...lines[0],workOrderNo:'ORDER-OTHER-MODEL',modelCode:'B300'},
   {...lines[0],workOrderNo:'ORDER-OTHER-REMARK',remark:'加急'},
   {...lines[0],workOrderNo:'',serialNo:'',repairCode:'AXNV-H-SXMS-0002'},
 ]
 const before = JSON.stringify(lines)
 const grouped = groupRepairQuoteLines([...lines,...excluded],600)
 assert.equal(grouped.length,6)
 assert.equal(grouped[0].quantity,100)
 assert.equal(grouped[0].lineAmountFen,10000100)
 assert.equal(grouped[0].serialNo,'100 个设备序列号')
 assert.equal(JSON.stringify(lines),before)
 assert.equal(grouped.reduce((sum,row)=>sum + row.lineAmountFen,0),[...lines,...excluded].reduce((sum,row)=>sum + row.lineAmountFen,0))
})
check('客户版合并工单和手选代码的行，保留已登记的序列号并维持原金额',()=>{
 const order = {lineNo:1,modelCode:'B300',repairCode:'AXNV-B-SXMS-0001',quantity:1,
   unitPriceFinalFen:1000000,lineAmountFen:1000000,taxRateBp:1300,workOrderNo:'工单1',serialNo:'SN-01'}
 const manual = {...order,lineNo:2,quantity:4,lineAmountFen:4000000,workOrderNo:'',serialNo:''}
 const manualSplit = {...manual,lineNo:3,quantity:2,lineAmountFen:2000000}
 const [merged] = groupRepairQuoteLines([manual,order,manualSplit],1300)
 assert.equal(groupRepairQuoteLines([manual,order,manualSplit],1300).length,1)
 assert.equal(merged.quantity,7)
 assert.equal(merged.lineAmountFen,7000000)
 assert.equal(merged.serialNo,'SN-01')
 assert.equal(groupRepairQuoteLines([manual,manualSplit],1300)[0].serialNo,'')
 assert.deepEqual([manual.quantity,order.quantity,manualSplit.quantity],[4,1,2])
})
check('批量选工单只使用相应型号的待填份额，保留已填代码并拒绝重复和超量',()=>{
 const lines = [
   {modelCode:'H100',quantity:1,repairCode:'已填代码'},
   {modelCode:'H100',quantity:100,coefficient:105},
   {modelCode:'B300',quantity:1,workOrderNo:'已关联工单'},
 ]
 const orders = Array.from({length:99},(_,index)=>({modelCode:'H100',workOrderNo:`ORDER-${index+1}`}))
 const bind = (line,order)=>({...line,workOrderNo:order.workOrderNo,quantity:1})
 const result = allocateRepairWorkOrders(lines,orders,bind)
 assert.equal(result.length,102)
 assert.equal(result[0],lines[0])
 assert.equal(result.at(-1),lines.at(-1))
 assert.equal(result[1].coefficient,105)
 assert.deepEqual(result.at(-2),{...lines[1],quantity:1})
 assert.equal(lines[1].quantity,100)
 assert.equal(allocateRepairWorkOrders(lines,[orders[0],orders[0]],bind),null)
 assert.equal(allocateRepairWorkOrders(lines,[{modelCode:'B300',workOrderNo:'未关联的工单'}],bind),null)
 assert.equal(allocateRepairWorkOrders(lines,[{modelCode:'H100',workOrderNo:'已关联工单'}],bind),null)
})
check('维修可先无工单发出，签约后批量补录并按签约数量完成验收',()=>{
 as(1009)
 let current=save({...base,opp_name:'交付补录工单',business_owner_id:1007,products:[{model:'H100',quantity:1},{model:'B300',quantity:1}]})
 const get=()=>ok(Mock.getOpportunityRepairFulfillment(current.oppId))
 assert.equal(get().canManage,false)
 const saved=ok(Mock.saveQuote({opportunityId:current.oppId,quoteType:'REPAIR',quoteOwnerId:1007,lines:[
   line(1,{repairCode:'AXNV-H-SXMS-0001'}),
   line(1,{modelCode:'B300',repairCode:'AXNV-B-SXMS-0001'}),
 ]}))
 const issued=approveAndIssue(saved.revisionRef)
 assert.ok(issued.lines.every(item=>!item.workOrderNo))
 ok(Mock.acceptQuote(issued.revisionRef))
 current=detail(current.oppId)
 current=ok(Mock.saveOpportunitySigning(current.oppId,{rowVersion:current.rowVersion,quote_ref:issued.revisionRef,sign_date:todayStr()})).opp
 current=ok(Mock.saveOpportunityProjectStage(current.oppId,{rowVersion:current.rowVersion,project_stage:'DELIVERY'})).opp
 current=ok(Mock.saveOpportunityFinance(current.oppId,{rowVersion:current.rowVersion,received_amount:current.actualAmount})).opp
 const completion={project_stage:'ACCEPTED',completed_date:todayStr(),completion_evidence:'验收单 QA-001'}
 const write=payload=>Mock.saveOpportunityRepairWorkOrders(current.oppId,{rowVersion:current.rowVersion,...payload})
 const complete=()=>Mock.saveOpportunityProjectStage(current.oppId,{rowVersion:current.rowVersion,...completion})
 const before=storage()
 assert.equal(complete().field,'repair_exception_reason')
 assert.equal(storage(),before)
 const quoteBefore=ok(Mock.getQuote(issued.revisionRef))
 as(1006)
 assert.equal(Mock.getOpportunityRepairFulfillment(current.oppId).code,403)
 assert.equal(write({workOrderNos:['QY-B-20261118-01-C-1']}).code,403)
 assert.equal(storage(),before)
 as(1007)
 assert.equal(get().canManage,true)
 const options=Mock.listOpportunityRepairWorkOrderOptions(current.oppId)
 assert.equal(options.code,200)
 assert.deepEqual(options.rows.map(item=>item.workOrderNo),['QY-B-20261118-01-C-1','HS-M-20261117-01-A-1'])
 assert.equal(write({workOrderNos:['QY-B-20261118-01-C-1','YK-A-20261117-01-C-1']}).code,500)
 assert.equal(write({workOrderNos:['HS-M-20261117-01-A-1','HS-M-20261117-01-A-1']}).code,500)
 assert.equal(write({workOrderNos:['DEMO-XN-A-H200-01']}).code,500)
 assert.equal(storage(),before)
 current=ok(write({workOrderNos:options.rows.map(item=>item.workOrderNo)})).opp
 assert.ok(get().coverage.every(item=>item.linked===1 && item.missing===0))
 current=ok(write({removeWorkOrderNo:options.rows[0].workOrderNo})).opp
 assert.equal(get().coverage.find(item=>item.model==='H100').missing,1)
 current=ok(write({workOrderNos:[options.rows[0].workOrderNo]})).opp
 as(1009)
 assert.equal(ok(complete()).opp.successRate,100)
 assert.equal(get().canManage,false)
 assert.equal(get().exception,null)
 assert.deepEqual(ok(Mock.getQuote(issued.revisionRef)),quoteBefore)
 assert.ok(detail(current.oppId).pipeline_logs.some(item=>item.action==='REPAIR_ORDERS'))
})
check('签约工单只读继承，缺口例外须有原因与凭据且仅记录实际未覆盖数量',()=>{
 as(1009)
 let current=detail(opp.oppId)
 const fulfillment=()=>ok(Mock.getOpportunityRepairFulfillment(current.oppId))
 assert.deepEqual(fulfillment().coverage,[{model:'H100',quantity:6,linked:1,missing:5}])
 assert.equal(fulfillment().orders[0].source,'QUOTE')
 const reject=Mock.saveOpportunityRepairWorkOrders(current.oppId,{rowVersion:current.rowVersion,removeWorkOrderNo:fulfillment().orders[0].workOrderNo})
 assert.equal(reject.code,500)
 current=ok(Mock.saveOpportunityProjectStage(current.oppId,{rowVersion:current.rowVersion,project_stage:'DELIVERY'})).opp
 current=ok(Mock.saveOpportunityFinance(current.oppId,{rowVersion:current.rowVersion,received_amount:current.actualAmount})).opp
 const input={rowVersion:current.rowVersion,project_stage:'ACCEPTED',completed_date:todayStr(),completion_evidence:'项目验收单',repair_exception_reason:'现场维修未建 MES 工单'}
 const before=storage()
 assert.equal(Mock.saveOpportunityProjectStage(current.oppId,input).field,'repair_exception_evidence')
 assert.equal(storage(),before)
 assert.equal(ok(Mock.saveOpportunityProjectStage(current.oppId,{...input,repair_exception_evidence:'验收清单 QA-002'})).opp.successRate,100)
 assert.deepEqual(fulfillment().exception.uncovered,[{model:'H100',quantity:5}])
 assert.equal(fulfillment().exception.evidence,'验收清单 QA-002')
 assert.equal(Mock.saveOpportunityRepairWorkOrders(current.oppId,{rowVersion:detail(current.oppId).rowVersion,workOrderNos:['QY-B-20261118-01-C-1']}).code,500)
 const maint=save({...base,opp_name:'维保不启用工单',project_type:'维保'})
 assert.equal(Mock.getOpportunityRepairFulfillment(maint.oppId).code,500)
 assert.equal(Mock.saveOpportunityRepairWorkOrders(maint.oppId,{rowVersion:maint.rowVersion,workOrderNos:['QY-B-20261118-01-C-1']}).code,500)
})
console.log(`PASS ${count}/${count}`)
