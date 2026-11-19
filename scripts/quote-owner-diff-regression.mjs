import assert from 'node:assert/strict'
const disk=new Map()
globalThis.window={localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v),removeItem:k=>disk.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
const key=`crm-mock:v${Mock.storageVersion}:crm`,stored=()=>disk.get(key)
let count=0
function check(name,fn){fn();count++;console.log('PASS '+name)}
const line={lineType:'MAINT_SERVICE',modelCode:'H100',levelCode:'STANDARD',serviceYears:1,quantity:1,coefficient:100}
const base={quoteType:'MAINT',projectName:'负责人回归项目',customerName:'负责人回归客户',lines:[line]}
let quote
setCurrentUserId(1010)
check('助理代录使用最小目录，负责人来自商机并独立保留创建人',()=>{
 const owners=Mock.listQuoteSalesOwners();assert.equal(owners.code,200);assert.ok(owners.rows.some(p=>p.userId===1005));assert.ok(owners.rows.every(p=>!('mobile' in p)&&!('dept' in p)))
 const result=Mock.saveQuote({...base,opportunityId:9201,salesOwnerId:1006,salesOwnerName:'伪造姓名'});assert.equal(result.code,200,result.msg);quote=result.data
 assert.equal(quote.salesOwnerName,'卢聪');assert.equal(quote.createBy,1010);assert.equal(quote.createByName,'韩雪');assert.equal(quote.opportunityId,9201)
})
check('指定销售读写同范围，其他销售不能拿单号修改或发出且原数据逐字不变',()=>{
 setCurrentUserId(1005);assert.equal(Mock.getQuote(quote.quoteNo).code,200)
 const result=Mock.saveQuote({...Mock.getQuote(quote.quoteNo).data,remark:'销售处理'});assert.equal(result.code,200,result.msg)
 assert.equal(Mock.listQuotes({salesOwner:'卢'}).total,1)
 setCurrentUserId(1006);const before=stored()
 assert.equal(Mock.getQuote(quote.quoteNo).code,403);assert.equal(Mock.listQuotes({}).total,0)
 assert.equal(Mock.saveQuote({...result.data,remark:'越界修改'}).code,403);assert.equal(Mock.issueQuote(quote.quoteNo).code,403);assert.equal(Mock.deleteQuote(quote.quoteNo).code,403);assert.equal(stored(),before)
 setCurrentUserId(1010)
})
check('报价负责人不能覆盖商机销售，未绑定不能保存',()=>{
 const before=stored();assert.notEqual(Mock.saveQuote({...base,salesOwnerId:1005}).code,200);assert.equal(stored(),before)
 const current=Mock.getQuote(quote.quoteNo).data
 const changed=Mock.saveQuote({...current,salesOwnerId:1006});assert.equal(changed.code,200);assert.equal(changed.data.salesOwnerId,1005)
})
let v1,v2
check('修订继承负责人与创建人，修改新版不改旧版归属快照',()=>{
 setCurrentUserId(1005);assert.equal(Mock.issueQuote(quote.quoteNo).code,200);v1=Mock.getQuote(quote.quoteNo).data
 setCurrentUserId(1009)
 const revised=Mock.createQuoteRevision(quote.quoteNo,{reason:'差异与归属回归',rowVersion:v1.rowVersion});assert.equal(revised.code,200);assert.equal(revised.data.salesOwnerId,1005);assert.equal(revised.data.createBy,1010)
 const saved=Mock.saveQuote({...revised.data,salesOwnerId:1006,lines:[{...line,quantity:2,coefficient:85,discountReason:'回归议价',taxRateBp:1300}]});assert.equal(saved.code,200,saved.msg);v2=saved.data
 const fixture=JSON.parse(stored());const opportunity=fixture.opportunities.find(o=>o.oppId===9201)
 Object.assign(opportunity,{owner_user_id:1006,ownerName:'陈志远'});disk.set(key,JSON.stringify(fixture));Mock.saveQuotePolicy({defaultCoef:100})
 v2=Mock.getQuote(v2.revisionRef).data
 assert.equal(Mock.getQuote(v1.revisionRef).data.salesOwnerId,1005);assert.equal(v2.salesOwnerName,'陈志远');assert.equal(v2.createBy,1010)
})
check('对比含单价、数量、税率、金额、负责人及附页，查询不写数据',()=>{
 const schema=structuredClone(Mock.quoteEnums().data.inspectionTemplate),column=schema.columns[0].key;schema.items[0][column]+='（修订差异）'
 assert.equal(Mock.saveQuoteAppendix({inspectionTemplate:schema,inspectionStandard:schema.items}).code,200)
 const before=stored(),result=Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef});assert.equal(result.code,200,result.msg)
 const changes=result.data.changes
 for(const item of ['含税单价','数量','税率','含税合计','销售负责人','验机标准'])assert.ok(changes.some(row=>row.item===item),item)
 assert.ok(changes.find(row=>row.item==='税率').before.includes('6%'));assert.ok(changes.find(row=>row.item==='税率').after.includes('13%'));assert.equal(stored(),before)
 assert.equal(Mock.issueQuote(v2.revisionRef).code,200)
 const frozenDiff=Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef}).data
 schema.items[0][column]+='（之后配置）';Mock.saveQuoteAppendix({inspectionTemplate:schema,inspectionStandard:schema.items})
 assert.deepEqual(Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef}).data,frozenDiff)
})
check('版本对比禁止跨主单/同版及越界，包含创建人和负责人两条可见路径',()=>{
 const other=Mock.saveQuote({...base,opportunityId:9204}).data
 assert.notEqual(Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:other.revisionRef}).code,200)
 assert.notEqual(Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v1.revisionRef}).code,200)
 setCurrentUserId(1005);const before=stored();assert.equal(Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef}).code,403);assert.equal(stored(),before)
 setCurrentUserId(1006);assert.equal(Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef}).code,200)
 setCurrentUserId(1010);assert.equal(Mock.getQuote(v2.revisionRef).code,200)
})
check('版本变化按明细聚合，报价合计独立、关键金额集中且原始差异不丢失',()=>{
 setCurrentUserId(1009)
 const result=Mock.compareQuoteVersions({fromRef:v1.revisionRef,toRef:v2.revisionRef});assert.equal(result.code,200)
 const {groups,changes}=result.data
 assert.equal(groups[0].label,'报价合计');assert.equal(groups.filter(group=>group.label==='第 1 条明细').length,1)
 const detail=groups.find(group=>group.label==='第 1 条明细');assert.ok(detail.context.includes('H100'))
 for(const item of ['含税单价','数量','税率'])assert.ok(detail.changes.some(change=>change.item===item))
 assert.deepEqual(groups.flatMap(group=>group.changes).map(change=>change.id).sort(),changes.map(change=>change.id).sort())
})
console.log(`PASS ${count}/${count}：销售负责人、代录范围、版本差异与历史冻结`)
