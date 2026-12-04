<template>
  <div class="quote-list">
    <div class="page-head"><div><h2>报价单列表</h2></div><div class="list-actions"><el-button :icon="Refresh" @click="load">刷新</el-button><el-button @click="exportWorkbook">导出</el-button><el-button v-if="can('quote.create')" type="primary" @click="router.push('/quote/new')">＋ 新建报价</el-button></div></div>
    <div class="quote-kpis"><div v-for="k in kpis" :key="k.label" class="quote-kpi" :title="k.title || k.label"><span class="kpi-icon" :class="k.tone">{{ k.icon }}</span><div><b>{{ k.value }}</b><span>{{ k.label }}</span></div></div></div>
    <el-card ref="listCard" shadow="never">
      <div class="quote-filters">
        <div class="quote-searches"><el-input v-model="q.quoteNo" clearable placeholder="报价单号" aria-label="按单号模糊搜索"/><el-input v-model="q.project" clearable placeholder="项目名称" aria-label="按项目模糊搜索"/>
        <el-input v-model="q.customer" clearable placeholder="客户名称" aria-label="按客户模糊搜索"/><el-autocomplete v-model="q.salesOwner" clearable :fetch-suggestions="searchSalesOwners" placeholder="报价负责人" aria-label="按报价负责人模糊搜索"/></div>

        <el-select v-model="q.status" clearable placeholder="全部状态" aria-label="按状态筛选"><el-option v-for="s in enums.statuses" :key="s.value" :label="s.label" :value="s.value"/></el-select>
        <el-select v-model="q.approvalStatus" clearable placeholder="全部审批" aria-label="按审批状态筛选"><el-option v-for="(label,key) in quoteApprovalLabels" :key="key" :label="label" :value="key"/></el-select>
        <el-select v-model="q.quoteType" clearable placeholder="全部类型" aria-label="按类型筛选"><el-option v-for="s in enums.quoteTypes" :key="s.value" :label="s.label" :value="s.value"/></el-select>
        <el-date-picker v-model="createdRange" type="daterange" value-format="YYYY-MM-DD" range-separator="至" start-placeholder="创建起" end-placeholder="创建止" aria-label="按创建日期筛选"/>
        <div class="filter-end"><span class="muted">共 <b>{{ total }}</b> 张</span></div>
      </div>
      <el-empty v-if="errorMsg" :description="errorMsg"><el-button @click="load">重试</el-button></el-empty>
      <el-empty v-else-if="!rows.length" :description="emptyText"><el-button v-if="isApprovalReviewer" class="mt12" type="primary" @click="goApprovals">去审批进度</el-button><el-button v-else-if="emptyReason==='NO_DATA' && can('quote.create')" class="mt12" type="primary" @click="router.push('/quote/new')">新建第一张报价单</el-button><el-button v-else-if="!emptyReason" class="mt12" @click="resetQuery">清空筛选</el-button></el-empty>
      <el-table v-else highlight-current-row row-key="quoteNo" :data="rows" :max-height="tableHeight" v-loading="loading" data-guide="quote-table">
        <el-table-column label="报价单号 / 版本" min-width="140"><template #default="{row}"><el-link underline="never" type="primary" class="mono" @click="preview(row)">{{ row.quoteNo }}</el-link> <el-tag size="small" type="info">v{{ row.revisionNo }}</el-tag><div class="table-sub">{{ (row.updateTime || row.createTime || '').slice(0,10) }}</div></template></el-table-column>
        <el-table-column label="类型" width="60"><template #default="{row}"><el-tag :type="row.quoteType==='MAINT'?'primary':'info'" size="small">{{ enumLabel(enums.quoteTypes,row.quoteType) }}</el-tag></template></el-table-column>
        <el-table-column label="项目 / 客户" min-width="156" show-overflow-tooltip><template #default="{row}"><b>{{ row.projectName || '—' }}</b><div class="table-sub">{{ row.customerName }}</div></template></el-table-column>
        <el-table-column label="报价负责人" min-width="80" show-overflow-tooltip><template #default="{row}">{{ row.salesOwnerName }}</template></el-table-column>
        <el-table-column label="创建人" min-width="96" show-overflow-tooltip><template #default="{row}">{{ row.createByName || '-' }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{row}"><QuoteStatusTag :status="row.status" :label="enumLabel(enums.statuses,row.status)"/><div v-if="approvalNote(row)" class="table-sub" :class="{'danger-text':['RETURNED','STALE'].includes(row.approval?.status)}">{{ approvalNote(row) }}</div><div v-if="row.needsPricingRefresh" class="danger-text table-sub">待重新核价</div></template></el-table-column>
        <el-table-column label="最差行折扣" width="66" align="right"><template #default="{row}"><b>{{ row.minCoefficientBp == null ? '—' : row.minCoefficientBp / 100 + '%' }}</b><div class="table-sub">第 {{ row.minCoefficientLineNo || '—' }} 行</div></template></el-table-column>
        <el-table-column label="含税合计（元）" min-width="108" show-overflow-tooltip align="right"><template #default="{row}"><b>{{ fenToYuanText(row.amountInclTaxFen) }}</b></template></el-table-column>
        <el-table-column label="操作" width="128" fixed="right" class-name="quote-action-column"><template #default="{row}"><div class="row-actions"><el-button link type="primary" @click="preview(row)">预览</el-button><el-button v-if="row.status==='DRAFT' && !row.commercialLocked && !row.restoredFromRevision && !approvalPending(row) && can('quote.edit')" link type="primary" @click="edit(row)">编辑</el-button><el-dropdown trigger="click"><el-button link type="primary" :icon="MoreFilled" aria-label="更多操作" title="更多操作"/><template #dropdown><el-dropdown-menu>
          <el-dropdown-item v-if="row.status==='DRAFT' && !row.commercialLocked && !row.requiresOpportunitySetup && (!row.approval || row.approval.canIssue) && can('quote.issue')" @click="issue(row)">发出报价</el-dropdown-item>
          <el-dropdown-item v-if="row.status==='ISSUED' && !row.commercialLocked && !row.requiresOpportunitySetup && can('quote.revise')" @click="withdraw(row)">撤回（回草稿）</el-dropdown-item><el-dropdown-item v-if="row.status==='ISSUED' && !row.commercialLocked && can('quote.accept')" @click="openFeedback(row)">登记客户反馈</el-dropdown-item>
          <el-dropdown-item v-if="(['ISSUED','ACCEPTED','REJECTED','EXPIRED','VOID'].includes(row.status)||row.status==='DRAFT'&&row.restoredFromRevision) && !row.commercialLocked && !row.requiresOpportunitySetup && can('quote.revise')" @click="revise(row)">改价（生成 v{{ row.revisionNo+1 }}）</el-dropdown-item>
          <el-dropdown-item @click="openHistory(row)">历史版本</el-dropdown-item>
          <el-dropdown-item v-if="row.status==='ACCEPTED' && can('quote.contract')" @click="contract(row)">登记签约</el-dropdown-item>
          <el-dropdown-item v-if="!['VOID','CONTRACTED','REJECTED'].includes(row.status) && !row.commercialLocked && can('quote.void')" divided @click="voidRow(row)"><span class="danger-text">作废</span></el-dropdown-item>
          <el-dropdown-item v-if="row.status==='DRAFT' && row.revisionNo===1 && !row.commercialLocked && !approvalPending(row) && can('quote.delete')" divided @click="deleteRow(row)"><span class="danger-text">删除</span></el-dropdown-item>
        </el-dropdown-menu></template></el-dropdown></div></template></el-table-column>
      </el-table>
      <el-pagination v-if="total" class="pager" v-model:current-page="q.pageNum" :page-size="10" :total="total" layout="total, prev, pager, next" @current-change="load"/>
    </el-card>
    <el-dialog append-to-body v-model="feedback.visible" title="登记客户反馈" width="520px"><el-form label-width="88px"><el-form-item label="报价单">{{ feedback.quoteNo }}</el-form-item><el-form-item label="反馈结果"><el-radio-group v-model="feedback.result"><el-radio value="ACCEPTED">客户接受</el-radio><el-radio value="REJECTED">客户拒绝</el-radio></el-radio-group></el-form-item><el-form-item v-if="feedback.result==='REJECTED'" label="拒绝原因" required :error="feedback.error"><el-input v-model="feedback.reason" type="textarea" :rows="3" placeholder="请填写拒绝原因"/></el-form-item></el-form><template #footer><el-button @click="feedback.visible=false">取消</el-button><el-button type="primary" @click="submitFeedback">提交</el-button></template></el-dialog>
    <el-dialog append-to-body v-model="history.visible" :title="'历史版本 · '+history.quoteNo" width="min(760px,94vw)"><el-table highlight-current-row row-key="revisionId" :data="history.rows.slice((history.page-1)*10,history.page*10)" :max-height="340" @row-click="preview"><el-table-column label="版本" width="105"><template #default="{row}"><el-link type="primary" @click.stop="preview(row)">v{{ row.revisionNo }}</el-link><el-tag v-if="!row.isHistorical" size="small" class="ml8">当前</el-tag></template></el-table-column><el-table-column label="状态" width="90"><template #default="{row}"><QuoteStatusTag :status="row.status" :label="enumLabel(enums.statuses,row.status)"/></template></el-table-column><el-table-column label="含税合计（元）" min-width="125"><template #default="{row}">{{ fenToYuanText(row.amountInclTaxFen) }}</template></el-table-column><el-table-column label="创建时间 / 修订原因" min-width="200"><template #default="{row}">{{ row.revisionCreatedAt || row.createTime }}<div class="table-sub">{{ row.revisionReason || '首次报价' }}</div></template></el-table-column></el-table><el-pagination v-model:current-page="history.page" :page-size="10" :total="history.rows.length" layout="total, prev, pager, next" class="mt12"/></el-dialog>
  </div>
