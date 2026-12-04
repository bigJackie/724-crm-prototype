import assert from 'node:assert/strict'
const disk=new Map()
globalThis.window={localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
setCurrentUserId(1009)
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>disk.get(key)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
let created=Mock.saveQuote({opportunityId:9204,quoteType:'MAINT',customerName:'版本测试客户',projectName:'集群维保',lines:[{lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}]})
assert.equal(created.code,200)
const no=created.data.quoteNo
check('旧单无修订字段兼容为 v1，反复保存草稿只改乐观锁',()=>{
 let q=Mock.getQuote(no).data;assert.equal(q.revisionNo,1);assert.equal(q.revisionRef,`${no}~v1`)
 const r=Mock.saveQuote({opportunityId:9204,...q,quoteNo:q.revisionRef,remark:'草稿调整'});assert.equal(r.code,200);assert.equal(r.data.revisionNo,1);assert.equal(r.data.rowVersion,q.rowVersion+1);assert.equal(Mock.listQuoteVersions(no).rows.length,1)
})
assert.equal(Mock.issueQuote(no).code,200)
const issued=Mock.getQuote(no).data
check('修订前置权限与原因校验，失败逐字不改数据',()=>{
 let before=stored();assert.notEqual(Mock.createQuoteRevision(no,{reason:'',rowVersion:issued.rowVersion}).code,200);assert.equal(stored(),before)
 setCurrentUserId(1001);before=stored();assert.equal(Mock.createQuoteRevision(no,{reason:'不应成功',rowVersion:issued.rowVersion}).code,403);assert.equal(stored(),before);setCurrentUserId(1009)
})
assert.equal(Mock.saveRateCell({modelId:0,ageBand:'AGE_1_3',levelCode:'STANDARD',priceMode:'RATE_OF_LIST',rateE6:20000}).code,200)
let v2
check('改价同主单号生成 v2，当前重新取价，旧金额和附页完整归档',()=>{
 const r=Mock.createQuoteRevision(issued.revisionRef,{reason:'客户重新议价',rowVersion:issued.rowVersion});assert.equal(r.code,200);v2=r.data
 assert.equal(v2.quoteNo,no);assert.equal(v2.revisionNo,2);assert.equal(v2.status,'DRAFT');assert.equal(v2.amountInclTaxFen,issued.amountInclTaxFen*2)
 assert.equal(v2.appendixSnapshot,undefined);const old=Mock.getQuote(issued.revisionRef).data;assert.equal(old.isHistorical,true)
 for(const field of ['amountInclTaxFen','lines','appendixSnapshot','companySnapshot','status','issuedAt','rowVersion'])assert.deepEqual(old[field],issued[field],field)
 assert.equal(Mock.listQuotes({}).total,1);assert.equal(Mock.listQuotes({}).rows[0].revisionNo,2);assert.equal(Mock.listQuotes({}).stats.total,2)
 assert.equal(Mock.listQuotes({}).stats.inFlightAmountFen,v2.amountInclTaxFen)
})
check('重复修订、旧引用和旧乐观锁不会生成多一版',()=>{
 const before=stored();assert.notEqual(Mock.createQuoteRevision(issued.revisionRef,{reason:'重复点击',rowVersion:issued.rowVersion}).code,200);assert.equal(stored(),before)
 assert.notEqual(Mock.createQuoteRevision(v2.revisionRef,{reason:'草稿不增版',rowVersion:v2.rowVersion}).code,200);assert.equal(stored(),before)
})
check('历史修订版所有写动作拒绝，当前单据和归档逐字不变',()=>{
 const before=stored()
 for(const action of [()=>Mock.saveQuote({opportunityId:9204,...issued,quoteNo:issued.revisionRef}),()=>Mock.issueQuote(issued.revisionRef),()=>Mock.acceptQuote(issued.revisionRef),()=>Mock.rejectQuote(issued.revisionRef,{reason:'历史拒绝'}),()=>Mock.contractQuote(issued.revisionRef),()=>Mock.voidQuote(issued.revisionRef,{reason:'历史作废'}),()=>Mock.deleteQuote(issued.revisionRef)]){assert.notEqual(action().code,200);assert.equal(stored(),before)}
 assert.notEqual(Mock.deleteQuote(v2.revisionRef).code,200);assert.equal(stored(),before)
})
check('v2 独立发出和反馈，v1 不跟随改变',()=>{
 assert.equal(Mock.issueQuote(v2.revisionRef).code,200);assert.equal(Mock.acceptQuote(v2.revisionRef).code,200)
 assert.equal(Mock.getQuote(v2.revisionRef).data.status,'ACCEPTED');assert.equal(Mock.getQuote(issued.revisionRef).data.status,'ISSUED')
 assert.equal(Mock.getQuote(issued.revisionRef).data.amountInclTaxFen,issued.amountInclTaxFen)
})
check('客户接受后修订回草稿，旧接受结果保留，新版不能直接转合同',()=>{
 const q=Mock.getQuote(no).data;const r=Mock.createQuoteRevision(q.revisionRef,{reason:'客户调整服务范围',rowVersion:q.rowVersion});assert.equal(r.code,200);assert.equal(r.data.revisionNo,3);assert.equal(r.data.acceptedAt,undefined)
 assert.equal(Mock.getQuote(v2.revisionRef).data.status,'ACCEPTED');const before=stored();assert.notEqual(Mock.contractQuote(r.data.revisionRef).code,200);assert.equal(stored(),before)
})
check('历史打印日志记录修订号，读版本链经过落盘重载仍存在',()=>{
 const r=Mock.addQuoteExportLog(issued.revisionRef);assert.equal(r.code,200);assert.equal(r.data.revisionNo,1)
 assert.equal(Mock.saveQuotePolicy({defaultCoef:100}).code,200);assert.deepEqual(Mock.listQuoteVersions(no).rows.map(q=>q.revisionNo),[3,2,1])
 assert.ok(Mock.quoteOperationLogs().some(row=>row.action==='CREATE_QUOTE_REVISION'&&row.revisionNo===2))
})
check('同商机不能独立复制；从历史版本生成可编辑新修订并按当前配置重算',()=>{
 const q=Mock.getQuote(no).data,before=stored()
 const duplicate=Mock.saveQuote({opportunityId:9204,quoteType:q.quoteType,customerName:q.customerName,projectName:q.projectName,lines:q.lines})
 assert.notEqual(duplicate.code,200);assert.equal(duplicate.existingQuoteRef,q.revisionRef);assert.equal(stored(),before)
 const r=Mock.createQuoteRevision(q.revisionRef,{sourceRevisionRef:issued.revisionRef,reason:'基于首版调整重报',rowVersion:q.rowVersion});assert.equal(r.code,200,r.msg)
 const restored=r.data;assert.equal(restored.revisionNo,4);assert.equal(restored.status,'DRAFT');assert.equal(restored.acceptedAt,undefined);assert.equal(restored.restoredFromRevision,undefined)
 assert.equal(restored.amountInclTaxFen,issued.amountInclTaxFen*2)
 const edited=Mock.saveQuote({opportunityId:9204,...restored,quoteNo:restored.revisionRef,remark:'历史版带入后编辑'})
 assert.equal(edited.code,200,edited.msg);assert.equal(edited.data.remark,'历史版带入后编辑')
 assert.notEqual(Mock.acceptQuote(restored.revisionRef).code,200)
 assert.equal(Mock.issueQuote(restored.revisionRef).code,200)
 assert.equal(Mock.acceptQuote(restored.revisionRef).code,200)
 assert.equal(Mock.getQuote(issued.revisionRef).data.status,'ISSUED')
})
check('越界读取历史和各状态动作全部拒绝且数据逐字不变',()=>{
 setCurrentUserId(1005);const before=stored();assert.equal(Mock.getQuote(issued.revisionRef).code,403);assert.equal(Mock.listQuoteVersions(no).code,403)
 for(const action of [()=>Mock.createQuoteRevision(no,{reason:'越界修订',rowVersion:1}),()=>Mock.acceptQuote(no),()=>Mock.rejectQuote(no,{reason:'越界拒绝'}),()=>Mock.contractQuote(no),()=>Mock.voidQuote(no,{reason:'越界作废'})]){assert.equal(action().code,403);assert.equal(stored(),before)}
})
check('按重算编辑后的当前版本签约，锁定新修订与历史金额',()=>{
 setCurrentUserId(1009)
 const opp=Mock.getOpportunity(9204).data.opp
 const latest=Mock.getQuote(no).data
 const r=Mock.saveOpportunitySigning(9204,{rowVersion:opp.rowVersion,quote_ref:latest.revisionRef,sign_date:'2026-11-19'})
 assert.equal(r.code,200,r.msg)
 assert.equal(r.data.opp.signed_quote_ref,`${no}~v4`)
 assert.equal(r.data.opp.actualAmount,latest.amountInclTaxFen/100)
 assert.equal(Mock.getQuote(latest.revisionRef).data.status,'CONTRACTED')
 assert.equal(Mock.getQuote(issued.revisionRef).data.status,'ISSUED')
})
console.log(`PASS ${count}/${count}：修订、历史冻结、并发保护、打印留痕与权限范围`)
