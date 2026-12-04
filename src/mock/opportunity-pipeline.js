import {opportunities,leads} from './data.js'
import {QUOTE_MODELS, QUOTE_COMPANIES, quotes} from './quote-data.js'
import {STAFF,demoStaff} from './constants.js'
import {operatorNow,clone,now,nextId} from './engine.js'
import {canCap} from '../permissions.js'
import {opportunityInScope,getOpportunity,winOpportunity,loseOpportunity,listCustomers,getCustomer} from './api.js'
import {OPPORTUNITY_SIGNING, opportunityMainQuote, nextOpportunityId} from './opportunity-transaction.js'
import { getMesCustomer } from './mes-customer.js'
import { getMesWorkOrder, listMesWorkOrders, sameWorkOrderCustomer } from './mes-work-order.js'
import { todayStr } from '../date.js'
import { modelTotals, quoteOpportunityBasis } from '../lib/quote/opportunity-basis.js'
import { monthlyBuckets, reportMonth } from '../lib/monthly-report.js'
import {getQuote,contractQuote} from './quote.js'
import {PROJECT_STAGES,PROJECT_TYPES,PROJECT_SOURCES,CUSTOMER_CATEGORIES,SIGN_WEEKS,pipelineView,filterPipelineRows,pipelineSummary,projectStage} from '../lib/opportunity/pipeline.js'
const bad=(msg,field)=>({code:500,msg,field}),denied=cap=>({code:403,cap,msg:'当前账号无此操作权限'})
const validDate=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')&&!Number.isNaN(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value
const amountValid=n=>['number','string'].includes(typeof n)&&String(n).trim()!==''&&n!=null&&Number.isFinite(Number(n))&&Number(n)>=0&&Number.isSafeInteger(Math.round(Number(n)*100))&&Math.abs(Number(n)*100-Math.round(Number(n)*100))<0.00001
function target(id,cap,version){const me=operatorNow();if(!canCap(me.role,cap))return {error:denied(cap)};const row=opportunities.find(o=>o.oppId===Number(id)&&!o.deleted);if(!row)return {error:bad('商机不存在')};if(!opportunityInScope(row,me))return {error:{code:403,msg:'该商机不在你的数据范围内，如需操作请联系管理员'}};if(Number(version)!==Number(row.rowVersion||1))return {error:bad('商机已被修改，请刷新后重试','rowVersion')};return {row,me}}
function audit(row,action,before,me){row.rowVersion=Number(row.rowVersion??1)+1;row.updateTime=now();row.update_by=me.userId;row.pipeline_logs=[...(row.pipeline_logs||[]),{id:nextId(),action,at:now(),actorId:me.userId,actorName:me.name,before,after:clone({...row,pipeline_logs:undefined})}]}
function result(row){return getOpportunity(row.oppId)}
const serialKey = order => String(order.serialNo || '').trim().toUpperCase()

function signedRepairQuote(row) {
  if (!row.signed_quote_ref) return null
  const [quoteNo, revision] = row.signed_quote_ref.split('~v')
  const main = opportunityMainQuote(quotes,row)
  if (main?.quoteNo!==quoteNo || main.quoteType!=='REPAIR') return null
  if (Number(main.revisionNo || 1)===Number(revision || 1)) return main
  return main.revisionHistory?.find(item=>Number(item.revisionNo || 1)===Number(revision)) || null
}

function repairFulfillment(row) {
  const quote = signedRepairQuote(row)
  const quoteLines = quote?.lines || []
  const scope = row.signed_products?.length ? row.signed_products
    : quoteLines.map(line=>({model:line.modelCode, quantity:line.quantity}))
  const required = modelTotals(scope.filter(item=>item.quantity>0))
  const orders = [
    ...quoteLines.filter(line=>line.workOrderNo).map(line=>({
      workOrderNo:line.workOrderNo, modelCode:line.modelCode, serialNo:line.serialNo || '', source:'QUOTE',
    })),
    ...(row.repair_work_orders || []).map(order=>({...order,source:'FULFILLMENT'})),
  ]
  const seenOrders = new Set()
  const seenSerials = new Set()
  const tracked = new Map()
  for (const order of orders) {
    const serial = serialKey(order)
    if (seenOrders.has(order.workOrderNo)) continue
    seenOrders.add(order.workOrderNo)
    if (serial && seenSerials.has(serial)) continue
    if (serial) seenSerials.add(serial)
    tracked.set(order.modelCode,(tracked.get(order.modelCode) || 0)+1)
  }
  const coverage = [...required].map(([model,quantity])=>{
    const linked = tracked.get(model) || 0
    return {model, quantity, linked, missing:Math.max(0,quantity-linked)}
  })
  const canManage = row.status==='WIN' && ['NEGOTIATION','DELIVERY'].includes(projectStage(row))
    && coverage.length>0 && canCap(operatorNow().role,'opportunity.repairOrders')
  return {orders,coverage,canManage,exception:clone(row.repair_fulfillment_exception || null)}
}