</template>
<script setup>
import {computed,nextTick,onMounted,onBeforeUnmount,reactive,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ElMessage,ElMessageBox} from 'element-plus'
import {Refresh,MoreFilled} from '@element-plus/icons-vue'
import Mock from '@/mock'
import {canCap} from '@/permissions'
import {enumLabel,fenToYuanText} from '@/quote-display'
import {quoteApprovalLabels} from '@/lib/quote/approval-display'
import {quoteWorkbook,serializeQuoteWorkbook} from '@/lib/quote/quote-workbook'
import {showQuoteIssueProblems} from '@/lib/quote/issue-feedback'
import QuoteStatusTag from './components/QuoteStatusTag.vue'
import { QUOTE_REVIEWER_ROLE } from '@/mock/constants.js'
const route=useRoute(),router=useRouter(),role=Mock.crmMe().data?.role
const isApprovalReviewer=role===QUOTE_REVIEWER_ROLE
const goApprovals=()=>router.push({path:'/workbench',query:{tab:'approvals',scope:'pending'}})
const approvalPending=row=>['REVIEW','ESCALATED'].includes(row.approval?.status)
const approvalNote=row=>{const status=row.approval?.status;return status&&status!=='UNSUBMITTED'?quoteApprovalLabels[status]:''}
const can=cap=>canCap(role,cap),enums=ref({quoteTypes:[],statuses:[]}),rows=ref([]),total=ref(0),stats=ref({}),loading=ref(false),errorMsg=ref(''),emptyReason=ref(''),createdRange=ref(route.query.createdFrom&&route.query.createdTo?[String(route.query.createdFrom),String(route.query.createdTo)]:[]),listCard=ref(),tableHeight=ref(400)
const salesOwners=ref([])
const q=reactive({quoteNo:String(route.query.quoteNo||''),project:String(route.query.project||''),salesOwner:String(route.query.salesOwner||''),customer:String(route.query.customer||''),status:String(route.query.status||''),approvalStatus:String(route.query.approvalStatus||''),quoteType:String(route.query.quoteType||''),pageNum:1,pageSize:10,customerCode:route.query.customerCode||'',opportunityId:route.query.opportunityId||''})
const history=reactive({visible:false,quoteNo:'',rows:[],page:1})
const feedback=reactive({visible:false,quoteNo:'',result:'ACCEPTED',reason:'',error:''})
const kpis=computed(()=>[{icon:'📄',tone:'blue',value:stats.value.currentTotal||0,label:'报价单总数',title:`按主单号统计，另有 ${Math.max(0,(stats.value.total||0)-(stats.value.currentTotal||0))} 个历史修订版本`},{icon:'📤',tone:'cyan',value:stats.value.issued||0,label:'已发出待反馈'},{icon:'✅',tone:'green',value:stats.value.accepted||0,label:'客户接受待转合同'},{icon:'💰',tone:'purple',value:fenToYuanText(stats.value.inFlightAmountFen||0),label:'在途含税合计（元）'}])
const emptyText=computed(()=>isApprovalReviewer?'审批任务请到「工作台 → 审批进度」查看':emptyReason.value==='OUT_OF_SCOPE'?'暂无你有权查看的报价单':emptyReason.value==='NO_DATA'?'还没有报价单':'没有符合条件的报价单')
function query(){return {...q,createdFrom:createdRange.value?.[0]||'',createdTo:createdRange.value?.[1]||''}}
function load(){loading.value=true;const r=Mock.listQuotes(query());loading.value=false;if(r.code!==200){rows.value=[];errorMsg.value=r.msg;return}errorMsg.value='';rows.value=r.rows||[];total.value=r.total||0;stats.value=r.stats||{};salesOwners.value=r.filterOptions?.salesOwners||[];emptyReason.value=r.emptyReason||'';nextTick(sizeTable)}
function resetQuery(){Object.assign(q,{quoteNo:'',project:'',salesOwner:'',customer:'',status:'',approvalStatus:'',quoteType:'',pageNum:1,customerCode:'',opportunityId:''});createdRange.value=[];load()}
function preview(row){router.push(`/quote/${row.revisionRef || row.quoteNo}/preview`)}
function edit(row){router.push(`/quote/${row.revisionRef || row.quoteNo}`)}
function notify(r){if(r.code!==200){ElMessage.error(r.msg);return false}ElMessage.success(r.msg);load();return true}
async function confirm(message,title='确认操作',danger=false){try{await ElMessageBox.confirm(message,title,{type:'warning',confirmButtonText:'确认',cancelButtonText:'取消',...(danger?{confirmButtonClass:'el-button--danger'}:{})});return true}catch{return false}}
async function issue(row){
  const ref=row.revisionRef || row.quoteNo
  const validation=Mock.validateQuoteIssue(ref)
  if(validation.code!==200)return showQuoteIssueProblems(validation.issues || [{msg:validation.msg}])
  if(!await confirm('发出后本版内容和金额冻结，确认发出？','发出报价'))return
  const result=Mock.issueQuote(ref, { rowVersion: row.rowVersion })
  if(result.issues?.length)return showQuoteIssueProblems(result.issues)
  notify(result)
}
function contract(row){
 const result=Mock.getOpportunity(row.opportunityId)
 if(result.code!==200 || result.data?.opp?.status!=='OPEN')return ElMessage.warning('请在进行中的关联商机内登记签约')
 router.push({path:'/opportunity/'+row.opportunityId,query:{signQuote:row.revisionRef||row.quoteNo}})
}
async function deleteRow(row){if(await confirm(`确认删除草稿 ${row.quoteNo}？`,'删除报价单',true))notify(Mock.deleteQuote(row.revisionRef || row.quoteNo))}
async function voidRow(row){try{const {value}=await ElMessageBox.prompt('请输入作废原因（至少 2 个字）','作废报价单',{inputValidator:v=>String(v||'').trim().length>=2||'请填写至少 2 个字的原因',confirmButtonText:'确认作废',confirmButtonClass:'el-button--danger',cancelButtonText:'取消',type:'warning'});notify(Mock.voidQuote(row.revisionRef || row.quoteNo,{reason:value}))}catch{}}
function openFeedback(row){Object.assign(feedback,{visible:true,quoteNo:row.quoteNo,revisionRef:row.revisionRef,result:'ACCEPTED',reason:'',error:''})}
function submitFeedback(){if(feedback.result==='REJECTED'&&feedback.reason.trim().length<2){feedback.error='请填写至少 2 个字的拒绝原因';return}const r=feedback.result==='ACCEPTED'?Mock.acceptQuote(feedback.revisionRef || feedback.quoteNo):Mock.rejectQuote(feedback.revisionRef || feedback.quoteNo,{reason:feedback.reason});if(notify(r))feedback.visible=false}
async function withdraw(row){if(!await confirm(`撤回后生成 v${row.revisionNo+1} 草稿，原 v${row.revisionNo} 只读保留。确认撤回？${row.opportunityChanges?.quantities.some(item=>item.requested===0)?' 新草稿会移除商机已删除的型号。':''}`,'撤回报价',true))return;const r=Mock.createQuoteRevision(row.revisionRef||row.quoteNo,{reason:'撤回报价，重新准备报价',rowVersion:row.rowVersion,confirmRemovedModels:true});if(r.code!==200)return ElMessage.error(r.msg);ElMessage.success(r.msg);router.push(`/quote/${r.data.revisionRef}`)}
async function revise(row){try{const {value}=await ElMessageBox.prompt(`${row.opportunityChanges?.quantities.some(item=>item.requested===0)?'新修订会移除商机已删除的型号。':''}生成 v${row.revisionNo+1} 草稿，原 v${row.revisionNo} 永久保留只读。已审批价格需对应原修订号，改价后请重新核对审批。请输入修订原因：`,'改价生成修订版',{inputType:'textarea',inputValidator:v=>String(v||'').trim().length>=2||'修订原因至少 2 个字',confirmButtonText:'生成修订草稿',cancelButtonText:'取消'});const r=Mock.createQuoteRevision(row.revisionRef||row.quoteNo,{reason:value,rowVersion:row.rowVersion,confirmRemovedModels:true});if(r.code!==200)return ElMessage.error(r.msg);ElMessage.success(r.msg);router.push(`/quote/${r.data.revisionRef}`)}catch{}}
function openHistory(row){const r=Mock.listQuoteVersions(row.quoteNo);if(r.code!==200)return ElMessage.error(r.msg);Object.assign(history,{visible:true,quoteNo:row.quoteNo,rows:r.rows,page:1})}
function searchSalesOwners(text,callback){const keyword=String(text||'').toLowerCase();callback(salesOwners.value.filter(name=>name.toLowerCase().includes(keyword)).map(value=>({value})))}
function exportWorkbook(){const r=Mock.listQuotes({...query(),pageNum:1,pageSize:Math.max(1,total.value)});if(r.code!==200)return ElMessage.error(r.msg);const bytes=serializeQuoteWorkbook(quoteWorkbook(r.rows,enums.value));const url=URL.createObjectURL(new Blob([bytes],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));const a=document.createElement('a');a.href=url;a.download='报价单.xlsx';a.click();URL.revokeObjectURL(url);ElMessage.success(`已导出 ${r.rows.length} 张报价基础信息`)}
function sizeTable(){
 const card=listCard.value?.$el,table=card?.querySelector('.el-table'),content=table?.closest('.content')
 if(!table||!content)return
 const pager=card.querySelector('.pager'),body=card.querySelector('.el-card__body')
 const reserve=(pager?pager.getBoundingClientRect().height+parseFloat(getComputedStyle(pager).marginTop):0)+parseFloat(getComputedStyle(body).paddingBottom)+2
 const bottom=content.getBoundingClientRect().bottom-parseFloat(getComputedStyle(content).paddingBottom)
 tableHeight.value=Math.max(110,Math.floor(bottom-table.getBoundingClientRect().top+content.scrollTop-reserve))
}
watch(()=>[q.quoteNo,q.project,q.salesOwner,q.customer,q.status,q.approvalStatus,q.quoteType,createdRange.value],()=>{q.pageNum=1;load()},{deep:true})
let observer
onMounted(()=>{enums.value=Mock.quoteEnums().data||enums.value;load();observer=new ResizeObserver(sizeTable);if(listCard.value?.$el)observer.observe(listCard.value.$el);window.addEventListener('resize',sizeTable)})
onBeforeUnmount(()=>{observer?.disconnect();window.removeEventListener('resize',sizeTable)})
</script>
<style scoped>
.page-head h2{margin:0;font-size:22px}.page-head p{margin:5px 0 0;color:var(--c-muted);font-size:13px}.list-actions,.row-actions{display:flex;align-items:center;gap:10px}.row-actions :deep(.el-button+.el-button){margin-left:0}.quote-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:20px}.quote-kpi{display:flex;gap:14px;align-items:center;padding:20px;background:var(--c-card);border-radius:var(--c-radius);box-shadow:var(--c-shadow-xs);min-width:0}.quote-kpi b{font-size:25px;display:block;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}.quote-kpi span:not(.kpi-icon){display:block;color:var(--c-muted);font-size:12px;margin-top:5px}.kpi-icon{display:grid;place-items:center;width:42px;height:42px;border-radius:12px;flex:none}.blue{background:#edf4ff}.cyan{background:#e8f9fc}.green{background:#ebf8ee}.purple{background:#f2ecff}.quote-filters{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:18px}.quote-filters>.el-select{width:124px}.quote-filters>.el-input,.quote-filters>.el-autocomplete{width:164px}.quote-filters :deep(.el-date-editor){width:245px;flex-grow:0}.filter-end{display:flex;align-items:center;gap:12px;margin-left:auto}.table-sub{font-size:12px;color:var(--c-muted);margin-top:5px}.pager{margin-top:16px}.danger-text{color:var(--el-color-danger)}
@media(max-width:1000px){.quote-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.quote-kpi{padding:14px}}
@media(max-width:600px){.quote-kpi b{font-size:19px}.quote-kpi{gap:8px}.kpi-icon{display:none}}
</style>
<style scoped>
.quote-searches{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;width:100%}.quote-searches>.el-input,.quote-searches>.el-autocomplete{width:100%}.quote-kpi{padding:16px;gap:10px}.kpi-icon{width:34px;height:34px}.quote-kpi b{font-size:24px}
@media(max-width:640px){.quote-searches{grid-template-columns:repeat(2,minmax(0,1fr))}.quote-filters :deep(.el-date-editor){max-width:100%}}
</style>
<style scoped>
:deep(.quote-action-column .cell){padding-right:28px;overflow:visible;text-overflow:clip}.row-actions{gap:8px;white-space:nowrap;min-width:0}.row-actions>.el-button,.row-actions>.el-dropdown{flex:none}.row-actions :deep(button[aria-label="更多操作"]){width:28px;height:28px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:8px}.row-actions :deep(button[aria-label="更多操作"]:hover){background:var(--el-color-primary-light-9)}
</style>
<style scoped>
</style>
