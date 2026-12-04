import assert from 'node:assert/strict'
const mem=new Map();globalThis.window={localStorage:{getItem:k=>mem.get(k)||null,setItem:(k,v)=>mem.set(k,v),removeItem:k=>mem.delete(k)}}
const {default:Mock}=await import('../src/mock/index.js')
const {setCurrentUserId}=await import('../src/mock/engine.js')
const {pipelineChanges}=await import('../src/lib/opportunity/changes.js')
const key='crm-mock:v'+Mock.storageVersion+':crm',as=setCurrentUserId
let count=0;const check=(label,test)=>{assert.ok(test,label);count++;console.log('PASS '+label)}
as(1009);Mock.saveQuotePolicy({defaultCoef:100})
const old=Mock.getOpportunity(9201).data.opp,base={opp_name:'Pipeline回归项目',customer_name:'未建档客户',project_region:'北京',project_type:'维保',customer_category:'NEW_LOGO',owner_user_id:1005,project_source:'自主挖掘',expected_month:'2026-12',expected_week:'第三周',tax_rate_bp:600,expected_amount:120000.01,model:'不在价格库型号',quantity:2,is_draft:false}
const raw=id=>JSON.stringify(JSON.parse(mem.get(key)).opportunities.find(o=>o.oppId===id))
let prior=JSON.parse(mem.get(key)).opportunities.length
let r=Mock.saveOpportunity({...base,model:'',quantity:null});check('正式必填错误不创建记录',r.code!==200&&r.fields.model&&JSON.parse(mem.get(key)).opportunities.length===prior)
r=Mock.saveOpportunity({...base,is_draft:true,opp_name:'',model:'',quantity:null});const draft=r.data.opp;check('草稿允许不完整，排除正式统计及报价目录',r.code===200&&draft.isDraft&&!Mock.listQuoteOpportunities().rows.some(o=>o.oppId===draft.oppId)&&Mock.reportPipeline({keyword:draft.opp_no}).data.total===0)
check('草稿不能签约',Mock.saveOpportunitySigning(draft.oppId,{rowVersion:draft.rowVersion,contract_amount:1,sign_date:'2026-11-19'}).code!==200)
r=Mock.saveOpportunity(base);let o=r.data.opp;const id=o.oppId;check('直接录入无需客户档案、线索或可取价型号',r.code===200&&o.customerName===base.customer_name&&o.leadId===null&&o.model===base.model&&o.quantity===2)
check('阶段自动10%，预计金额保留分',o.successRate===10&&o.expectedAmount===120000.01&&o.actualAmount===null&&o.receivedAmount===null)
let before=raw(id);check('缺乐观锁拒绝且原始记录不变',Mock.saveOpportunity({...base,oppId:id}).code!==200&&raw(id)===before)
for(const bad of [{expected_amount:-1},{expected_amount:1.001},{tax_rate_bp:700},{expected_payment_date:'2026-02-31'},{quantity:1.5}]){r=Mock.saveOpportunity({...base,...bad,oppId:id,rowVersion:o.rowVersion});check('非法字段拒绝 '+Object.keys(bad)[0],r.code!==200&&raw(id)===before)}
as(1006);for(const fn of [()=>Mock.saveOpportunity({...base,oppId:id,rowVersion:o.rowVersion}),()=>Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,project_stage:'QUOTE'}),()=>Mock.saveOpportunitySigning(id,{rowVersion:o.rowVersion,contract_amount:1,sign_date:'2026-11-19'}),()=>Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:0}),()=>Mock.saveOpportunityLoss(id,{rowVersion:o.rowVersion,lose_reason:'OTHER'})]){r=fn();check('越界写403且逐字未变',r.code===403&&raw(id)===before)}
check('越界读403且统计不可见',Mock.getOpportunity(id).code===403&&Mock.reportPipeline({keyword:o.opp_no}).data.total===0)
as(1005)
const line={lineType:'MAINT_SERVICE',modelCode:'H100',serviceYears:3,levelCode:'STANDARD',quantity:1}
check('报价不能手动推进',Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,project_stage:'QUOTE'}).code!==200&&raw(id)===before)
const created=Mock.saveQuote({opportunityId:id,quoteType:'MAINT',customerName:base.customer_name,lines:[line]})
check('创建报价后自动进入30%',created.code===200&&(o=Mock.getOpportunity(id).data.opp).successRate===30)
const firstQuote=created.data
before=raw(id);check('签约前禁止进入交付或无报价签约',Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,project_stage:'DELIVERY'}).code!==200&&Mock.saveOpportunitySigning(id,{rowVersion:o.rowVersion,sign_date:'2026-11-19'}).code!==200&&raw(id)===before)
check('旧赢单接口不能绕过新商机签约校验',Mock.winOpportunity(id,{contract_amount:1}).code!==200&&raw(id)===before)
Mock.issueQuote(firstQuote.revisionRef);Mock.acceptQuote(firstQuote.revisionRef)
const actual=firstQuote.amountInclTaxFen/100
r=Mock.saveOpportunitySigning(id,{rowVersion:o.rowVersion,quote_ref:firstQuote.revisionRef,sign_date:'2026-11-19',order_no:'HT-TEST'});o=r.data.opp;check('签约自动进入50%，预计金额独立保留',o.status==='WIN'&&o.actualAmount===actual&&o.expectedAmount===120000.01&&o.successRate===50)
check('款票未录入时汇总不伪装为零',Mock.reportPipeline({keyword:o.opp_no}).data.receivedAmount===null)
before=raw(id);check('重复签约不会覆盖金额',Mock.saveOpportunitySigning(id,{rowVersion:o.rowVersion,contract_amount:200000,sign_date:'2026-11-19'}).code!==200&&raw(id)===before)
as(1009);r=Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:0,invoiced_amount:null});o=r.data.opp;check('款票0与空值区分，未回款基于实际签约额',o.receivedAmount===0&&o.unreceivedAmount===actual&&o.uninvoicedAmount===null)
before=raw(id);check('超签约金额款票拒绝且不变',Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:actual+0.01,invoiced_amount:0}).code!==200&&raw(id)===before)
r=Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:1.01,invoiced_amount:2});o=r.data.opp;check('回款与开票独立累计，未收未票准确',o.unreceivedAmount===Math.round((actual-1.01)*100)/100&&o.uninvoicedAmount===actual-2)
r=Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,project_stage:'DELIVERY'});o=r.data.opp;check('签约后可继续交付80%',o.status==='WIN'&&o.successRate===80)
const complete={project_stage:'ACCEPTED',completed_date:'2026-11-19',completion_evidence:'验收记录 QA-01'}
before=raw(id);check('验收/出库须填写有效结束日期和项目结束依据',Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,...complete,completed_date:'2026-02-31'}).code!==200&&Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,...complete,completion_evidence:''}).code!==200&&raw(id)===before)
as(1005);r=Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,...complete});o=r.data.opp
check('未收齐款也可先完成验收/出库（100%）并启动回款账龄计时',o.projectStage==='ACCEPTED'&&o.successRate===100&&o.agingDays!==null&&o.unreceivedAmount>0&&o.completion_evidence===complete.completion_evidence)
as(1009);o=Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:actual,invoiced_amount:2}).data.opp
check('回款结清自动推进至回款闭环，开票独立',o.projectStage==='PAYMENT_CLOSED'&&o.successRate===100&&o.agingDays===null&&o.unreceivedAmount===0&&o.uninvoicedAmount===actual-2)
before=raw(id);check('回款闭环后回款不能退回未结清',Mock.saveOpportunityFinance(id,{rowVersion:o.rowVersion,received_amount:0,invoiced_amount:2}).code!==200&&raw(id)===before)
const summary=Mock.reportPipeline({keyword:o.opp_no}).data;check('已签金额不按交付阶段折算',summary.total===1&&summary.openAmount===0&&summary.contractAmount===actual&&summary.receivedAmount===actual)
check('阶段回退拒绝',Mock.saveOpportunityProjectStage(id,{rowVersion:o.rowVersion,project_stage:'QUOTE'}).code!==200)
check('全部变更带操作者、前后快照',o.pipeline_logs.length===8&&o.pipeline_logs.every(l=>l.actorId&&l.at&&l.before&&l.after&&!l.after.pipeline_logs))
check('变更按字段可读输出',pipelineChanges(o.pipeline_logs.find(l=>l.action==='SIGN'),Mock.opportunityPipelineEnums().data).some(t=>t.startsWith('实际签约金额：— → ¥')))
r=Mock.saveOpportunity({...base,opp_name:'关联报价签约'});let bound=r.data.opp
const q=Mock.saveQuote({opportunityId:bound.oppId,quoteType:'MAINT',customerName:base.customer_name,lines:[{lineType:'MAINT_SERVICE',modelCode:'H100',serviceYears:3,levelCode:'STANDARD',quantity:1}]}).data
bound=Mock.getOpportunity(bound.oppId).data.opp
Mock.issueQuote(q.quoteNo);Mock.acceptQuote(q.quoteNo)
before=raw(bound.oppId);const quoteBefore=JSON.stringify(Mock.getQuote(q.quoteNo).data)
r=Mock.saveOpportunitySigning(bound.oppId,{rowVersion:bound.rowVersion,contract_amount:1,sign_date:'2026-11-19',quote_ref:q.revisionRef});check('报价金额不一致拒绝，商机与报价均不变',r.code!==200&&raw(bound.oppId)===before&&JSON.stringify(Mock.getQuote(q.quoteNo).data)===quoteBefore)
check('新版商机报价禁止独立转合同',Mock.contractQuote(q.quoteNo).code!==200)
r=Mock.saveOpportunitySigning(bound.oppId,{rowVersion:bound.rowVersion,contract_amount:q.amountInclTaxFen/100,sign_date:'2026-11-19',quote_ref:q.revisionRef});bound=r.data.opp;check('统一签约同时标记准确报价修订且只生成一次合同要点',r.code===200&&bound.signed_quote_ref===q.revisionRef&&Mock.getQuote(q.quoteNo).data.status==='CONTRACTED')
check('统一签约同步写入报价操作日志及修订号',JSON.parse(mem.get(key)).QUOTE_OPERATION_LOGS.some(l=>l.action==='CONTRACT_QUOTE_FROM_OPPORTUNITY'&&l.quoteNo===q.quoteNo&&l.revisionNo===q.revisionNo))
const persisted=raw(id);Mock.saveQuotePolicy({defaultCoef:100});check('reload/save后商机与日志仍在且旧编号不变',raw(id)===persisted&&Mock.getOpportunity(9201).data.opp.opp_no===old.opp_no)
r=Mock.saveOpportunity({...base,opp_name:'丢单测试'});o=r.data.opp;r=Mock.saveOpportunityLoss(o.oppId,{rowVersion:o.rowVersion,lose_reason:'OTHER',close_remark:'客户取消'});check('丢单保留原阶段且留痕',r.code===200&&r.data.opp.projectStage==='VERIFY'&&r.data.opp.pipeline_logs.at(-1).action==='LOSE')
as(1009)
check('业务合伙人必填合伙人名称',Mock.saveOpportunity({...base,project_source:'业务合伙人',partner_name:''}).code!==200&&Mock.saveOpportunity({...base,project_source:'业务合伙人',partner_name:'华北渠道伙伴'}).code===200)
let repairOpp=Mock.saveOpportunity({...base,opp_name:'维修PMC与交付失败验证',project_type:'维修',model:'H100',quantity:1}).data.opp
r=Mock.saveOpportunityPmcNotice(repairOpp.oppId,{rowVersion:repairOpp.rowVersion});repairOpp=r.data.opp
check('维修商机支持通知PMC留痕且发起报价推进30%',r.code===200&&Boolean(repairOpp.pmc_notified_at)&&Mock.saveOpportunityQuoteInitiation(repairOpp.oppId,{rowVersion:repairOpp.rowVersion}).data.opp.projectStage==='QUOTE')
repairOpp=Mock.getOpportunity(repairOpp.oppId).data.opp
const rq=Mock.saveQuote({opportunityId:repairOpp.oppId,quoteType:'REPAIR',customerName:base.customer_name,lines:[{lineType:'REPAIR_ITEM',modelCode:'H100',repairCode:'AXNV-H-SXMS-0001',quantity:1}]}).data
Mock.issueQuote(rq.revisionRef);const acc=Mock.acceptQuote(rq.revisionRef)
check('维修报价客户接受提示通知MES开修及SLA计时',acc.code===200&&acc.msg.includes('MES')&&Boolean(acc.data.mesRepairStartedAt))
repairOpp=Mock.getOpportunity(repairOpp.oppId).data.opp
repairOpp=Mock.saveOpportunitySigning(repairOpp.oppId,{rowVersion:repairOpp.rowVersion,quote_ref:rq.revisionRef,sign_date:'2026-11-19'}).data.opp
repairOpp=Mock.saveOpportunityProjectStage(repairOpp.oppId,{rowVersion:repairOpp.rowVersion,project_stage:'DELIVERY'}).data.opp
check('交付失败须填写原因且写入终态DELIVERY_FAILED',Mock.saveOpportunityProjectStage(repairOpp.oppId,{rowVersion:repairOpp.rowVersion,project_stage:'ACCEPTED',completed_date:'2026-11-20',repair_succeeded:'NO',delivery_failure_reason:''}).code!==200&&Mock.saveOpportunityProjectStage(repairOpp.oppId,{rowVersion:repairOpp.rowVersion,project_stage:'ACCEPTED',completed_date:'2026-11-20',repair_succeeded:'NO',delivery_failure_reason:'核心芯片物理击穿无法修复'}).data.opp.status==='DELIVERY_FAILED')
const fixtures=JSON.parse(mem.get(key)),source=fixtures.leads.find(l=>l.leadId===9109);fixtures.leads.push({...source,leadId:999900,opportunity_id:null,status:'FOLLOWING',owner_user_id:1005,opportunity_flag:1,credit_code:source.credit_code||'91310000MA1TEST001X'});const f=fixtures.followLogs.find(f=>Number(f.subjectId)===9109);fixtures.followLogs.push({...f,log_id:999901,subjectId:999900,followResult:'有意向',deleted:0});mem.set(key,JSON.stringify(fixtures));Mock.saveQuotePolicy({defaultCoef:100});as(1005);r=Mock.convertToOpportunity(999900,{from_status:'FOLLOWING',opp_name:'线索转商机兼容',amount:100,expect_sign_date:'2026-12-10'});check('线索转换保留原守卫并创建待完善草稿',r.code===200&&r.data.isDraft&&r.data.leadId===999900&&!Mock.listQuoteOpportunities().rows.some(o=>o.oppId===r.data.oppId))
console.log(`PASS ${count}/${count}`)
