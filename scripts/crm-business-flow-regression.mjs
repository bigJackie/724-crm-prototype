import assert from 'node:assert/strict'
const memory=new Map();globalThis.window={localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId:as}=await import('../src/mock/engine.js')
const {MODULES}=await import('../src/menu.js')
const {filterTabs}=await import('../src/permissions.js')
let count=0;function check(label,fn){fn();count++;console.log('PASS '+label)}
const ok=r=>{assert.equal(r.code,200,r.msg);return r.data},stored=()=>JSON.parse(memory.get(`crm-mock:v${Mock.storageVersion}:crm`))
as(1009);ok(Mock.saveQuotePolicy({defaultCoef:100}))
const customer=Mock.listCustomers({pageSize:1000}).rows[0],base={opp_name:'数据贯通核验',customer_name:customer.customerName,customer_code:customer.customerCode,project_region:'深圳',project_type:'维保',customer_category:'NEW_LOGO',owner_user_id:1005,business_owner_id:1007,project_source:'自主挖掘',expected_month:'2026-12',expected_week:'第二周',tax_rate_bp:1300,expected_amount:200000.01,model:'H100',quantity:3,is_draft:false}
let opp=ok(Mock.saveOpportunity(base)).opp
check('单组型号数量独立保存，客户复用稳定编码且分类仍由销售选择',()=>{assert.equal(opp.model,'H100');assert.equal(opp.quantity,3);assert.equal(opp.customerCode,customer.customerCode);assert.equal(opp.customer_category,'NEW_LOGO');assert.deepEqual(opp.products,[{model:'H100',quantity:3}])})
check('项目类别仅维修维保，其他类别不能绕过接口保存且失败不写入',()=>{assert.deepEqual(Mock.opportunityPipelineEnums().data.types,['维修','维保']);const before=JSON.stringify(stored().opportunities);for(const project_type of ['检测','销售','框架'])assert.notEqual(Mock.saveOpportunity({...base,project_type}).code,200);assert.equal(JSON.stringify(stored().opportunities),before)})
check('商机支持多型号，非法行整单拒绝',()=>{const products=[{model:'H100',quantity:1},{model:'B200',quantity:2}];const other=ok(Mock.saveOpportunity({...base,opp_name:'多型号项目',products})).opp;assert.deepEqual(Mock.getOpportunityQuotePrefill(other.oppId).data.products,products);const before=JSON.stringify(stored().opportunities);assert.notEqual(Mock.saveOpportunity({...base,products:[...products,{model:'B300',quantity:0}]}).code,200);assert.equal(JSON.stringify(stored().opportunities),before)})
check('型号目录来自报价基础设置，新增无需先配置可计价费率',()=>{const model=ok(Mock.saveQuoteModel({seriesFamily:'QA',modelPart:'FLOW',modelName:'贯通未定价型号'}));const code=model.model_code;assert.ok(Mock.opportunityPipelineEnums().data.models.some(m=>m.modelCode===code));const draft=ok(Mock.saveOpportunity({...base,opp_name:"主数据引用核验",model:code})).opp;assert.equal(draft.model,code);assert.equal(Mock.getOpportunityQuotePrefill(draft.oppId).data.modelCode,code);ok(Mock.setQuoteModelStatus({id:model.id,status:'DISABLED'}));assert.ok(!Mock.opportunityPipelineEnums().data.models.some(m=>m.modelCode===code));assert.equal(Mock.getOpportunity(draft.oppId).data.opp.model,code);assert.notEqual(Mock.deleteQuoteModel({id:model.id}).code,200);assert.notEqual(Mock.saveQuoteModel({id:model.id,seriesFamily:'QA',modelPart:'CHANGED',modelName:'不能改编码'}).code,200)})
const p=ok(Mock.getOpportunityQuotePrefill(opp.oppId))
check('商机报价预填带出项目客户联系人、销售、型号数量、类型和预计税率',()=>{assert.equal(p.projectName,base.opp_name);assert.equal(p.customerCode,base.customer_code);assert.equal(p.customerName,customer.customerName);assert.equal(p.contactPhone,customer.contactPhone||'');assert.equal(p.salesOwnerId,1005);assert.equal(p.modelCode,'H100');assert.equal(p.quantity,3);assert.equal(p.quoteType,'MAINT');assert.equal(p.taxRateBp,1300);assert.equal(p.amountInclTaxFen,undefined)})
as(1006);check('越界不能预填商机详情',()=>assert.equal(Mock.getOpportunityQuotePrefill(opp.oppId).code,403));as(1009)
const line={lineType:'MAINT_SERVICE',modelCode:p.modelCode,quantity:p.quantity,serviceYears:3,levelCode:'STANDARD',taxRateBp:p.taxRateBp,coefficient:100}
let q=ok(Mock.saveQuote({opportunityId:p.opportunityId,projectName:p.projectName,quoteType:p.quoteType,customerCode:p.customerCode,lines:[line],salesOwnerId:1006}))
opp=ok(Mock.getOpportunity(opp.oppId)).opp
check('首版保存推进30%，跨入口复用同一主单',()=>{assert.equal(opp.successRate,30);const before=JSON.stringify(stored());const duplicate=Mock.saveQuote({opportunityId:opp.oppId,quoteType:'MAINT',customerName:p.customerName,lines:[line]});assert.notEqual(duplicate.code,200);assert.equal(duplicate.existingQuoteRef,q.revisionRef);assert.equal(JSON.stringify(stored()),before)})
check('报价取价独立计算，商机预计金额不覆盖报价且销售来自责任链',()=>{assert.equal(q.opportunityId,opp.oppId);assert.equal(q.projectName,p.projectName);assert.equal(q.customerCode,p.customerCode);assert.equal(q.salesOwnerId,1005);assert.equal(q.lines[0].quantity,3);assert.equal(q.lines[0].taxRateBp,1300);assert.equal(q.amountInclTaxFen,q.amountExclTaxFen+q.taxFen);assert.equal(Mock.getOpportunity(opp.oppId).data.opp.expectedAmount,200000.01)})
check('商机报价目录携带完整修订引用，签约下拉使用同一数据契约',()=>{const row=Mock.listQuotesByOpportunity(opp.oppId).rows[0];assert.equal(row.revisionRef,q.revisionRef);assert.equal(row.revisionNo,1);assert.equal(row.status,'DRAFT');assert.equal(row.amountInclTaxFen,q.amountInclTaxFen)})
check('草稿报价不能直接登记签约且商机未变',()=>{const before=JSON.stringify(stored().opportunities);assert.notEqual(Mock.saveOpportunitySigning(opp.oppId,{rowVersion:opp.rowVersion,quote_ref:q.revisionRef,contract_amount:q.amountInclTaxFen/100,sign_date:'2026-11-19'}).code,200);assert.equal(JSON.stringify(stored().opportunities),before)})
ok(Mock.issueQuote(q.revisionRef));ok(Mock.acceptQuote(q.revisionRef));const v1=ok(Mock.getQuote(q.revisionRef));q=ok(Mock.createQuoteRevision(q.revisionRef,{rowVersion:q.rowVersion,reason:'调整数量至四台'}));q=ok(Mock.saveQuote({...q,rowVersion:q.rowVersion,lines:[{...line,quantity:4}]}));ok(Mock.issueQuote(q.revisionRef));ok(Mock.acceptQuote(q.revisionRef))
check('修订不覆盖旧金额或商机需求，报价目录只提供当前修订',()=>{assert.equal(Mock.getQuote(v1.revisionRef).data.amountInclTaxFen,v1.amountInclTaxFen);assert.equal(Mock.getOpportunity(opp.oppId).data.opp.quantity,3);const rows=Mock.listQuotesByOpportunity(opp.oppId).rows;assert.equal(rows.length,1);assert.equal(rows[0].revisionRef,q.revisionRef);assert.equal(rows[0].status,'ACCEPTED')})
check('报价分析只计当前修订，接受待签计入在途',()=>{
 const report=ok(Mock.reportQuotes({status:'ACCEPTED',quoteType:'MAINT',salesOwnerId:1005}))
 assert.equal(report.count,1)
 assert.equal(report.accepted,1)
 assert.equal(report.inFlightFen,q.amountInclTaxFen)
 assert.equal(report.contractedFen,0)
})
check('不能拿历史接受版本签约',()=>assert.notEqual(Mock.saveOpportunitySigning(opp.oppId,{rowVersion:opp.rowVersion,quote_ref:v1.revisionRef,contract_amount:v1.amountInclTaxFen/100,sign_date:'2026-11-19'}).code,200))
opp=ok(Mock.saveOpportunitySigning(opp.oppId,{rowVersion:opp.rowVersion,quote_ref:q.revisionRef,contract_amount:q.amountInclTaxFen/100,sign_date:'2026-11-19'})).opp
check('当前接受修订签约后金额引用、报价终态和预计金额完整连贯',()=>{assert.equal(opp.signed_quote_ref,q.revisionRef);assert.equal(opp.actualAmount,q.amountInclTaxFen/100);assert.equal(opp.expectedAmount,base.expected_amount);assert.equal(opp.status,'WIN');assert.equal(opp.successRate,50);assert.deepEqual(opp.products,[{model:'H100',quantity:3}]);assert.deepEqual(opp.signed_products,[{model:'H100',quantity:4}]);assert.equal(Mock.getQuote(q.revisionRef).data.status,'CONTRACTED');assert.ok(stored().QUOTE_OPERATION_LOGS.some(l=>l.opportunityId===opp.oppId&&l.revisionNo===2))})
as(1007);opp=ok(Mock.saveOpportunityFinance(opp.oppId,{rowVersion:opp.rowVersion,received_amount:0,invoiced_amount:0})).opp
check('商务款票以实际签约额计算，销售阶段与款票权限分离',()=>{assert.equal(opp.unreceivedAmount,opp.actualAmount);assert.equal(opp.uninvoicedAmount,opp.actualAmount);assert.equal(Mock.saveOpportunityProjectStage(opp.oppId,{rowVersion:opp.rowVersion,project_stage:'DELIVERY'}).code,403)})
as(1009);const summary=Mock.reportPipeline({keyword:base.opp_name}).data
check('列表、图表、分组与签约汇总一致且不重复计入预计',()=>{assert.equal(summary.total,1);assert.equal(summary.contractAmount,opp.actualAmount);assert.equal(summary.openAmount,0);assert.equal(summary.byProjectStage.reduce((n,r)=>n+r.count,0),summary.total);assert.equal(summary.byMonth.length,0)})
check('销售报表在销售分组，商机和报价分析按顺序独立成页签',()=>{
 assert.deepEqual(MODULES.find(m=>m.key==='opportunity').tabs.map(t=>t.key),['list'])
 const salesReport=MODULES.find(m=>m.key==='salesReport')
 assert.equal(salesReport.group,'sales')
 assert.deepEqual(salesReport.tabs.map(t=>t.view),['ReportOpportunity','ReportQuote'])
 assert.ok(MODULES.find(m=>m.key==='report').tabs.every(t=>!salesReport.tabs.some(s=>s.view===t.view)))
})
check('报价分析四维分组与汇总同口径，按主单创建日期筛选',()=>{
 const day=q.createTime.slice(0,10)
 const before=JSON.stringify(stored())
 const report=ok(Mock.reportQuotes({createdFrom:day,createdTo:day,quoteType:'MAINT',status:'CONTRACTED',salesOwnerId:1005}))
 assert.equal(report.count,1)
 assert.equal(report.contractedFen,q.amountInclTaxFen)
 assert.equal(report.inFlightFen,0)
 for(const dimension of ['byStatus','byType','byOwner','byMonth']){
  assert.equal(report[dimension].reduce((sum,row)=>sum+row.count,0),report.count)
  assert.equal(report[dimension].reduce((sum,row)=>sum+row.contractedFen,0),report.contractedFen)
 }
 assert.equal(report.byMonth[0].value,day.slice(0,7))
 assert.equal(ok(Mock.reportQuotes({createdFrom:'2099-01-01'})).count,0)
 assert.equal(ok(Mock.reportQuotes({salesOwnerId:1006})).count,0)
 assert.equal(JSON.stringify(stored()),before)
})
check('报价分析页签权限与数据范围沿用既有授权',()=>{
 const visible=role=>filterTabs('salesReport',MODULES.find(m=>m.key==='salesReport').tabs,role).some(tab=>tab.view==='ReportQuote')
 assert.equal(visible('SUPER_ADMIN'),true)
 assert.equal(visible('SALES_DIRECTOR'),true)
 assert.equal(visible('BOSS'),false)
 as(1004)
 assert.equal(ok(Mock.reportQuotes()).count,Mock.listQuotes({}).total)
 as(1001)
 const market=ok(Mock.reportQuotes())
 assert.equal(market.count,0)
 assert.deepEqual(market.salesOwners,[])
 as(1008)
 assert.equal(Mock.reportQuotes().code,403)
 as(1009)
})
check('未关联正式商机不能保存',()=>assert.notEqual(Mock.saveQuote({quoteType:'MAINT',customerName:'独立报价兼容客户',lines:[line]}).code,200))
check('趋势按业务事件归月，报价重发仅计首次发出，预计月份不计已签',()=>{
 const fixture=stored()
 const quote=fixture.quotes.find(row=>row.quoteNo===q.quoteNo)
 const target=fixture.opportunities.find(row=>row.oppId===opp.oppId)
 quote.createTime='2026-01-15 10:00:00'
 quote.issuedAt='2026-03-10 10:00:00'
 quote.revisionHistory[0].issuedAt='2026-01-31T16:30:00Z'
 target.createTime='2026-01-15 10:00:00'
 target.sign_date='2026-03-11'
 target.expected_month='2026-04'
 memory.set(`crm-mock:v${Mock.storageVersion}:crm`,JSON.stringify(fixture))
 Mock.saveQuotePolicy({defaultCoef:100})
 const months={trend:true,monthFrom:'2026-01',monthTo:'2026-04'}
 assert.deepEqual(ok(Mock.reportQuotes(months)).trend,[
  {month:'2026-01',created:1,firstIssued:0},
  {month:'2026-02',created:0,firstIssued:1},
  {month:'2026-03',created:0,firstIssued:0},
  {month:'2026-04',created:0,firstIssued:0},
 ])
 const signTrend=ok(Mock.reportPipeline({...months,keyword:base.opp_name})).trend
 assert.deepEqual(signTrend.map(row=>row.signedAmountFen),[0,0,q.amountInclTaxFen,0])
 assert.equal(ok(Mock.reportPipeline({keyword:base.opp_name})).byMonth.length,0)
})
console.log(`PASS ${count}/${count}：商机到报价、修订、签约、款票、看板数据贯通`)