function readRepairOpportunity(id) {
  const row = opportunities.find(item=>Number(item.oppId)===Number(id) && !item.deleted)
  if (!row) return {error:bad('商机不存在')}
  if (!opportunityInScope(row,operatorNow())) return {error:{code:403,msg:'该商机不在你的数据范围内，如需查看请联系管理员'}}
  if (row.project_type!=='维修') return {error:bad('只有维修商机有维修工单')}
  return {row}
}

export function getOpportunityRepairFulfillment(id) {
  const {row,error} = readRepairOpportunity(id)
  return error || {code:200,data:repairFulfillment(row)}
}

function repairCustomer(row) {
  const quote = signedRepairQuote(row)
  return {code:quote?.customerCode || row.customer_code, name:quote?.customerName || row.customer_name}
}

export function listOpportunityRepairWorkOrderOptions(id) {
  const {row,error} = readRepairOpportunity(id)
  if (error) return error
  const state = repairFulfillment(row)
  if (!canCap(operatorNow().role,'opportunity.repairOrders')) return denied('opportunity.repairOrders')
  if (!state.canManage) return bad('当前阶段不能关联维修工单')
  const customer = repairCustomer(row)
  const result = listMesWorkOrders({customerCode:customer.code,pageSize:Number.MAX_SAFE_INTEGER})
  if (result.code!==200) return result
  const models = new Set(state.coverage.filter(item=>item.missing>0).map(item=>item.model))
  const linked = new Set(state.orders.map(item=>item.workOrderNo))
  const serials = new Set(state.orders.map(serialKey).filter(Boolean))
  return {code:200,rows:result.rows.filter(order=>models.has(order.modelCode) && !linked.has(order.workOrderNo)
    && !serials.has(serialKey(order))
    && sameWorkOrderCustomer(order,customer.code,customer.name))}
}

export function saveOpportunityRepairWorkOrders(id,payload={}) {
  const checked = target(id,'opportunity.repairOrders',payload.rowVersion)
  if (checked.error) return checked.error
  const {row,me} = checked
  if (row.project_type!=='维修') return bad('只有维修商机可关联维修工单')
  const state = repairFulfillment(row)
  if (!state.canManage) return bad('当前阶段不能修改维修工单')
  let next = [...(row.repair_work_orders || [])]
  if (payload.removeWorkOrderNo) {
    const workOrderNo = String(payload.removeWorkOrderNo).trim().toUpperCase()
    if (!next.some(order=>order.workOrderNo===workOrderNo)) return bad('只能解除在商机补录的工单')
    next = next.filter(order=>order.workOrderNo!==workOrderNo)
  } else {
    if (!Array.isArray(payload.workOrderNos) || !payload.workOrderNos.length) return bad('请选择维修工单')
    const customer = repairCustomer(row)
    const remaining = new Map(state.coverage.map(item=>[item.model,item.missing]))
    const linked = new Set(state.orders.map(item=>item.workOrderNo))
    const serials = new Set(state.orders.map(serialKey).filter(Boolean))
    for (const raw of payload.workOrderNos) {
      const workOrderNo = String(raw || '').trim().toUpperCase()
      if (linked.has(workOrderNo)) return bad(`工单 ${workOrderNo} 已关联`)
      const found = getMesWorkOrder(workOrderNo)
      if (found.code!==200) return found
      const order = found.data
      if (!sameWorkOrderCustomer(order,customer.code,customer.name)) return bad(`工单 ${workOrderNo} 与签约客户不一致`)
      if (!(remaining.get(order.modelCode)>0)) return bad(`${order.modelCode} 的工单数量超出签约范围`)
      const serialNo = String(order.serialNo || '').trim()
      const serial = serialKey(order)
      if (serial && serials.has(serial)) return bad(`序列号 ${serialNo} 已关联`)
      remaining.set(order.modelCode,remaining.get(order.modelCode)-1)
      linked.add(workOrderNo)
      if (serial) serials.add(serial)
      next.push({workOrderNo,modelCode:order.modelCode,serialNo})
    }
  }
  const before = clone({...row,pipeline_logs:undefined})
  row.repair_work_orders = next
  audit(row,'REPAIR_ORDERS',before,me)
  return result(row)
}

