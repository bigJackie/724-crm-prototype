import {opportunities,leads} from './data.js'
import {QUOTE_MODELS} from './quote-data.js'
import {STAFF,demoStaff} from './constants.js'
import {operatorNow,clone,now,nextId} from './engine.js'
import {canCap} from '../permissions.js'
import {opportunityInScope,getOpportunity,winOpportunity,loseOpportunity,listCustomers,getCustomer} from './api.js'
import {OPPORTUNITY_SIGNING} from './opportunity-transaction.js'
import {getQuote,contractQuote} from './quote.js'
import {PROJECT_STAGES,PROJECT_TYPES,PROJECT_SOURCES,CUSTOMER_CATEGORIES,SIGN_WEEKS,pipelineView,filterPipelineRows,pipelineSummary,projectStage} from '../lib/opportunity/pipeline.js'
const bad=(msg,field)=>({code:500,msg,field}),denied=cap=>({code:403,cap,msg:'当前账号无此操作权限'})
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value
const amountValid=n=>['number','string'].includes(typeof n)&&String(n).trim()!==''&&n!=null&&Number.isFinite(Number(n))&&Number(n)>=0&&Number.isSafeInteger(Math.round(Number(n)*100))&&Math.abs(Number(n)*100-Math.round(Number(n)*100))<0.00001
function target(id,cap,version){const me=operatorNow();if(!canCap(me.role,cap))return {error:denied(cap)};const row=opportunities.find(o=>o.oppId===Number(id)&&!o.deleted);if(!row)return {error:bad('商机不存在')};if(!opportunityInScope(row,me))return {error:{code:403,msg:'该商机不在你的数据范围内，如需操作请联系管理员'}};if(Number(version)!==Number(row.rowVersion||1))return {error:bad('商机已被修改，请刷新后重试','rowVersion')};return {row,me}}
function audit(row,action,before,me){row.rowVersion=Number(row.rowVersion??1)+1;row.updateTime=now();row.update_by=me.userId;row.pipeline_logs=[...(row.pipeline_logs||[]),{id:nextId(),action,at:now(),actorId:me.userId,actorName:me.name,before,after:clone({...row,pipeline_logs:undefined})}]}
function result(row){return getOpportunity(row.oppId)}
export function opportunityPipelineEnums(){const me=operatorNow();return {code:200,data:{models:QUOTE_MODELS.filter(m=>m.status==='ENABLED').map(m=>({modelCode:m.model_code,modelName:m.model_name,seriesFamily:m.series_family})),stages:clone(PROJECT_STAGES),types:PROJECT_TYPES,sources:PROJECT_SOURCES,customerCategories:CUSTOMER_CATEGORIES,weeks:SIGN_WEEKS,regions:['北京','深圳'],owners:demoStaff().filter(s=>['SALES','SALES_DIRECTOR'].includes(s.role)&&(me.role!=='SALES'||s.userId===me.userId)&&(me.role!=='SALES_DIRECTOR'||s.dept===me.dept)).map(s=>({userId:s.userId,name:s.name})),people:demoStaff().map(s=>({userId:s.userId,name:s.name})),staff:STAFF.map(s=>({userId:s.userId,name:s.name}))}}}
export function saveOpportunity(payload={}){
 const me=operatorNow(),id=payload.oppId,cap=id?'opportunity.edit':'opportunity.create';let row=null
 if(id){const checked=target(id,cap,payload.rowVersion);if(checked.error)return checked.error;row=checked.row;if(row.status==='LOSE')return bad('丢单商机不可修改')}
 else if(!canCap(me.role,cap))return denied(cap)
 const d={...(row||{}),...clone(payload)},draft=payload.is_draft===true
 if('products' in payload){if(!Array.isArray(payload.products)||payload.products.length>1)return bad('商机仅填写一组型号和数量','model');d.model=payload.products[0]?.model||'';d.quantity=payload.products[0]?.quantity??null}
 d.model=d.model??row?.products?.[0]?.model??'';d.quantity=d.quantity??row?.products?.[0]?.quantity??null
 if(row&&!row.is_draft&&draft)return bad('正式商机不能退回草稿')
 const errors={};const required=(key,label)=>{if(!String(d[key]??'').trim())errors[key]=label+'必填'}
 if(!draft){for(const [key,label] of [['opp_name','项目名称'],['customer_name','客户名称'],['project_region','项目归属'],['project_type','项目类别'],['customer_category','客户类别'],['owner_user_id','销售'],['project_source','项目来源'],['expected_month','预计签约月份'],['expected_week','预计签约周'],['tax_rate_bp','税率']])required(key,label)
 if(!amountValid(d.expected_amount))errors.expected_amount='请填写有效金额，最多两位小数'
 if(!String(d.model||'').trim())errors.model='请选择或填写型号'
 if(!['number','string'].includes(typeof d.quantity)||!Number.isSafeInteger(Number(d.quantity))||Number(d.quantity)<=0)errors.quantity='数量须为正整数'
 }
 const owner=STAFF.find(s=>s.userId===Number(d.owner_user_id)&&['SALES','SALES_DIRECTOR'].includes(s.role));if(!owner)errors.owner_user_id='请选择销售负责人'
 if(me.role==='SALES'&&owner?.userId!==me.userId)errors.owner_user_id='只能创建或维护本人负责的商机'
 if(me.role==='SALES_DIRECTOR'&&owner?.dept!==me.dept)errors.owner_user_id='只能指派本部门销售'
 for(const [key,values] of [['project_region',['北京','深圳']],['project_type',PROJECT_TYPES],['customer_category',CUSTOMER_CATEGORIES.map(c=>c.value)],['project_source',PROJECT_SOURCES],['expected_week',SIGN_WEEKS]])if(d[key]&&!values.includes(d[key]))errors[key]='请选择有效选项'
 if(d.expected_month&&!/^\d{4}-(0[1-9]|1[0-2])$/.test(d.expected_month))errors.expected_month='请选择有效月份'
 if(d.tax_rate_bp!=null&&d.tax_rate_bp!==''&&![600,1300].includes(Number(d.tax_rate_bp)))errors.tax_rate_bp='税率请选择6%或13%'
 if(d.expected_amount!=null&&d.expected_amount!==''&&!amountValid(d.expected_amount))errors.expected_amount='金额须为非负数且最多两位小数'
 for(const key of ['delivery_owner_id','business_owner_id'])if(d[key]&&!STAFF.some(s=>s.userId===Number(d[key])))errors[key]='请选择有效人员'
 if(d.expected_payment_date&&!validDate(d.expected_payment_date))errors.expected_payment_date='请选择有效日期'
 if(d.customer_code&&(d.customer_code!==row?.customer_code||d.customer_name!==row?.customer_name)){const customers=listCustomers({pageNum:1,pageSize:100000});const customer=customers.rows?.find(c=>c.customerCode===d.customer_code);if(!customer)errors.customer_name='客户不在可选范围内，请重新选择';else d.customer_name=customer.customerName}
 if(Object.keys(errors).length)return {code:500,msg:Object.values(errors)[0],fields:errors}
 if(!row){const prefix='OPP'+now().slice(0,7).replace('-',''),seq=opportunities.reduce((max,o)=>o.opp_no?.startsWith(prefix)?Math.max(max,Number(o.opp_no.slice(prefix.length))||0):max,0)+1;row={oppId:nextId()+900000,opp_no:prefix+String(seq).padStart(4,'0'),lead_id:null,client_id:null,status:'OPEN',stage:'NEED',source_type:'DIRECT',create_by:me.userId,createTime:now(),deleted:0,rowVersion:0};opportunities.unshift(row)}
 const before=clone({...row,pipeline_logs:undefined})
 for(const key of ['opp_name','customer_name','customer_code','project_region','project_type','customer_category','project_source','partner_name','expected_month','expected_week','delivery_owner_id','business_owner_id','expected_payment_date','remark'])row[key]=String(d[key]??'').trim()
 row.owner_user_id=owner.userId;row.ownerName=owner.name;row.is_draft=draft;row.pipeline_version=1;row.tax_rate_bp=d.tax_rate_bp==null||d.tax_rate_bp===''?null:Number(d.tax_rate_bp)
 row.expected_amount=d.expected_amount==null||d.expected_amount===''?null:Math.round(Number(d.expected_amount)*100)/100;row.amount=row.expected_amount??0;row.model=String(d.model||'').trim();row.quantity=d.quantity==null||d.quantity===''?null:Number(d.quantity);delete row.products;row.project_stage=row.project_stage||projectStage(row)
 audit(row,id?'EDIT':'CREATE',before,me);return result(row)
}
export function saveOpportunityProjectStage(id,payload={}){
 const t=target(id,'opportunity.stage',payload.rowVersion);if(t.error)return t.error;const {row,me}=t
 if(row.is_draft||row.status==='LOSE')return bad('请先完善正式商机，丢单商机不能推进')
 const current=PROJECT_STAGES.findIndex(s=>s.value===projectStage(row)),next=PROJECT_STAGES.findIndex(s=>s.value===payload.project_stage)
 if(['DELIVERY','ACCEPTED'].includes(payload.project_stage)&&row.status!=='WIN')return bad('请先登记签约，再进入交付或验收')
 if(next<=current)return bad('请选择后续项目阶段')
 const before=clone({...row,pipeline_logs:undefined});row.project_stage=payload.project_stage;if(row.status==='OPEN')row.stage=({VERIFY:'NEED',QUOTE:'QUOTE',NEGOTIATION:'BID'}[row.project_stage])||row.stage
 audit(row,'STAGE',before,me);return result(row)
}
export function saveOpportunitySigning(id,payload={}){
 const t=target(id,'opportunity.win',payload.rowVersion);if(t.error)return t.error;const {row,me}=t
 if(row.is_draft||row.status!=='OPEN')return bad('只有正式进行中的商机可以登记签约')
 if(!amountValid(payload.contract_amount)||Number(payload.contract_amount)<=0)return bad('请填写大于零的实际签约金额','contract_amount')
 if(!validDate(payload.sign_date))return bad('请选择签约日期','sign_date')
 let quote=null
 if(payload.quote_ref){const found=getQuote(payload.quote_ref);if(found.code!==200)return found;quote=found.data;if(quote.isHistorical||quote.status!=='ACCEPTED'||Number(quote.opportunityId)!==Number(id))return bad('请选择本商机当前已接受的报价版本');if(!canCap(me.role,'quote.contract'))return denied('quote.contract');if(Math.round(Number(payload.contract_amount)*100)!==quote.amountInclTaxFen)return bad('签约金额须与所选报价修订的含税金额一致','contract_amount')}
 const before=clone({...row,pipeline_logs:undefined}),stage=projectStage(row)
 // 同步事务：报价迁移完成后，已预检的商机写入没有剩余可失败条件。
 if(quote){const moved=contractQuote(quote.revisionRef,OPPORTUNITY_SIGNING);if(moved.code!==200)return moved}
 const written=winOpportunity(id,{contract_amount:Number(payload.contract_amount),sign_date:payload.sign_date,order_no:String(payload.order_no||'').trim()},OPPORTUNITY_SIGNING);if(written.code!==200)return written
 row.project_stage=PROJECT_STAGES.findIndex(s=>s.value===stage)<2?'NEGOTIATION':stage;row.signed_quote_ref=quote?.revisionRef||''
 audit(row,'SIGN',before,me);return result(row)
}
export function saveOpportunityFinance(id,payload={}){
 const t=target(id,'opportunity.finance',payload.rowVersion);if(t.error)return t.error;const {row,me}=t
 if(row.status!=='WIN')return bad('请先登记签约')
 for(const key of ['received_amount','invoiced_amount'])if(payload[key]!=null&&payload[key]!==''&&(!amountValid(payload[key])||Number(payload[key])>Number(row.contract_amount)))return bad('累计金额须在零与实际签约金额之间，最多两位小数',key)
 if(payload.expected_payment_date&&!validDate(payload.expected_payment_date))return bad('请选择有效日期','expected_payment_date')
 const before=clone({...row,pipeline_logs:undefined});for(const key of ['received_amount','invoiced_amount'])row[key]=payload[key]==null||payload[key]===''?null:Math.round(Number(payload[key])*100)/100
 row.expected_payment_date=String(payload.expected_payment_date||'');audit(row,'FINANCE',before,me);return result(row)
}
export function reportPipeline(query={}){const me=operatorNow(),rows=opportunities.filter(o=>!o.deleted&&opportunityInScope(o,me)).map(o=>({...o,customerName:o.customer_name||leads.find(l=>l.leadId===o.lead_id)?.customerName||''}));return {code:200,data:pipelineSummary(filterPipelineRows(rows,query))}}

