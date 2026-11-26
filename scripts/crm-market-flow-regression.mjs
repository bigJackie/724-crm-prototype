import assert from 'node:assert/strict'
const memory=new Map();globalThis.window={localStorage:{getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId:as}=await import('../src/mock/engine.js')
let count=0;const check=(label,fn)=>{fn();count++;console.log('PASS '+label)},ok=r=>{assert.equal(r.code,200,r.msg);return r.data},key='crm-mock:v'+Mock.storageVersion+':crm',store=()=>JSON.parse(memory.get(key)),snapshot=()=>JSON.stringify({leads:store().leads,fields:store().fieldLogs,status:store().statusLogs})
as(1002)
check('登记拒绝 123 开头的手机号并准确说明规则',()=>{const before=snapshot();const result=Mock.saveLead({contactMobile:'12345678901'});assert.notEqual(result.code,200);assert.match(result.msg,/第二位为 3–9/);assert.equal(snapshot(),before)})
Mock.autoSettle()
check('默认跟进中线索不会被自动暂缓',()=>assert.equal(Mock.getLead(9105).data.lead.status,'FOLLOWING'))
let lead=ok(Mock.saveLead({customerName:'市场链路核验客户',contactName:'核验联系人',contactMobile:'13800009988',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'三台H100维保需求',acquisition_time:'2026-11-01 09:00:00',credit_code:'91440300MA5FLOW888X'}))
check('完整线索直接待分配，不另造审核节点',()=>assert.equal(lead.status,'PENDING_ASSIGN'))
check('编辑拒绝错误手机号且不改动存档',()=>{const before=snapshot();const result=Mock.saveLead({leadId:lead.leadId,contactMobile:'12345678901'});assert.notEqual(result.code,200);assert.match(result.msg,/第二位为 3–9/);assert.equal(snapshot(),before)})
check('错误客户类别保存失败且字段及日志均不变',()=>{const before=snapshot();assert.notEqual(Mock.saveLead({leadId:lead.leadId,customer_type:'NON_EXISTENT_TYPE',remark:'不应写入'}).code,200);assert.equal(snapshot(),before)})
check('客户查重结论错误不得留下其他字段改动',()=>{const before=snapshot();assert.notEqual(Mock.saveLead({leadId:lead.leadId,dupIgnoreReason:'短',remark:'不应写入'}).code,200);assert.equal(snapshot(),before)})
as(1001);check('市场部不负责分配，保留销售负责人权限边界',()=>assert.notEqual(Mock.assignLead(lead.leadId,{from_status:lead.status,owner_user_id:1005}).code,200));as(1004);lead=ok(Mock.assignLead(lead.leadId,{from_status:lead.status,owner_user_id:1005}));check('分配后进入待接收并保留销售归属',()=>{assert.equal(lead.status,'PENDING_ACCEPT');assert.equal(lead.owner_user_id,1005)})
as(1006);check('其他销售不能接收或跟进该线索',()=>{const before=snapshot();assert.notEqual(Mock.acceptLead(lead.leadId,{from_status:lead.status}).code,200);assert.notEqual(Mock.saveFollow({subjectId:lead.leadId,followTime:'2026-11-02 09:00:00',followMode:'电话',followResult:'有意向',content:'不能写入'}).code,200);assert.equal(snapshot(),before)})
as(1005);lead=ok(Mock.acceptLead(lead.leadId,{from_status:lead.status}));assert.equal(lead.status,'FOLLOWING')
ok(Mock.saveFollow({subjectId:lead.leadId,followTime:'2026-11-02 09:00:00',followMode:'电话',followResult:'有意向',content:'确认三台整机维保需求'}));lead=Mock.getLead(lead.leadId).data.lead
check('有效跟进形成商机判断，尚未凭空创建商机',()=>{assert.equal(lead.opportunity_flag,1);assert.ok(!lead.opportunity_id)})
let opp=ok(Mock.convertToOpportunity(lead.leadId,{from_status:lead.status,opp_name:'线索贯通项目',amount:20000,expect_sign_date:'2026-12-01'}));check('线索转换保持编号关联，但不完整草稿不计正式预测',()=>{assert.equal(opp.leadId,lead.leadId);assert.equal(opp.isDraft,true);assert.equal(Mock.reportPipeline({keyword:opp.opp_no}).data.total,0)})
opp=ok(Mock.saveOpportunity({oppId:opp.oppId,rowVersion:opp.rowVersion,is_draft:false,opp_name:opp.opp_name,customer_name:lead.customerName,owner_user_id:1005,project_region:'深圳',project_type:'维保',customer_category:'NEW_LOGO',project_source:'自主挖掘',model:'H100',quantity:3,expected_amount:20000,expected_month:'2026-12',expected_week:'第一周',tax_rate_bp:600})).opp
check('完善正式商机后进入正式预测且原线索关系保持',()=>{assert.equal(Mock.reportPipeline({keyword:opp.opp_no}).data.total,1);assert.equal(Mock.getLead(lead.leadId).data.lead.opportunity_id,opp.oppId)})
const p=ok(Mock.getOpportunityQuotePrefill(opp.oppId)),q=ok(Mock.saveQuote({opportunityId:opp.oppId,quoteType:'MAINT',customerName:p.customerName,projectName:p.projectName,lines:[{lineType:'MAINT_SERVICE',modelCode:p.modelCode,quantity:p.quantity,serviceYears:3,levelCode:'STANDARD'}]}));ok(Mock.issueQuote(q.revisionRef));ok(Mock.acceptQuote(q.revisionRef));opp=ok(Mock.saveOpportunitySigning(opp.oppId,{rowVersion:Mock.getOpportunity(opp.oppId).data.opp.rowVersion,quote_ref:q.revisionRef,contract_amount:q.amountInclTaxFen/100,sign_date:'2026-11-19'})).opp
lead=Mock.getLead(lead.leadId).data.lead
check('签约结果回写线索完成、订单号一致',()=>{assert.equal(lead.status,'COMPLETED');assert.equal(lead.order_no,opp.order_no);assert.equal(opp.status,'WIN')})
check('完成线索禁止继续写跟进且历史保留',()=>{const before=snapshot();assert.notEqual(Mock.saveFollow({subjectId:lead.leadId,followTime:'2026-11-03 09:00:00',followMode:'电话',followResult:'有意向',content:'不能写入'}).code,200);assert.equal(snapshot(),before)})
const converted=ok(Mock.convertToClient(lead.leadId,{from_status:lead.status}));check('签约后转客户使用MES模拟编码，原线索和商机不丢失',()=>{const l=Mock.getLead(lead.leadId).data.lead;assert.ok(l.customer_code);assert.equal(Mock.getCustomer(l.customer_code).code,200);assert.equal(l.opportunity_id,opp.oppId)})
as(1009);check('总览阶段组与9态总量相等，漏斗逐层不增大',()=>{const r=Mock.reportOverview({}).data;assert.equal(r.metrics.sumCheck,true);assert.equal(r.statusDist.reduce((n,s)=>n+s.count,0),r.metrics.total);const f=Mock.reportFunnel({}).data;assert.ok(f.stages.every((s,i)=>!i||s.count<=f.stages[i-1].count))})
check('市场负责人仅统计本部门线索，超管仍看全量',()=>{
  const date='2025-12-14'
  const otherLead=ok(Mock.saveLead({customerName:'跨部门报表测试',contactName:'王明',contactMobile:'13801009988',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'维保测试',acquisition_time:date+' 10:00:00'}))
  ok(Mock.assignLead(otherLead.leadId,{from_status:otherLead.status,owner_user_id:1005}))
  const query={startDate:date,endDate:date}
  const totals=()=>[Mock.reportOverview(query).data.metrics.total,Mock.reportChannel(query).data.total,Mock.reportFollow(query).data.totals.assigned,Mock.reportFunnel(query).data.stages[0].count,Mock.reportIndustry(query).data.total]
  assert.deepEqual(totals(),[1,1,1,1,1])
  as(1001)
  assert.deepEqual(totals(),[0,0,0,0,0])
  assert.equal(Mock.reportChannel({}).data.total,Mock.listLeads({}).total)
})

check('漏斗阶段按有效线索口径命名且逐层不增',()=>{as(1009);const stages=Mock.reportFunnel({}).data.stages;assert.deepEqual(stages.map(s=>s.label),['登记线索','销售跟进','有效线索','有效商机','正式商机']);assert.ok(stages.every((s,i)=>!i||s.count<=stages[i-1].count));assert.ok(Number.isFinite(Mock.reportOverview({}).data.metrics.validLead))})
check('1.0 存量迁移入口与接口已移除',()=>assert.equal(typeof Mock.migrateFromV1,'undefined'))
check('派给助理在后续写入后仍保持负责人和状态',()=>{
  as(1002);const row=ok(Mock.saveLead({customerName:'派单持久化核验',contactName:'核验',contactMobile:'13800006661',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  as(1004);const dispatched=ok(Mock.dispatchAssistant(row.leadId,{from_status:row.status,assistant_id:1010}));assert.equal(dispatched.status,'PENDING_ACCEPT');assert.equal(dispatched.owner_user_id,1010)
  as(1002);ok(Mock.saveLead({customerName:'派单触发写',contactName:'触发',contactMobile:'13800006662',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  const fresh=Mock.getLead(row.leadId).data.lead;assert.equal(fresh.status,'PENDING_ACCEPT');assert.equal(fresh.owner_user_id,1010)
})
check('申请重新分配在后续写入后仍回到待分配',()=>{
  as(1002);const row=ok(Mock.saveLead({customerName:'重分配持久化核验',contactName:'核验',contactMobile:'13800006663',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  as(1004);ok(Mock.assignLead(row.leadId,{from_status:row.status,owner_user_id:1005}));as(1005);ok(Mock.acceptLead(row.leadId,{from_status:'PENDING_ACCEPT'}));const moved=ok(Mock.requestReassign(row.leadId,{from_status:'FOLLOWING',reason:'区域不符'}));assert.equal(moved.status,'PENDING_ASSIGN')
  as(1002);ok(Mock.saveLead({customerName:'重分配触发写',contactName:'触发',contactMobile:'13800006664',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  assert.equal(Mock.getLead(row.leadId).data.lead.status,'PENDING_ASSIGN')
})
check('关联已有商机在后续写入后仍双向保留',()=>{
  as(1002);const row=ok(Mock.saveLead({customerName:'关联商机持久化核验',contactName:'核验',contactMobile:'13800006665',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  as(1004);ok(Mock.assignLead(row.leadId,{from_status:row.status,owner_user_id:1005}));as(1005);ok(Mock.acceptLead(row.leadId,{from_status:'PENDING_ACCEPT'}));ok(Mock.saveFollow({subjectId:row.leadId,followTime:'2026-11-02 09:00:00',followMode:'电话',followResult:'有意向',content:'核验'}))
  const before=Mock.getLead(row.leadId).data.lead;assert.equal(before.opportunity_flag,1)
  as(1004)
  const linked=ok(Mock.linkOpportunity(row.leadId,{from_status:before.status,opp_id:9204}));assert.equal(linked.lead_id,row.leadId)
  assert.equal(Mock.getOpportunity(9204).data.opp.lead_id,row.leadId)
  as(1002);ok(Mock.saveLead({customerName:'关联触发写',contactName:'触发',contactMobile:'13800006666',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  as(1005);const fresh=Mock.getLead(row.leadId).data.lead;assert.equal(fresh.status,'CONVERTED');assert.equal(fresh.opportunity_id,9204)
})
check('销售可补本人线索的信用代码，但不能改其他字段',()=>{
  as(1002);const row=ok(Mock.saveLead({customerName:'信用代码补全核验',contactName:'核验',contactMobile:'13800007791',source_l1:'SELF_DEVELOPED',industry:'CLOUD',province_code:'440000',city_code:'440300',demand_desc:'核验',acquisition_time:'2026-11-01 09:00:00'}))
  as(1004);ok(Mock.assignLead(row.leadId,{from_status:row.status,owner_user_id:1005}));as(1005);ok(Mock.acceptLead(row.leadId,{from_status:'PENDING_ACCEPT'}));ok(Mock.saveFollow({subjectId:row.leadId,followTime:'2026-11-02 09:00:00',followMode:'电话',followResult:'有意向',content:'核验'}))
  const before=snapshot();const denied=Mock.saveLead({leadId:row.leadId,contactName:'越权改名'});assert.notEqual(denied.code,200);assert.equal(snapshot(),before)
  const saved=ok(Mock.saveLead({leadId:row.leadId,credit_code:'91440300MA5CREDIT01'}));assert.equal(saved.credit_code,'91440300MA5CREDIT01')
})
check('成交统计按赢单商机口径，可从已完成线索中区分赢单',()=>{
  as(1001)
  const channel=Mock.reportChannel({}).data
  const won=Mock.listLeads({dealResult:'WIN',pageSize:200}).rows
  assert.equal(channel.wonTotal,won.length)
  assert.equal(channel.wonAmountTotal,won.reduce((a,r)=>a+(Number(r.signedAmount)||0),0))
  const seed=won.find((r)=>r.leadCode==='LD9111')
  assert.ok(seed,'演示赢单线索必须在成交结果中')
  assert.equal(seed.signedAmount,960000)
  const referral=channel.rows.find((r)=>r.value==='REFERRAL')
  assert.ok(referral.wonCount>=1)
  assert.ok(channel.wonTotal<=Mock.listLeads({status:'COMPLETED',pageSize:200}).total)
  assert.ok(Mock.listLeads({dealResult:'LOSE',pageSize:200}).rows.every((r)=>r.dealResult==='LOSE'))
})
console.log(`PASS ${count}/${count}：市场线索、分配、跟进、商机、报价、签约、客户及报表`)
