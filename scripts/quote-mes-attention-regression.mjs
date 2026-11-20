import assert from 'node:assert/strict'
const disk=new Map()
globalThis.window={localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>disk.get(key)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
const line={lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:Mock.quoteEnums().data.repairCodes[0].repairCode,quantity:1,coefficient:100}
const base={opportunityId:9201,quoteType:'REPAIR',customerName:'工单模拟回归',projectName:'MES测试',lines:[line]}
check('固定MES目录支持模糊查询、客户过滤和分页且查询不写数据',()=>{
 const before=stored(),all=Mock.listMesWorkOrders({pageSize:100});assert.equal(all.total,24)
 for(const keyword of ['QY-B-20261118','智算中心一期','连接问题','gpu-2401','h100'])assert.ok(Mock.listMesWorkOrders({keyword}).rows.some(r=>r.workOrderNo==='QY-B-20261118-01-C-1'))
 assert.equal(Mock.listMesWorkOrders({customerCode:'XN-A'}).total,4)
 for(const customerCode of ['XN-A','XN-B','XN-C','XN-D','XN-E','XN-F'])for(const modelCode of ['H100','H200','B200','B300']){
   const matches=Mock.listMesWorkOrders({customerCode,modelCode}).rows
   assert.ok(matches.some(order=>order.customerCode===customerCode&&order.modelCode===modelCode&&order.serialNo&&order.repairCode))
 }
 assert.equal(Mock.listMesWorkOrders({pageSize:1,pageNum:2}).rows.length,1)
 assert.equal(Mock.getMesWorkOrder('qy-b-20261118-01-c-1').data.source,'MES_DEMO');assert.equal(stored(),before)
})
let quote
check('工单保存快照、未知工单或客户不一致拒绝且整单不落盘',()=>{
 const r=Mock.saveQuote({...base,workOrderNo:'QY-B-20261118-01-C-1'});assert.equal(r.code,200,r.msg);quote=r.data
 assert.equal(quote.workOrderSnapshot.serialNo,'GPU-2401-0017');assert.equal(quote.workOrderSnapshot.source,'MES_DEMO')
 const before=stored()
 for(const value of [{workOrderNo:'NONE'},{workOrderNo:'QY-B-20261118-01-C-1',customerCode:'XN-E'}]){const result=Mock.saveQuote({...quote,...value});assert.notEqual(result.code,200);assert.equal(result.field,'workOrderNo');assert.equal(stored(),before)}
})
check('发出后工单快照冻结，修订保留工单链',()=>{
 assert.equal(Mock.issueQuote(quote.quoteNo).code,200)
 const frozen=Mock.getQuote(quote.quoteNo).data
 const next=Mock.createQuoteRevision(quote.quoteNo,{reason:'工单回归修订',rowVersion:frozen.rowVersion});assert.equal(next.code,200)
 assert.deepEqual(next.data.workOrderSnapshot,frozen.workOrderSnapshot);assert.deepEqual(Mock.getQuote(frozen.revisionRef).data.workOrderSnapshot,frozen.workOrderSnapshot)
})
check('历史未知工单允许原样保存，维保不保留维修工单',()=>{
 const data=JSON.parse(stored()),row=data.quotes.find(q=>q.quoteNo===quote.quoteNo)
 row.workOrderNo='LEGACY-001';delete row.workOrderSnapshot;disk.set(key,JSON.stringify(data));Mock.saveQuotePolicy({defaultCoef:100})
 const current=Mock.getQuote(quote.quoteNo).data
 const result=Mock.saveQuote({...current});assert.equal(result.code,200,result.msg);assert.equal(result.data.workOrderSnapshot.source,'LEGACY')
 const maint=Mock.saveQuote({...base,opportunityId:9204,quoteType:'MAINT',workOrderNo:'NONE',lines:[{lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}]});assert.equal(maint.code,200);assert.equal(maint.data.workOrderNo,'');assert.equal(maint.data.workOrderSnapshot,null)
})
check('列表主单总数不重复累计历史修订且删除的待关注统计不再返回',()=>{
 const data=JSON.parse(stored()),expected=data.quotes.length
 disk.set(key,JSON.stringify(data));Mock.saveQuotePolicy({defaultCoef:100})
 const all=Mock.listQuotes({});assert.equal(all.stats.currentTotal,expected);assert.equal(all.stats.total,expected+1)
 assert.equal(all.stats.expiring,undefined);assert.equal(all.stats.overdue,undefined)
 setCurrentUserId(1006);assert.equal(Mock.listQuotes({}).stats.currentTotal,1);assert.equal(Mock.listQuotes({}).rows[0].opportunityId,9204);setCurrentUserId(1009)
})
console.log(`PASS ${count}/${count}：MES模拟引用、冻结与主单统计`)