export function saveOpportunityLoss(id,payload={}){const t=target(id,'opportunity.lose',payload.rowVersion);if(t.error)return t.error;const {row,me}=t;if(row.is_draft)return bad('草稿不能登记丢单');const before=clone({...row,pipeline_logs:undefined}),stage=projectStage(row),version=row.rowVersion||1;const r=loseOpportunity(id,payload,OPPORTUNITY_SIGNING);if(r.code!==200)return r;row.project_stage=stage;row.rowVersion=version;audit(row,'LOSE',before,me);return result(row)}

export function getOpportunityQuotePrefill(id){
 const me=operatorNow();if(!canCap(me.role,'quote.create'))return denied('quote.create')
 const found=getOpportunity(Number(id));if(found.code!==200)return found;const o=found.data.opp
 if(o.isDraft)return bad('请先完善商机并正式保存')
 const customer=o.customerCode?getCustomer(o.customerCode):null,c=customer?.code===200?customer.data.customer||customer.data:null
 return {code:200,data:{opportunityId:o.oppId,oppNo:o.opp_no,projectName:o.opp_name,customerCode:o.customerCode||'',customerName:o.customerName,contactName:c?.contactName||'',contactPhone:c?.contactPhone||'',salesOwnerId:o.owner_user_id,salesOwnerName:o.ownerName,quoteType:({'维修':'REPAIR','维保':'MAINT'})[o.project_type]||'',modelCode:o.model,quantity:o.quantity,taxRateBp:o.tax_rate_bp}}
}