export function opportunityServiceCompany(id) {
 return QUOTE_COMPANIES.list.find(company => company.id === id)
}
export function isQuoteAssignee(opportunity, person) {
 return Boolean(person && ['SALES','SALES_DIRECTOR','BIZ_MANAGER'].includes(person.role)
   && (person.role === 'BIZ_MANAGER' || Number(opportunity.owner_user_id) === person.userId
     || Number(opportunity.business_owner_id) === person.userId
     || (opportunity.quote_collaborator_ids || []).includes(person.userId)
     || (person.role === 'SALES_DIRECTOR' && opportunityInScope(opportunity, person))))
}
export function opportunityPipelineEnums(){const me=operatorNow();return {code:200,data:{businessPeople:demoStaff().filter(person=>person.role==='BIZ_MANAGER').map(person=>({userId:person.userId,name:person.name})),quoteStaff:demoStaff().filter(person=>['SALES','SALES_DIRECTOR','BIZ_MANAGER'].includes(person.role)).map(person=>({userId:person.userId,name:person.name})),companies:QUOTE_COMPANIES.list.filter(company=>company.enabled!==false).map(company=>({id:company.id,name:company.name_cn})),models:QUOTE_MODELS.filter(m=>m.status==='ENABLED').map(m=>({modelCode:m.model_code,modelName:m.model_name,seriesFamily:m.series_family})),stages:clone(PROJECT_STAGES),types:PROJECT_TYPES,sources:PROJECT_SOURCES,customerCategories:CUSTOMER_CATEGORIES,weeks:SIGN_WEEKS,regions:['北京','深圳'],owners:demoStaff().filter(s=>['SALES','SALES_DIRECTOR'].includes(s.role)&&(me.role!=='SALES'||s.userId===me.userId)&&(me.role!=='SALES_DIRECTOR'||s.dept===me.dept)).map(s=>({userId:s.userId,name:s.name})),people:demoStaff().map(s=>({userId:s.userId,name:s.name})),staff:STAFF.map(s=>({userId:s.userId,name:s.name}))}}}
export function saveOpportunity(payload={}){
 const me=operatorNow(),id=payload.oppId,cap=id?'opportunity.edit':'opportunity.create';let row=null
 if(id){const checked=target(id,cap,payload.rowVersion);if(checked.error)return checked.error;row=checked.row;if(me.role==='SALES'&&Number(row.owner_user_id)!==me.userId&&Number(row.create_by)!==me.userId)return denied('opportunity.edit');if(row.status!=='OPEN')return bad('已签约或丢单商机的商业信息已锁定')}
 else if(!canCap(me.role,cap))return denied(cap)
 const d={...(row||{}),...clone(payload)},draft=payload.is_draft===true
 const inputProducts = Object.hasOwn(payload, 'products') ? payload.products
   : Object.hasOwn(payload, 'model') || Object.hasOwn(payload, 'quantity')
     ? [{model:d.model, quantity:d.quantity}] : (d.products ?? [{model:d.model, quantity:d.quantity}])
 if (!Array.isArray(inputProducts)) return bad('型号需求须为明细列表','products')
 const products = inputProducts.map(item => ({
   model: String(item?.model ?? '').trim(),
   quantity: item?.quantity == null || item.quantity === '' ? null : Number(item.quantity),
 }))
 if(row&&!row.is_draft&&draft)return bad('正式商机不能退回草稿')
 const errors={};const required=(key,label)=>{if(!String(d[key]??'').trim())errors[key]=label+'必填'}
 if(!draft){for(const [key,label] of [['opp_name','项目名称'],['customer_name','客户名称'],['project_type','项目类别'],['customer_category','客户类别'],['owner_user_id','销售'],['project_source','项目来源'],['expected_month','预计签约月份'],['expected_week','预计签约周'],['tax_rate_bp','税率']])required(key,label)
 if(d.project_source==='业务合伙人')required('partner_name','合伙人名称')
 if(!amountValid(d.expected_amount))errors.expected_amount='请填写有效金额，最多两位小数'
 if (!products.length || products.some(item => !item.model)) errors.model = '请填写每行型号'
 }
 if (products.some(item => (item.quantity != null || !draft) && (!Number.isSafeInteger(item.quantity) || item.quantity <= 0))) {
   errors.products = '每行数量须为正整数'
   errors.quantity = errors.products
 }
 if (row && opportunityMainQuote(quotes, row) && row.project_type && row.project_type !== d.project_type) {
   errors.project_type = '已有报价的商机不可更换项目类别'
 }
 const company = opportunityServiceCompany(d.service_company_id)
 if ((!draft && !company && (!d.project_region || Object.hasOwn(payload,'service_company_id'))) || (d.service_company_id && (!company || (company.enabled === false && row?.service_company_id !== company.id)))) {
   errors.service_company_id = '请选择启用的服务主体'
 }
 const newBusinessForm = Object.hasOwn(payload,'service_company_id')
 if (!row && newBusinessForm) {
   required('opp_name','项目名称')
   required('customer_name','客户名称')
 }
 if (row?.commercial_identity_locked || (row && !row.is_draft && row.service_company_id)) {
   for (const key of ['opp_name','customer_name','customer_code']) {
     if (String(d[key] || '') !== String(row[key] || '')) errors[key] = '正式商机的项目和客户已锁定'
   }
 }
 if (Object.hasOwn(payload,'quote_collaborator_ids') && canCap(me.role,'opportunity.grantQuote')) {
   if (!Array.isArray(d.quote_collaborator_ids) || d.quote_collaborator_ids.some(id => !STAFF.some(person => person.userId === Number(id) && ['SALES','SALES_DIRECTOR','BIZ_MANAGER'].includes(person.role)))) errors.quote_collaborator_ids = '请选择有效的报价经办人员'
   else d.quote_collaborator_ids = [...new Set(d.quote_collaborator_ids.map(Number))]
 } else if (Object.hasOwn(payload,'quote_collaborator_ids')) {
   return denied('opportunity.grantQuote')
 }
 const mainQuote = row && opportunityMainQuote(quotes,row)
 const previousDemand = modelTotals(row?.products?.length ? row.products : [{model:row?.model,quantity:row?.quantity}])
 const nextDemand = modelTotals(products)
 const removedFilled = mainQuote?.status === 'DRAFT' && mainQuote.lines.some(line =>
   !nextDemand.has(line.modelCode) && (line.repairCode || line.levelCode || line.workOrderNo || line.remark || line.discountReason))
 if (removedFilled && !payload.confirm_quote_change) return {...bad('移除的型号已有报价内容，确认后报价草稿将提示移除对应明细'), confirmQuoteChange:true}
 if (row && mainQuote && (d.service_company_id || row.service_company_id) && !payload.confirm_quote_change) {
   const increased = [...nextDemand].some(([model,quantity]) => quantity > (previousDemand.get(model) || 0))
   const basisChanged = JSON.stringify(quoteOpportunityBasis({...d,products})) !== JSON.stringify(quoteOpportunityBasis(row))
   if (increased || (mainQuote.status !== 'DRAFT' && basisChanged)) {
     return {...bad(mainQuote.status === 'DRAFT' ? '型号或数量增加，重新打开报价草稿后将补齐明细' : '商机资料已变更，已发报价保留原快照，后续可生成新修订'), confirmQuoteChange:true}
   }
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
 if (d.service_company_id && d.business_owner_id && !STAFF.some(person=>person.userId===Number(d.business_owner_id) && person.role==='BIZ_MANAGER')) errors.business_owner_id='请选择商务人员'
 if(d.customer_code&&(d.customer_code!==row?.customer_code||d.customer_name!==row?.customer_name)){const customers=listCustomers({pageNum:1,pageSize:100000});const customer=customers.rows?.find(c=>c.customerCode===d.customer_code);if(!customer)errors.customer_name='客户不在可选范围内，请重新选择';else d.customer_name=customer.customerName}
 if(Object.keys(errors).length)return {code:500,msg:Object.values(errors)[0],fields:errors}
 if(!row){const prefix='OPP'+now().slice(0,7).replace('-',''),seq=opportunities.reduce((max,o)=>o.opp_no?.startsWith(prefix)?Math.max(max,Number(o.opp_no.slice(prefix.length))||0):max,0)+1;row={oppId:nextOpportunityId(opportunities),opp_no:prefix+String(seq).padStart(4,'0'),lead_id:null,client_id:null,status:'OPEN',stage:'NEED',source_type:'DIRECT',create_by:me.userId,createTime:now(),deleted:0,rowVersion:0};opportunities.unshift(row)}
 const before=clone({...row,pipeline_logs:undefined})
 for(const key of ['opp_name','customer_name','customer_code','service_company_id','project_region','project_type','customer_category','project_source','partner_name','expected_month','expected_week','delivery_owner_id','business_owner_id','expected_payment_date','remark'])row[key]=String(d[key]??'').trim()
 if (newBusinessForm && row.opp_name && row.customer_name) row.commercial_identity_locked = true
 if (company) row.service_company_name = company.name_cn
 if (canCap(me.role,'opportunity.grantQuote') && Object.hasOwn(payload,'quote_collaborator_ids')) row.quote_collaborator_ids = d.quote_collaborator_ids
 row.owner_user_id=owner.userId;row.ownerName=owner.name;row.is_draft=draft;row.pipeline_version=1;row.tax_rate_bp=d.tax_rate_bp==null||d.tax_rate_bp===''?null:Number(d.tax_rate_bp)
 row.expected_amount=d.expected_amount==null||d.expected_amount===''?null:Math.round(Number(d.expected_amount)*100)/100;row.amount=row.expected_amount??0;row.products=products;row.model=products[0]?.model||'';row.quantity=products[0]?.quantity??null;row.project_stage=row.project_stage||projectStage(row)
 audit(row,id?'EDIT':'CREATE',before,me);return result(row)
}
export function saveOpportunityQuoteInitiation(id, payload = {}) {
 const me = operatorNow()
 if (!canCap(me.role, 'quote.create')) return denied('quote.create')
 const row = opportunities.find(o => o.oppId === Number(id) && !o.deleted)
 if (!row) return bad('商机不存在')
 if (!opportunityInScope(row, me)) return {code:403, msg:'该商机不在你的数据范围内，如需操作请联系管理员'}
 if (payload.rowVersion != null && Number(payload.rowVersion) !== Number(row.rowVersion || 1)) return bad('商机已被修改，请刷新后重试', 'rowVersion')
 if (row.is_draft || row.status !== 'OPEN') return bad('只有正式进行中的商机可以发起报价')
 if (projectStage(row) === 'VERIFY') {
   const before = clone({...row, pipeline_logs:undefined})
   row.project_stage = 'QUOTE'
   row.stage = 'QUOTE'
   audit(row, 'QUOTE_INIT', before, me)
 }
 return result(row)
}
export function saveOpportunityPmcNotice(id, payload = {}) {
 const checked = target(id, 'opportunity.edit', payload.rowVersion)
 if (checked.error) return checked.error
 const {row, me} = checked
 if (row.is_draft || row.status !== 'OPEN') return bad('只有正式进行中的商机可通知 PMC')
 if (row.project_type !== '维修') return bad('只有维修商机需要通知 PMC 建单')
 const before = clone({...row, pipeline_logs:undefined})
 row.pmc_notified_at = now()
 audit(row, 'NOTIFY_PMC', before, me)
 return result(row)
}
export function saveOpportunityProjectStage(id, payload = {}) {
 const completing = payload.project_stage === 'ACCEPTED'
 const t = target(id, completing ? 'opportunity.complete' : 'opportunity.stage', payload.rowVersion)
 if (t.error) return t.error
 const {row, me} = t
 if (row.is_draft || row.status !== 'WIN') return bad('报价和签约阶段由单据自动推进，请先登记签约')
 const current = projectStage(row)
 if (current === 'NEGOTIATION' && payload.project_stage === 'DELIVERY') {
   const before = clone({...row, pipeline_logs:undefined})
   row.project_stage = 'DELIVERY'
   audit(row, 'STAGE', before, me)
   return result(row)
 }
 if (current !== 'DELIVERY' || !completing) return bad('请依次推进交付和验收/出库')
 if (!['SUPER_ADMIN','SALES_DIRECTOR'].includes(me.role)
   && ![row.create_by,row.owner_user_id].some(userId => Number(userId) === Number(me.userId))) {
   return {code:403,msg:'仅创建人、负责销售或有权限的销售负责人可确认完成'}
 }
 if (!validDate(payload.completed_date) || payload.completed_date > todayStr() || payload.completed_date < (row.sign_date || '')) {
   return bad('请填写有效的实际结束日期','completed_date')
 }
 if (payload.repair_succeeded === 'NO') {
   const failureReason = String(payload.delivery_failure_reason || '').trim()
   if (!failureReason) return bad('请填写交付失败原因','delivery_failure_reason')
   const before = clone({...row, pipeline_logs:undefined})
   Object.assign(row, {status:'DELIVERY_FAILED', completed_date:payload.completed_date, delivery_failure_reason:failureReason})
   const evidenceText = String(payload.completion_evidence || '').trim()
   if (evidenceText) row.completion_evidence = evidenceText
   audit(row, 'DELIVERY_FAIL', before, me)
   return result(row)
 }
 const evidence = String(payload.completion_evidence || '').trim()
 if (!evidence) return bad('请填写项目结束依据','completion_evidence')
 let repairException = null
 if (row.project_type==='维修') {
   const uncovered = repairFulfillment(row).coverage.filter(item=>item.missing>0)
     .map(item=>({model:item.model,quantity:item.missing}))
   if (uncovered.length) {
     const reason = String(payload.repair_exception_reason || '').trim()
     const detail = String(payload.repair_exception_evidence || '').trim()
     if (!reason || reason.length>500) return bad('工单未补齐，请关联工单或填写未关联原因（最多 500 字）','repair_exception_reason')
     if (!detail || detail.length>500) return bad('请填写未关联设备的验收凭据（最多 500 字）','repair_exception_evidence')
     repairException = {reason,evidence:detail,uncovered}
   }
 }
 const amounts = pipelineView(row)
 const settled = amounts.receivedAmount != null && amounts.unreceivedAmount === 0
 const before = clone({...row, pipeline_logs:undefined})
 Object.assign(row, {
   project_stage: settled ? 'PAYMENT_CLOSED' : 'ACCEPTED',
   completed_date: payload.completed_date,
   completion_evidence: evidence,
   ...(settled ? {payment_closed_at: now()} : {}),
 })
 if (repairException) row.repair_fulfillment_exception = repairException
 audit(row, 'STAGE', before, me)
 return result(row)
}
export function saveOpportunitySigning(id,payload={}){
 const t=target(id,'opportunity.win',payload.rowVersion);if(t.error)return t.error;const {row,me}=t
 if(row.is_draft||row.status!=='OPEN')return bad('只有正式进行中的商机可以登记签约')
 if (!validDate(payload.sign_date)) return bad('请选择签约日期','sign_date')
 if (!payload.quote_ref) return bad('请选择当前已被客户接受的报价','quote_ref')
 const found = getQuote(payload.quote_ref)
 if (found.code !== 200) return found
 const quote = found.data
 if (quote.isHistorical || quote.status !== 'ACCEPTED' || Number(quote.opportunityId) !== Number(id)
   || opportunityMainQuote(quotes, row)?.quoteNo !== quote.quoteNo) {
   return bad('请选择本商机报价主单当前已接受的修订','quote_ref')
 }
 if (quote.opportunityChanges) return bad('报价与最新商机资料存在差异，请发出并确认新修订后再签约','quote_ref')
 if (!canCap(me.role,'quote.contract')) return denied('quote.contract')
 if (!Number.isSafeInteger(quote.amountInclTaxFen) || quote.amountInclTaxFen <= 0 || quote.amountInclTaxFen > 100_000_000_000
   || (payload.contract_amount != null && Math.round(Number(payload.contract_amount)*100) !== quote.amountInclTaxFen)) {
   return bad('签约金额须与报价含税金额一致，且不超过十亿元','contract_amount')
 }
 const before = clone({...row,pipeline_logs:undefined})
 const moved = contractQuote(quote.revisionRef,OPPORTUNITY_SIGNING)
 if (moved.code !== 200) return moved
 const written = winOpportunity(id, {contract_amount:quote.amountInclTaxFen/100, sign_date:payload.sign_date, order_no:String(payload.order_no||'').trim()}, OPPORTUNITY_SIGNING)
 if (written.code !== 200) return written
 row.project_stage = 'NEGOTIATION'
 row.main_quote_no = quote.quoteNo
 row.signed_quote_ref = quote.revisionRef
 row.signed_products = quote.lines.map(line => ({model:line.modelCode, quantity:line.quantity}))
 audit(row,'SIGN',before,me);return result(row)
}
export function saveOpportunityFinance(id,payload={}){
 const t=target(id,'opportunity.finance',payload.rowVersion);if(t.error)return t.error;const {row,me}=t
 if(row.status!=='WIN')return bad('请先登记签约')
 if (projectStage(row) === 'PAYMENT_CLOSED' && Number(payload.received_amount) !== Number(row.contract_amount)) return bad('已回款闭环商机的回款必须保持结清','received_amount')
 for(const key of ['received_amount','invoiced_amount'])if(payload[key]!=null&&payload[key]!==''&&(!amountValid(payload[key])||Number(payload[key])>Number(row.contract_amount)))return bad('累计金额须在零与实际签约金额之间，最多两位小数',key)
 if(payload.expected_payment_date&&!validDate(payload.expected_payment_date))return bad('请选择有效日期','expected_payment_date')
 const before=clone({...row,pipeline_logs:undefined});for(const key of ['received_amount','invoiced_amount'])row[key]=payload[key]==null||payload[key]===''?null:Math.round(Number(payload[key])*100)/100
 row.expected_payment_date=String(payload.expected_payment_date||'')
 if (projectStage(row) === 'ACCEPTED' && row.received_amount != null && Math.round((Number(row.contract_amount) - Number(row.received_amount)) * 100) === 0) {
   row.project_stage = 'PAYMENT_CLOSED'
   row.payment_closed_at = now()
 }
 audit(row,'FINANCE',before,me);return result(row)
}
export function reportPipeline(query = {}) {
 const me = operatorNow()
 const rows = opportunities.filter(o => !o.deleted && opportunityInScope(o, me))
   .map(o => ({...o, customerName:o.customer_name || leads.find(l => l.leadId === o.lead_id)?.customerName || ''}))
 if (!query.trend) return {code:200, data:pipelineSummary(filterPipelineRows(rows, query))}

 const months = monthlyBuckets(query, {signedAmountFen:0})
 for (const row of filterPipelineRows(rows, query)) {
   if (row.is_draft || row.status !== 'WIN' || row.contract_amount == null) continue
   const bucket = months.get(reportMonth(row.sign_date))
   if (bucket) bucket.signedAmountFen += Math.round(Number(row.contract_amount) * 100)
 }
 return {code:200, data:{trend:[...months.values()]}}
}

export function saveOpportunityLoss(id,payload={}){const t=target(id,'opportunity.lose',payload.rowVersion);if(t.error)return t.error;const {row,me}=t;if(row.is_draft)return bad('草稿不能登记丢单');const before=clone({...row,pipeline_logs:undefined}),stage=projectStage(row),version=row.rowVersion||1;const r=loseOpportunity(id,payload,OPPORTUNITY_SIGNING);if(r.code!==200)return r;row.project_stage=stage;row.rowVersion=version;audit(row,'LOSE',before,me);return result(row)}

export function getOpportunityQuotePrefill(id){
 const me=operatorNow();if(!canCap(me.role,'quote.create'))return denied('quote.create')
 const found=getOpportunity(Number(id));if(found.code!==200)return found;const o=found.data.opp
 if(o.isDraft)return bad('请先完善商机并正式保存')
 const raw=opportunities.find(row=>row.oppId===o.oppId)
 const basis=quoteOpportunityBasis({...raw,customerName:o.customerName,customerCode:o.customerCode})
 const customer=o.customerCode?(raw.service_company_id ? getMesCustomer(o.customerCode) : getCustomer(o.customerCode)):null,c=customer?.code===200?customer.data.customer||customer.data:null
 return {code:200,data:{opportunityId:o.oppId,oppNo:o.opp_no,projectName:o.opp_name,customerCode:o.customerCode||'',customerName:o.customerName,contactName:c?.contactName||'',contactPhone:c?.contactPhone||'',salesOwnerId:o.owner_user_id,salesOwnerName:o.ownerName,quoteType:({'维修':'REPAIR','维保':'MAINT'})[o.project_type]||'',modelCode:o.model,quantity:o.quantity,products:raw.service_company_id?basis.products:o.products,taxRateBp:o.tax_rate_bp,companyId:basis.companyId,managed:Boolean(raw.service_company_id),businessOwnerId:Number(o.business_owner_id)||null,quoteOwners:demoStaff().filter(person=>isQuoteAssignee(raw,person)).map(person=>({userId:person.userId,name:person.name}))}}
}
