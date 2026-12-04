import { todayStr } from '../../date.js'
export const PROJECT_STAGES=[{value:'VERIFY',label:'商机验证',probability:10},{value:'QUOTE',label:'报价',probability:30},{value:'NEGOTIATION',label:'商务谈判／投标／合同',probability:50},{value:'DELIVERY',label:'交付',probability:80},{value:'ACCEPTED',label:'验收/出库',probability:100},{value:'PAYMENT_CLOSED',label:'回款闭环',probability:100}]
export const PROJECT_TYPES=['维修','维保']
export const PROJECT_SOURCES=['公司客户','自主挖掘','股东','市场活动','400','业务合伙人']
export const CUSTOMER_CATEGORIES=[{value:'INSTALLED_BASE',label:'Installed Base · 存量老客户'},{value:'NEW_LOGO',label:'New logo · 新客户'}]
export const SIGN_WEEKS=['第一周','第二周','第三周','第四周','第五周']
export function projectStage(row){return row.project_stage||({NEED:'VERIFY',QUOTE:'QUOTE',BID:'NEGOTIATION',WIN_BID:'NEGOTIATION'}[row.stage])||'VERIFY'}
function calcAgingDays(completedDate){
 if(!completedDate||!/^\d{4}-\d{2}-\d{2}$/.test(completedDate))return 0
 const [cy,cm,cd]=completedDate.split('-').map(Number),[ty,tm,td]=todayStr().split('-').map(Number)
 return Math.max(0,Math.round((Date.UTC(ty,tm-1,td)-Date.UTC(cy,cm-1,cd))/86400000))
}
export function pipelineView(row){
 const stage=projectStage(row),signed=row.status==='WIN',failed=row.status==='DELIVERY_FAILED',contracted=signed||failed,amount=row.expected_amount??row.amount??null,actual=contracted?(row.contract_amount??null):null
 const received=row.received_amount??null,invoiced=row.invoiced_amount??null
 const unreceivedAmount=contracted&&actual!=null&&received!=null?Math.round((actual-received)*100)/100:null
 const uninvoicedAmount=contracted&&actual!=null&&invoiced!=null?Math.round((actual-invoiced)*100)/100:null
 const agingDays=signed&&stage==='ACCEPTED'&&(unreceivedAmount==null||unreceivedAmount>0)?calcAgingDays(row.completed_date):null
 return {projectStage:stage,projectStageName:PROJECT_STAGES.find(s=>s.value===stage)?.label||stage,successRate:failed?0:(PROJECT_STAGES.find(s=>s.value===stage)?.probability??null),
  expectedAmount:amount,actualAmount:actual,displayAmount:contracted?actual:amount,amountLabel:contracted?'签约金额':'预计金额',
  customerName:row.customer_name||'',project_region:row.project_region||'',project_type:row.project_type||'',customer_category:row.customer_category||'',project_source:row.project_source||'',
  expected_month:row.expected_month||(row.expect_sign_date||'').slice(0,7),expected_week:row.expected_week||'',model:row.model??row.products?.[0]?.model??'',quantity:row.quantity??row.products?.[0]?.quantity??null,
  products:(row.products?.length?row.products:(row.model?[{model:row.model,quantity:row.quantity}]:[])).map(item=>({...item})),
  receivedAmount:received,invoicedAmount:invoiced,unreceivedAmount,uninvoicedAmount,agingDays,
  rowVersion:Number(row.rowVersion||1),isDraft:row.is_draft===true,statusName:row.is_draft?'草稿':signed?'已签约':failed?'交付失败':row.status==='LOSE'?'丢单':'进行中'}
}
export function filterPipelineRows(rows,q={}){
 const kw=String(q.keyword||'').trim().toLowerCase()
 return rows.filter(row=>{
  const v=pipelineView(row)
  return (!q.stage||row.stage===q.stage)&&(!q.project_stage||v.projectStage===q.project_stage)&&(!q.status||(q.status==='DRAFT'?v.isDraft:!v.isDraft&&row.status===q.status))&&(!q.owner_user_id||Number(row.owner_user_id)===Number(q.owner_user_id))
   &&(!q.project_region||v.project_region===q.project_region)&&(!q.service_company_id||row.service_company_id===q.service_company_id)&&(!q.project_type||v.project_type===q.project_type)&&(!q.customer_category||v.customer_category===q.customer_category)&&(!q.expected_month||v.expected_month===q.expected_month)&&(!q.expected_week||v.expected_week===q.expected_week)
   &&(!kw||[row.opp_no,row.opp_name,row.customer_name,row.customerName].some(value=>String(value||'').toLowerCase().includes(kw)))
   &&(!q.startDate||String(row.createTime||'')>=q.startDate)&&(!q.endDate||String(row.createTime||'')<=q.endDate+' 23:59:59')
 })
}
export function pipelineSummary(rows){
 const formal=rows.filter(row=>!row.is_draft).map(row=>({...row,expected_month:pipelineView(row).expected_month})),open=formal.filter(row=>row.status==='OPEN'),signed=formal.filter(row=>row.status==='WIN'),lost=formal.filter(row=>row.status==='LOSE'),deliveryFailed=formal.filter(row=>row.status==='DELIVERY_FAILED')
 const sum=(items,key)=>Math.round(items.reduce((n,row)=>n+Number(row[key]||0),0)*100)/100
 const views=signed.map(row=>({...row,...pipelineView(row)}))
 const pendingClosure=views.filter(r=>r.projectStage==='ACCEPTED'&&(r.unreceivedAmount==null||r.unreceivedAmount>0))
 const group=(key,label,source=formal)=>[...new Set(source.map(row=>row[key]||'-'))].map(value=>{const items=source.filter(row=>(row[key]||'-')===value);return {value,label:label?.(value)||value,count:items.length,expectedAmount:sum(items.filter(r=>r.status==='OPEN').map(r=>({...r,expected_amount:r.expected_amount??r.amount})),'expected_amount'),actualAmount:sum(items.filter(r=>r.status==='WIN'),'contract_amount')}})
 return {total:formal.length,drafts:rows.length-formal.length,open:open.length,win:signed.length,lose:lost.length,deliveryFailed:deliveryFailed.length,pendingPaymentClosure:pendingClosure.length,maxAgingDays:pendingClosure.reduce((m,r)=>Math.max(m,r.agingDays||0),0),winRate:signed.length+lost.length?Math.round(signed.length/(signed.length+lost.length)*1000)/10:0,
  openAmount:sum(open.map(r=>({...r,expected_amount:r.expected_amount??r.amount})),'expected_amount'),contractAmount:sum(signed,'contract_amount'),receivedAmount:signed.length&&!views.some(r=>r.receivedAmount!=null)?null:sum(views,'receivedAmount'),invoicedAmount:signed.length&&!views.some(r=>r.invoicedAmount!=null)?null:sum(views,'invoicedAmount'),unreceivedAmount:signed.length&&!views.some(r=>r.unreceivedAmount!=null)?null:sum(views,'unreceivedAmount'),uninvoicedAmount:signed.length&&!views.some(r=>r.uninvoicedAmount!=null)?null:sum(views,'uninvoicedAmount'),financeIncomplete:views.filter(r=>r.receivedAmount==null||r.invoicedAmount==null).length,
  byProjectStage:PROJECT_STAGES.map(stage=>{const items=formal.filter(row=>projectStage(row)===stage.value);return {value:stage.value,label:stage.label,count:items.length,expectedAmount:sum(items.filter(r=>r.status==='OPEN').map(r=>({...r,expected_amount:r.expected_amount??r.amount})),'expected_amount'),actualAmount:sum(items.filter(r=>r.status==='WIN'),'contract_amount')}}),
  byMonth:group('expected_month',null,open).sort((a,b)=>a.value.localeCompare(b.value)),byCompany:group('service_company_id',id=>formal.find(row=>row.service_company_id===id)?.service_company_name || '—'),byRegion:group('project_region'),byType:group('project_type'),byOwner:group('owner_user_id'),byCustomerCategory:group('customer_category')}
}
export function moneyPair(value){if(value==null||value==='')return {yuan:'—',wan:''};const n=Number(value);return {yuan:'¥'+n.toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2}),wan:(n/10000).toLocaleString('zh-CN',{maximumFractionDigits:4})+' 万元'}}
