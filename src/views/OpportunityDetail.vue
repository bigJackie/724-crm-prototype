<template>
 <div v-if="opp" class="op-detail">
  <div class="detail-head"><div><div class="muted mono">{{ opp.opp_no }}</div><h2>{{ opp.opp_name||'未命名草稿' }} <el-tag :type="opp.status==='WIN'?'success':opp.status==='LOSE'||opp.status==='DELIVERY_FAILED'?'danger':'info'">{{ opp.statusName }}</el-tag></h2></div><el-button @click="router.push('/opportunity')">返回</el-button></div>
  <el-alert v-if="opp.status==='WIN'&&opp.projectStage==='ACCEPTED'&&(opp.unreceivedAmount==null||opp.unreceivedAmount>0)" :title="'已验收/出库待回款闭环 · 账龄 '+(opp.agingDays??0)+' 天（商务结清回款后自动进入「回款闭环」）'" type="warning" :closable="false" class="mb12"/>
  <el-card shadow="never" class="mb12" data-guide="oppd-actions"><div class="actions"><el-button v-if="can('opportunity.edit')&&opp.status==='OPEN'" @click="editing=true">编辑商机</el-button><el-button v-if="can('quote.create')&&!opp.isDraft&&opp.status==='OPEN'" type="primary" @click="newQuote">{{ quotes.some(q=>q.isOpportunityMain)?'打开主报价':'发起报价' }}</el-button><el-button v-if="can('opportunity.edit')&&!opp.isDraft&&opp.status==='OPEN'&&opp.project_type==='维修'" @click="notifyPmc">{{ opp.pmc_notified_at?'重新通知 PMC':'通知 PMC' }}</el-button><el-button v-if="opp.status==='WIN'&&opp.projectStage==='DELIVERY'&&opp.project_type==='维修'" @click="simulateMesComplete">模拟 MES 维修完成回传</el-button><el-button v-if="nextStages.length" type="primary" @click="openStage">推进阶段</el-button><el-button v-if="can('opportunity.win')&&!opp.isDraft&&opp.status==='OPEN'" type="success" @click="openSign()">登记签约</el-button><el-button v-if="can('opportunity.finance')&&opp.status==='WIN'" @click="openFinance">更新款票</el-button><el-button v-if="can('opportunity.lose')&&!opp.isDraft&&opp.status==='OPEN'" type="danger" plain @click="loss.visible=true">丢单</el-button></div><el-steps :active="stageIndex" finish-status="success" align-center class="stages"><el-step v-for="stage in enums.stages" :key="stage.value" :title="stage.label" :description="stage.probability+'%'"/></el-steps></el-card>
  <div class="money-cards"><el-card v-for="item in moneyCards" :key="item.label" shadow="never"><div class="muted">{{ item.label }}</div><OpportunityMoney :amount="item.value"/></el-card></div>
  <el-row :gutter="12"><el-col :xs="24" :lg="15">
   <el-card shadow="never" class="mb12" data-guide="oppd-info"><template #header>商机信息</template><el-descriptions :column="2" border>
    <el-descriptions-item label="客户">{{ opp.customerName||'—' }}</el-descriptions-item><el-descriptions-item label="销售">{{ opp.ownerName }}</el-descriptions-item><el-descriptions-item label="服务主体">{{ opp.service_company_name||'—' }}</el-descriptions-item><el-descriptions-item label="项目类别">{{ opp.project_type||'—' }}</el-descriptions-item><el-descriptions-item label="客户类别" :span="2">{{ category }}</el-descriptions-item><el-descriptions-item label="项目来源">{{ opp.project_source||'—' }}</el-descriptions-item><el-descriptions-item label="合伙人">{{ opp.partner_name||'—' }}</el-descriptions-item><el-descriptions-item label="预计签约">{{ opp.expected_month||'—' }} {{ opp.expected_week }}</el-descriptions-item><el-descriptions-item label="税率">{{ opp.tax_rate_bp==null?'—':opp.tax_rate_bp/100+'%' }}</el-descriptions-item><el-descriptions-item label="交付负责人">{{ staffName(opp.delivery_owner_id) }}</el-descriptions-item><el-descriptions-item label="商务接口人">{{ staffName(opp.business_owner_id) }}</el-descriptions-item><el-descriptions-item label="签约日期">{{ opp.sign_date||'—' }}</el-descriptions-item><el-descriptions-item label="合同／订单号">{{ opp.order_no||'—' }}</el-descriptions-item><el-descriptions-item label="预计回款日期">{{ opp.expected_payment_date||'—' }}</el-descriptions-item><el-descriptions-item label="签约报价">{{ opp.signed_quote_ref||'—' }}</el-descriptions-item><el-descriptions-item label="创建人">{{ staffName(opp.create_by) }}</el-descriptions-item><el-descriptions-item label="创建时间">{{ opp.createTime }}</el-descriptions-item><el-descriptions-item v-if="lead" label="来源线索" :span="2"><el-link type="primary" @click="router.push('/lead/'+lead.leadId)">{{ lead.leadCode }} · {{ lead.customerName }}</el-link></el-descriptions-item><el-descriptions-item v-if="opp.remark" label="备注" :span="2">{{ opp.remark }}</el-descriptions-item><el-descriptions-item v-if="opp.lose_reason" label="丢单原因" :span="2">{{ opp.lose_reason }} {{ opp.close_remark }}</el-descriptions-item>
   <el-descriptions-item label="需求型号与数量" :span="2"><div v-for="(item,index) in opp.products" :key="index">{{ item.model }} × {{ item.quantity??'—' }}</div><span v-if="!opp.products.length">—</span></el-descriptions-item>
   <el-descriptions-item v-if="opp.signed_products?.length" label="签约型号与数量" :span="2"><div v-for="(item,index) in opp.signed_products" :key="index">{{ item.model }} × {{ item.quantity }}</div></el-descriptions-item>
   <el-descriptions-item v-if="opp.pmc_notified_at" label="通知PMC时间" :span="2">{{ opp.pmc_notified_at }}</el-descriptions-item>
   <el-descriptions-item v-if="opp.completed_date" label="项目结束" :span="2">{{ opp.completed_date }}<template v-if="opp.completion_evidence"> · {{ opp.completion_evidence }}</template></el-descriptions-item>
   <el-descriptions-item v-if="opp.delivery_failure_reason" label="交付失败原因" :span="2">{{ opp.delivery_failure_reason }}</el-descriptions-item>
   <el-descriptions-item v-if="opp.payment_closed_at" label="回款闭环时间" :span="2">{{ opp.payment_closed_at }}</el-descriptions-item></el-descriptions></el-card>
   <el-card v-if="can('quote.view')" shadow="never" class="mb12" data-guide="oppd-quotes"><template #header>报价记录</template>
    <el-alert v-if="opp.projectStage==='QUOTE'&&quoteEmpty==='NO_DATA'" title="商机已进入报价阶段，但还没有报价单。" type="warning" :closable="false" class="mb12"/>
    <el-table highlight-current-row row-key="revisionRef" :data="quotes" max-height="320" :empty-text="quoteError||'暂无报价' "><el-table-column prop="quoteNo" label="报价单号" min-width="150" show-overflow-tooltip/><el-table-column label="含税金额（元）" min-width="125"><template #default="{row}">{{ fenToYuanText(row.amountInclTaxFen) }}</template></el-table-column><el-table-column label="状态" width="100"><template #default="{row}"><QuoteStatusTag :status="row.status" :label="enumLabel(quoteEnums.statuses,row.status)"/></template></el-table-column><el-table-column label="操作" width="60"><template #default="{row}"><el-button type="primary" link @click="router.push('/quote/'+(row.revisionRef||row.quoteNo))">查看</el-button></template></el-table-column></el-table>
   </el-card>
   <OpportunityRepairOrders v-if="opp.project_type==='维修' && !['OPEN','LOSE'].includes(opp.status) && repairFulfillment" :key="opp.oppId"
     :opportunity="opp" :fulfillment="repairFulfillment" @saved="load"/>
  </el-col><el-col :xs="24" :lg="9">
   <el-card shadow="never" class="mb12"><template #header>变更记录</template><el-empty v-if="!logs.length" description="暂无记录" :image-size="50"/><div class="history"><el-timeline><el-timeline-item v-for="log in logs" :key="log.id" :timestamp="log.at" placement="top"><b>{{ log.actorName }} · {{ actionName(log.action) }}</b><div v-for="change in changes(log)" :key="change" class="change-line">{{ change }}</div></el-timeline-item></el-timeline></div></el-card>
   <el-card v-if="follows.length" shadow="never"><template #header>线索跟进</template><div class="history"><el-timeline><el-timeline-item v-for="f in follows" :key="f.log_id" :timestamp="f.followTime"><b>{{ f.operatorName }}</b><p>{{ f.content }}</p></el-timeline-item></el-timeline></div></el-card>
  </el-col></el-row>
  <OpportunityForm v-model="editing" :record="opp" @saved="load"/>
  <el-dialog append-to-body v-model="assignQuote.visible" title="发起报价" width="440px">
    <el-form label-position="top"><el-form-item label="报价负责人" required><el-select v-model="assignQuote.ownerId" filterable><el-option v-for="person in assignQuote.people" :key="person.userId" :value="person.userId" :label="person.name"/></el-select></el-form-item></el-form>
    <template #footer><el-button @click="assignQuote.visible=false">取消</el-button><el-button type="primary" :disabled="!assignQuote.ownerId" @click="confirmQuote">确认</el-button></template>
  </el-dialog>
  <el-dialog append-to-body v-model="stage.visible" title="推进阶段" width="440px">
    <el-form label-position="top">
      <el-form-item label="项目阶段" :error="error"><el-select v-model="stage.value"><el-option v-for="s in nextStages" :key="s.value" :value="s.value" :label="s.label"/></el-select></el-form-item>
      <template v-if="stage.value==='ACCEPTED'">
        <el-form-item v-if="opp.project_type==='维修'" label="维修结果" required>
          <el-radio-group v-model="stage.repair_succeeded"><el-radio value="YES">维修成功（验收/出库）</el-radio><el-radio value="NO">维修失败（标记交付失败）</el-radio></el-radio-group>
        </el-form-item>
        <el-form-item label="实际结束日期" required :error="fieldError.completed_date"><el-date-picker v-model="stage.completed_date" value-format="YYYY-MM-DD"/></el-form-item>
        <el-form-item v-if="stage.repair_succeeded==='NO'" label="交付失败原因" required :error="fieldError.delivery_failure_reason"><el-input v-model="stage.delivery_failure_reason" type="textarea" maxlength="500" placeholder="请填写无法修复或交付失败原因"/></el-form-item>
        <template v-else>
          <el-form-item label="项目结束依据" required :error="fieldError.completion_evidence"><el-input v-model="stage.completion_evidence" type="textarea" maxlength="500"/></el-form-item>
          <template v-if="uncoveredRepairs">
            <el-alert class="mb12" :title="'未关联工单 · '+uncoveredRepairs" type="warning" :closable="false"/>
            <el-form-item label="未关联原因" required :error="fieldError.repair_exception_reason"><el-input v-model="stage.repair_exception_reason" type="textarea" maxlength="500"/></el-form-item>
            <el-form-item label="验收凭据" required :error="fieldError.repair_exception_evidence"><el-input v-model="stage.repair_exception_evidence" type="textarea" maxlength="500" placeholder="凭据编号或链接"/></el-form-item>
          </template>
        </template>
      </template>
    </el-form>
    <template #footer><el-button @click="stage.visible=false">取消</el-button><el-button type="primary" @click="submitStage">确定</el-button></template>
  </el-dialog>
  <el-dialog append-to-body v-model="sign.visible" title="登记签约" width="560px" :close-on-click-modal="false"><el-form label-position="top"><el-form-item label="报价单" required :error="fieldError.quote_ref"><el-select v-model="sign.quote_ref" filterable clearable :no-data-text="quoteError||'该商机暂无报价单'" @change="selectQuote"><el-option v-for="q in quotes" :key="q.revisionRef" :value="q.revisionRef" :disabled="q.status!=='ACCEPTED'||!q.isOpportunityMain" :label="q.quoteNo+' · v'+q.revisionNo+' · '+enumLabel(quoteEnums.statuses,q.status)+' · '+fenToYuanText(q.amountInclTaxFen)"/></el-select><el-alert v-if="!acceptedQuotes.length" :title="quoteError||(!quotes.length?'该商机暂无关联报价单':'需先发出报价并登记客户接受，才能用于签约')" type="info" :closable="false" class="mt12"/></el-form-item><el-form-item v-if="!quotes.length&&can('quote.create')"><el-button @click="newQuote">新建报价单</el-button></el-form-item><el-form-item label="实际签约金额（含税）" required :error="fieldError.contract_amount"><OpportunityMoneyInput v-model="sign.contract_amount" disabled/></el-form-item><el-form-item label="签约日期" required :error="fieldError.sign_date"><el-date-picker v-model="sign.sign_date" value-format="YYYY-MM-DD"/></el-form-item><el-form-item label="合同／订单号"><el-input v-model="sign.order_no"/></el-form-item></el-form><template #footer><el-button @click="sign.visible=false">取消</el-button><el-button type="success" @click="submitSign" :disabled="!sign.quote_ref">确认签约</el-button></template></el-dialog>
  <el-dialog append-to-body v-model="finance.visible" title="更新款票" width="560px"><el-form label-position="top"><el-form-item label="累计已回款金额（元）" :error="fieldError.received_amount"><OpportunityMoneyInput v-model="finance.received_amount"/></el-form-item><el-form-item label="累计已开票金额（元）" :error="fieldError.invoiced_amount"><OpportunityMoneyInput v-model="finance.invoiced_amount"/></el-form-item><el-form-item label="预计回款日期" :error="fieldError.expected_payment_date"><el-date-picker v-model="finance.expected_payment_date" value-format="YYYY-MM-DD"/></el-form-item></el-form><template #footer><el-button @click="finance.visible=false">取消</el-button><el-button type="primary" @click="submitFinance">保存</el-button></template></el-dialog>
  <el-dialog append-to-body v-model="loss.visible" title="登记丢单" width="440px"><el-form label-position="top"><el-form-item label="丢单原因" required><el-select v-model="loss.lose_reason"><el-option v-for="r in closeReasons" :key="r.value" :value="r.value" :label="r.label"/></el-select></el-form-item><el-form-item label="说明"><el-input v-model="loss.close_remark" type="textarea"/></el-form-item></el-form><template #footer><el-button @click="loss.visible=false">取消</el-button><el-button type="danger" @click="submitLoss">确认丢单</el-button></template></el-dialog>
 </div>
 <el-result v-else :icon="loadError?.code===403?'info':'warning'" :title="loadError?.code===403?'无权查看该商机':'商机不存在'" :sub-title="loadError?.msg"><template #extra><el-button @click="router.push('/opportunity')">返回商机列表</el-button></template></el-result>
</template>
<script setup>
import {computed,onMounted,reactive,ref,watch} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ElMessage,ElMessageBox} from 'element-plus'
import Mock from '@/mock'
import {canCap} from '@/permissions'
import {enumLabel,fenToYuanText} from '@/quote-display'
import OpportunityMoney from './components/OpportunityMoney.vue'
import OpportunityMoneyInput from './components/OpportunityMoneyInput.vue'
import OpportunityForm from './components/OpportunityForm.vue'
import OpportunityRepairOrders from './components/OpportunityRepairOrders.vue'
import QuoteStatusTag from './components/QuoteStatusTag.vue'
import {todayStr} from '@/date'
import {pipelineChanges} from '@/lib/opportunity/changes'
const route=useRoute(),router=useRouter(),can=cap=>canCap(Mock.crmMe().data.role,cap),opp=ref(null),lead=ref(null),follows=ref([]),loadError=ref(null),enums=ref({stages:[],staff:[]}),quoteEnums=ref({}),quotes=ref([]),quoteEmpty=ref(''),quoteError=ref(''),editing=ref(false),error=ref(''),fieldError=ref({}),closeReasons=ref([])
const stage=reactive({visible:false,value:'',repair_succeeded:'YES',completed_date:'',completion_evidence:'',delivery_failure_reason:'',repair_exception_reason:'',repair_exception_evidence:''}),sign=reactive({visible:false,quote_ref:'',contract_amount:null,sign_date:'',order_no:''}),finance=reactive({visible:false,received_amount:null,invoiced_amount:null,expected_payment_date:''}),loss=reactive({visible:false,lose_reason:'',close_remark:''})
const assignQuote=reactive({visible:false,ownerId:null,people:[]})
const repairFulfillment=ref(null)
const uncoveredRepairs=computed(()=>repairFulfillment.value?.coverage.filter(item=>item.missing>0).map(item=>`${item.model} × ${item.missing}`).join('、') || '')
const stageIndex=computed(()=>enums.value.stages.findIndex(s=>s.value===opp.value?.projectStage)),nextStages=computed(()=>enums.value.stages.filter(s=>opp.value?.status==='WIN'&&(opp.value.projectStage==='NEGOTIATION'&&s.value==='DELIVERY'&&can('opportunity.stage')||opp.value.projectStage==='DELIVERY'&&s.value==='ACCEPTED'&&can('opportunity.complete')))),acceptedQuotes=computed(()=>quotes.value.filter(q=>q.status==='ACCEPTED'&&q.isOpportunityMain)),category=computed(()=>enums.value.customerCategories?.find(c=>c.value===opp.value?.customer_category)?.label||'—'),logs=computed(()=>[...(opp.value?.pipeline_logs||[])].reverse())
const moneyCards=computed(()=>[{label:'预计签约金额（含税）',value:opp.value.expectedAmount},{label:'实际签约金额（含税）',value:opp.value.actualAmount},{label:'累计已回款',value:opp.value.receivedAmount},{label:'未回款',value:opp.value.unreceivedAmount},{label:'累计已开票',value:opp.value.invoicedAmount},{label:'未开票',value:opp.value.uninvoicedAmount}])
const staffName=id=>enums.value.staff.find(s=>String(s.userId)===String(id))?.name||'—',actionName=a=>({QUOTE:'创建关联报价',QUOTE_INIT:'发起报价',NOTIFY_PMC:'通知 PMC',CREATE:'创建',EDIT:'修改',STAGE:'阶段推进',DELIVERY_FAIL:'标记交付失败',SIGN:'登记签约',FINANCE:'更新款票',LOSE:'丢单',REPAIR_ORDERS:'更新维修工单'}[a]||a),changes=log=>pipelineChanges(log,enums.value)
function load(){const r=Mock.getOpportunity(Number(route.params.id));if(r.code!==200){loadError.value=r;opp.value=null;return}opp.value=r.data.opp;lead.value=r.data.lead;follows.value=r.data.follows||[];repairFulfillment.value=opp.value.project_type==='维修'?Mock.getOpportunityRepairFulfillment(opp.value.oppId).data||null:null;if(can('quote.view')){const q=Mock.listQuotesByOpportunity(opp.value.oppId);quotes.value=q.rows||[];quoteEmpty.value=q.emptyReason;quoteError.value=q.code!==200?q.msg:q.emptyReason==='OUT_OF_SCOPE'?'关联报价不在当前账号数据范围内':''}}
function newQuote(){
 const main=quotes.value.find(q=>q.isOpportunityMain)
 if(main)return router.push('/quote/'+main.revisionRef+(main.status==='DRAFT'&&!main.restoredFromRevision?'':'/preview'))
 const result=Mock.getOpportunityQuotePrefill(opp.value.oppId)
 if(result.code!==200)return ElMessage.error(result.msg)
 const data=result.data
 if(!data.managed || ![600,1300].includes(Number(data.taxRateBp))) return ElMessage.warning('请先补齐商机服务主体和 6% 或 13% 税率')
 Object.assign(assignQuote,{visible:true,people:data.quoteOwners,ownerId:[data.businessOwnerId,data.salesOwnerId].find(id=>data.quoteOwners.some(person=>person.userId===Number(id)))||null})
}
function confirmQuote(){
 if(!assignQuote.people.some(person=>person.userId===assignQuote.ownerId))return
 const initRes=Mock.saveOpportunityQuoteInitiation(opp.value.oppId,{rowVersion:opp.value.rowVersion})
 if(initRes.code!==200)return ElMessage.error(initRes.msg)
 assignQuote.visible=false
 router.push({path:'/quote/new',query:{opportunityId:opp.value.oppId,quoteOwnerId:assignQuote.ownerId,origin:'opportunity'}})
}
function notifyPmc(){
 const r=Mock.saveOpportunityPmcNotice(opp.value.oppId,{rowVersion:opp.value.rowVersion})
 if(r.code!==200)return ElMessage.error(r.msg)
 load()
 ElMessage.success('已通知 PMC 在 MES 创建工单（原型演示提示）')
}
function simulateMesComplete(){
 ElMessage.success('已模拟接收 MES 维修完成回传，可点击「推进阶段」确认验收/出库')
}
function handle(r,dialog){if(r.code!==200){fieldError.value={[r.field]:r.msg};error.value=r.msg;ElMessage.error(r.msg);return false}dialog.visible=false;load();ElMessage.success('已保存');return true}
function openStage(){error.value='';fieldError.value={};Object.assign(stage,{visible:true,value:nextStages.value[0]?.value||'',repair_succeeded:'YES',completed_date:todayStr(),completion_evidence:'',delivery_failure_reason:'',repair_exception_reason:'',repair_exception_evidence:''})}
function submitStage(){handle(Mock.saveOpportunityProjectStage(opp.value.oppId,{...stage,rowVersion:opp.value.rowVersion,project_stage:stage.value}),stage)}
function openSign(ref=''){load();fieldError.value={};Object.assign(sign,{visible:true,quote_ref:'',contract_amount:null,sign_date:todayStr(),order_no:''});const selected=acceptedQuotes.value.find(q=>!ref||q.revisionRef===ref);if(selected){sign.quote_ref=selected.revisionRef;selectQuote(sign.quote_ref)}}
function selectQuote(ref){const q=acceptedQuotes.value.find(q=>(q.revisionRef||q.quoteNo)===ref);sign.contract_amount=q?q.amountInclTaxFen/100:null}
function submitSign(){handle(Mock.saveOpportunitySigning(opp.value.oppId,{...sign,rowVersion:opp.value.rowVersion}),sign)}
function openFinance(){fieldError.value={};Object.assign(finance,{visible:true,received_amount:opp.value.receivedAmount,invoiced_amount:opp.value.invoicedAmount,expected_payment_date:opp.value.expected_payment_date||''})}
function submitFinance(){handle(Mock.saveOpportunityFinance(opp.value.oppId,{...finance,rowVersion:opp.value.rowVersion}),finance)}
async function submitLoss(){if(!loss.lose_reason)return ElMessage.error('请选择丢单原因');try{await ElMessageBox.confirm('确认将该商机登记为丢单？','确认丢单',{type:'warning',confirmButtonText:'确认丢单',confirmButtonClass:'el-button--danger',cancelButtonText:'取消'});handle(Mock.saveOpportunityLoss(opp.value.oppId,{...loss,rowVersion:opp.value.rowVersion}),loss)}catch{}}
function init(){enums.value=Mock.opportunityPipelineEnums().data;closeReasons.value=Mock.enums().data.closeReason||[];if(can('quote.view'))quoteEnums.value=Mock.quoteEnums().data||{};load();if(route.query.edit==='1'&&opp.value?.status==='OPEN'&&can('opportunity.edit'))editing.value=true;if(route.query.signQuote&&opp.value&&opp.value.status==='OPEN'&&can('opportunity.win'))openSign(String(route.query.signQuote))}
onMounted(init);watch(()=>route.params.id,init)
</script>
<style scoped>
.detail-head{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}.detail-head h2{font-size:22px;margin:5px 0;display:flex;align-items:center;gap:12px}.actions{display:flex;flex-wrap:wrap;gap:8px}.actions .el-button+.el-button{margin-left:0}.stages{margin-top:25px}.money-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:12px}.money-cards .muted{font-size:12px;margin-bottom:10px}.history{max-height:480px;overflow:auto;padding-top:4px}.change-line{font-size:12px;color:var(--c-muted);margin-top:8px;overflow-wrap:anywhere}.op-detail :deep(.el-select),.op-detail :deep(.el-date-editor){width:100%}@media(max-width:650px){.money-cards{grid-template-columns:1fr 1fr}.stages :deep(.el-step__title){font-size:11px}}
</style>
