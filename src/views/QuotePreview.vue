<template>
  <div class="quote-preview">
    <el-card v-if="loadError"><el-empty :description="loadError.msg"><el-button @click="goList">返回报价单列表</el-button></el-empty></el-card>
    <template v-else-if="q">
      <div class="page-head no-print">
        <h2>报价单预览<template v-if="q.quoteNo"> · {{ q.quoteNo }} · v{{ q.revisionNo }}</template></h2>
        <div class="preview-actions">
          <el-button v-if="draft" @click="emit('back')">返回编辑</el-button>
          <template v-else>
            <el-button @click="goList">返回列表</el-button><el-button v-if="editable" @click="goDoc">编辑</el-button>
            <el-button v-if="q.status==='DRAFT' && !q.commercialLocked && !q.requiresOpportunitySetup && !q.isHistorical && (!q.approval || q.approval.canIssue) && can('quote.issue')" type="primary" @click="issue">发出报价</el-button>
            <el-button v-if="canRestore" @click="reviseFromHistory">从历史版创建新修订</el-button><el-button v-if="canReprice" @click="reviseFromHistory">按最新配置生成修订</el-button>
            <el-button type="primary" :icon="Printer" @click="doPrint">打印 / 导出 PDF</el-button><el-button v-if="versions.length>1" @click="openCompare">版本对比</el-button>
            <div class="version-picker"><span>版本</span><el-select :model-value="q.revisionRef" aria-label="选择报价版本" popper-class="quote-version-dropdown" @change="openVersion"><el-option v-for="version in versions" :key="version.revisionId" :value="version.revisionRef" :label="`v${version.revisionNo} · ${enums.statuses?.find(s=>s.value===version.status)?.label || version.status}`"/></el-select></div>
          </template>
        </div>
      </div>
      <el-alert v-if="q.opportunityChanges" :title="opportunityChangesText" type="warning" :closable="false" class="no-print mb12"/>
      <el-alert v-if="q.isHistorical" type="warning" :closable="false" class="no-print mb12" :title="`v${q.revisionNo} 历史版本，只读；内容与金额已定格。`"/>
      <QuoteApproval :quote="draft ? null : q" show-submit @changed="afterApprovalChange">
        <template #status>
          <el-tag v-if="draft" size="small" type="info">未保存预览</el-tag>
          <QuoteStatusTag v-else :status="q.status" :label="statusLabel" title="单据状态"/>
        </template>
        <template #default="{ margin, costsByLine }">
          <section class="pricing-basis" data-guide="preview-bar">
            <header class="pricing-basis__header">
              <h3>价格依据</h3>
              <span class="pricing-basis__meta">整单最小折扣 <b>{{ q.minCoefficientBp == null ? '—' : `${q.minCoefficientBp / 100}% · 第 ${q.minCoefficientLineNo || '—'} 行` }}</b></span>
            </header>
            <QuoteMargin :margin="margin" class="pricing-basis__margin" />
            <el-table highlight-current-row row-key="lineNo" :data="lines" :max-height="260" size="small">
              <el-table-column prop="lineNo" label="行" width="40"/>
              <el-table-column prop="modelCode" label="型号" min-width="62"/>
              <el-table-column prop="quantity" label="数量" width="52" align="right"/>
              <el-table-column v-if="!isMaint" label="服务工单 / SN" min-width="92" show-overflow-tooltip>
                <template #default="{row}">{{ row.workOrderNo || '—' }}<div v-if="row.serialNo" class="muted">{{ row.serialNo }}</div></template>
              </el-table-column>
              <el-table-column label="标准价 / 折扣" min-width="94" align="right">
                <template #default="{row}"><div>{{ fenToYuanText(row.unitPriceStdFen) }}</div><div class="muted">{{ row.coefficient }}%</div></template>
              </el-table-column>
              <el-table-column label="行金额（含税）" min-width="123" align="right">
                <template #default="{row}"><b>{{ fenToYuanText(row.lineAmountFen) }}</b><div class="muted">未税 {{ fenToYuanText(row.amountExclTaxFen) }}</div><div class="muted">税 {{ fenToYuanText(row.taxFen) }}</div></template>
              </el-table-column>
              <el-table-column v-if="costsByLine.size" label="未税成本" min-width="98" align="right">
                <template #default="{row, $index}">
                  <span :title="`单位成本 ${fenToYuanText(costsByLine.get(row.lineNo || $index + 1)?.unitCostFen)}`">{{ fenToYuanText(costsByLine.get(row.lineNo || $index + 1)?.totalCostFen) }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="isMaint ? '适用费率' : '报价代码'" min-width="144">
                <template #default="{row}">
                  <span v-if="isMaint">{{ row.rateText || row.priceSourceType || '—' }}</span>
                  <span v-else class="pricing-basis__code">{{ row.repairCode || '—' }}</span>
                </template>
              </el-table-column>
              <el-table-column label="价格来源" min-width="218">
                <template #default="{row}">
                  <span v-if="row.priceSourceRefId != null || row.priceAsOfAt" class="pricing-basis__source">
                    <span v-if="row.priceSourceRefId != null">来源 #{{ row.priceSourceRefId }}</span><span v-if="row.priceSourceRefId != null && row.priceAsOfAt"> · </span><time v-if="row.priceAsOfAt">{{ row.priceAsOfAt }}</time>
                  </span>
                  <span v-else class="muted">—</span>
                </template>
              </el-table-column>
              <el-table-column v-if="hasDiscountReason" prop="discountReason" label="议价理由" min-width="95" show-overflow-tooltip/>
            </el-table>
          </section>
        </template>
      </QuoteApproval>
      <div class="attachment-toolbar no-print"><el-checkbox v-model="withAttach">打印含附页（{{ isMaint?'SLA + ':'' }}验机标准）</el-checkbox></div>
      <div class="paper-label no-print">客户页</div>
      <div class="sheet-scroll"><div class="sh-root sh-print-area">
        <div class="sh-paper" data-guide="preview-paper">
          <div class="sh-brand-row"><img class="quote-logo" src="/images/quote-logo.png" alt="安芯724"/><span v-if="q.quoteNo" class="sh-quote-no">报价单号 {{ q.quoteNo }} · v{{ q.revisionNo }}</span></div>
          <h1 class="sh-doc-title">{{ docTitle }}</h1><hr class="sh-doc-rule"/>
          <dl class="sh-kv"><div class="sh-kv-item"><dt>客户名称</dt><dd>{{ q.customerName || '〔待填〕' }}</dd></div><div class="sh-kv-item"><dt>联系人</dt><dd>{{ q.contactName || '—' }}</dd></div><div class="sh-kv-item"><dt>项目名称</dt><dd>{{ q.projectName || '—' }}</dd></div><div class="sh-kv-item"><dt>电话</dt><dd>{{ q.contactPhone || '—' }}</dd></div></dl>
          <table class="sh-t sh-t-flush" :class="{'sh-t-compact':!isMaint}"><caption class="sh-sr-only">{{ isMaint?'维保服务明细':'维修服务明细' }}</caption><colgroup><col v-for="c in columns" :key="c.key" :style="{width:columnWidth(c,columns)}"/></colgroup><thead><tr><th v-for="c in columns" :key="c.key">{{ c.label }}</th></tr></thead><tbody><tr v-for="line in customerLines" :key="line.lineNo"><td v-for="c in columns" :key="c.key" :class="c.cls">{{ cell(line,c.key) }}</td></tr></tbody></table>
          <div class="sh-sum-row"><span class="sh-sum-amount">合计金额（含税）：<b>{{ fenToYuanText(q.amountInclTaxFen) }}</b></span><span>税率：{{ rateText }}</span></div>
          <p class="sh-legend">有效期：{{ q.validFrom }} 至 {{ q.validTo }}</p>
          <p v-if="q.remark" class="sh-legend">备注：{{ q.remark }}</p>
          <footer class="sh-doc-foot"><div class="sh-foot-cn">{{ supplier.name_cn }}</div><div class="sh-foot-en">{{ supplier.name_en }}</div><div>{{ supplier.address }}　客服电话 {{ supplier.phone }}</div></footer>
        </div>
        <div v-if="withAttach && (appendixServices.length || inspectionStandard.length)" class="sh-paper appendix-paper">
          <div class="sh-brand-row"><img class="quote-logo" src="/images/quote-logo.png" alt="安芯724"/></div><h1 class="sh-doc-title">{{ isMaint?'整机维保服务内容（SLA）及':'' }}验机标准</h1><hr class="sh-doc-rule"/>
          <div v-if="legacyAppendix" class="appendix-notice">旧报价没有附页快照，以下仅为当前配置参考。</div>
          <section v-for="(group,index) in appendixServices" :key="group.levelCode" class="appendix-section"><h2 class="sh-sec-title">{{ sectionTitle(group.title,index) }}</h2><p v-if="group.positioning" class="sh-sec-hint">{{ group.positioning }}</p><table class="sh-t"><colgroup><col v-for="(column,i) in group.columns" :key="column.key" :style="{width:columnPercent(group.columns)[i]}"/></colgroup><thead><tr><th v-for="column in group.columns" :key="column.key">{{ column.label }}</th></tr></thead><tbody><tr v-for="(item,i) in group.items" :key="i"><td v-for="column in group.columns" :key="column.key">{{ item[column.key] }}</td></tr></tbody></table></section>
          <section v-if="inspectionStandard.length" class="appendix-section"><h2 class="sh-sec-title">{{ sectionTitle(inspectionSchema.title,appendixServices.length) }}</h2><table class="sh-t"><colgroup><col v-for="(column,i) in inspectionSchema.columns" :key="column.key" :style="{width:columnPercent(inspectionSchema.columns)[i]}"/></colgroup><thead><tr><th v-for="column in inspectionSchema.columns" :key="column.key">{{ column.label }}</th></tr></thead><tbody><tr v-for="(item,i) in inspectionStandard" :key="i"><td v-for="column in inspectionSchema.columns" :key="column.key">{{ item[column.key] }}</td></tr></tbody></table></section>

        </div>
      </div></div>
      <el-dialog append-to-body v-model="comparison.visible" title="修订版本对比" width="min(1040px,94vw)" class="no-print">
        <div class="compare-selectors" title="按已保存明细的行号对比；草稿附页使用当前配置"><el-select v-model="comparison.fromRef" aria-label="对比原版本" @change="loadComparison"><el-option v-for="version in versions" :key="version.revisionRef" :label="`v${version.revisionNo}`" :value="version.revisionRef" :disabled="version.revisionRef===comparison.toRef"/></el-select><span>对比</span><el-select v-model="comparison.toRef" aria-label="对比目标版本" @change="loadComparison"><el-option v-for="version in versions" :key="version.revisionRef" :label="`v${version.revisionNo}`" :value="version.revisionRef" :disabled="version.revisionRef===comparison.fromRef"/></el-select><span class="muted">{{ comparison.rows.length }} 处变化</span></div>
        <el-alert v-if="comparison.error" :title="comparison.error" type="error" :closable="false"/>
        <el-table v-else highlight-current-row row-key="id" :data="comparison.rows.slice((comparison.page-1)*10,comparison.page*10)" :max-height="440" empty-text="两个版本的报价内容一致" class="grouped-comparison">
          <el-table-column label="变更对象" min-width="180"><template #default="{row}"><b>{{ row.label }}</b><div class="muted compare-context">{{ row.context }}</div></template></el-table-column>
          <el-table-column label="具体变化" min-width="500"><template #default="{row}">
            <template v-if="!row.appendix"><div v-for="change in visibleChanges(row)" :key="change.id" class="change-line"><span class="change-label">{{ change.item }}</span><span class="old-value">{{ change.before }}</span><span class="change-arrow">→</span><strong class="new-value">{{ change.after }}</strong></div></template>
            <div v-else class="appendix-change-summary">{{ row.changes.some(change=>change.kind==='无法对比')?'缺少历史快照，无法准确对比':'附页内容已调整' }}</div>
            <el-button v-if="row.appendix || secondaryChanges(row).length" link type="primary" @click="row.expanded=!row.expanded">{{ row.expanded?'收起详细变化':row.appendix?'查看具体变化':`其他 ${secondaryChanges(row).length} 项变化` }}</el-button>
            <div v-if="row.expanded" class="expanded-changes"><div v-for="change in row.appendix?row.changes:secondaryChanges(row)" :key="change.id" class="expanded-change"><b>{{ change.item }}</b><div class="compare-pair"><div><small>{{ compareVersionLabel(comparison.fromRef) }}</small><div class="compare-value compare-before">{{ change.before }}</div></div><div><small>{{ compareVersionLabel(comparison.toRef) }}</small><div class="compare-value compare-after">{{ change.after }}</div></div></div></div></div>
          </template></el-table-column>
        </el-table>
        <el-pagination v-if="comparison.rows.length" v-model:current-page="comparison.page" :page-size="10" :total="comparison.rows.length" layout="total, prev, pager, next" class="mt12"/>

        <template #footer><el-button @click="comparison.visible=false">关闭</el-button></template>
      </el-dialog>

    </template>
  </div>
</template>
<script setup>
import '@/styles/quote-sheet.css'
import {computed,nextTick,reactive,onMounted,onBeforeUnmount,ref} from 'vue'
import {useRoute,useRouter} from 'vue-router'
import {ElMessage,ElMessageBox} from 'element-plus'
import {Printer} from '@element-plus/icons-vue'
import Mock from '@/mock'
import QuoteApproval from './components/QuoteApproval.vue'
import QuoteMargin from './components/QuoteMargin.vue'
import {canCap} from '@/permissions'
import {fenToYuanText} from '@/quote-display'
import {inspectionTemplate} from '@/lib/quote/templates'
import {groupRepairQuoteLines} from '@/lib/quote/repair-lines'
import {showQuoteIssueProblems} from '@/lib/quote/issue-feedback'
import QuoteStatusTag from './components/QuoteStatusTag.vue'
import { QUOTE_REVIEWER_ROLE } from '@/mock/constants.js'
const props = defineProps({draft:Object})
const emit = defineEmits(['back'])
const versions=ref([])
const comparison=reactive({visible:false,fromRef:'',toRef:'',rows:[],error:'',page:1})
const primaryChangeNames=new Set(['含税合计','型号','服务档位','维修代码','数量','服务年限','含税单价','税率','含税金额'])
function visibleChanges(row){const primary=row.changes.filter(change=>primaryChangeNames.has(change.item));return primary.length?primary:row.changes}
function secondaryChanges(row){const visible=new Set(visibleChanges(row).map(change=>change.id));return row.changes.filter(change=>!visible.has(change.id))}
function compareVersionLabel(ref){return '版本 '+(ref.split('~')[1]||'-')}
function loadComparison(){const result=Mock.compareQuoteVersions({fromRef:comparison.fromRef,toRef:comparison.toRef});comparison.rows=(result.data?.groups||[]).map(row=>({...row,expanded:false}));comparison.error=result.code===200?'':result.msg;comparison.page=1}
function openCompare(){comparison.toRef=q.value.revisionRef;comparison.fromRef=(versions.value.find(version=>version.revisionNo<q.value.revisionNo)||versions.value.find(version=>version.revisionRef!==q.value.revisionRef))?.revisionRef||'';comparison.visible=true;loadComparison()}
const route=useRoute(),router=useRouter(),savedQuote=ref(null),loadError=ref(null),enums=ref({}),withAttach=ref(true)
const q=computed(()=>props.draft || savedQuote.value)
const role=Mock.crmMe().data?.role,can=cap=>canCap(role,cap)
const isApprovalReviewer=role===QUOTE_REVIEWER_ROLE
const editable=computed(()=>!q.value?.commercialLocked && !q.value?.isHistorical && q.value?.status==='DRAFT' && !['REVIEW','ESCALATED'].includes(q.value?.approval?.status) && !q.value?.restoredFromRevision && can('quote.edit'))
const lines=computed(()=>q.value?.lines||[]),isMaint=computed(()=>q.value?.quoteType==='MAINT')
const hasDiscountReason=computed(()=>lines.value.some(line=>line.discountReason))
const customerLines = computed(() => isMaint.value ? lines.value : groupRepairQuoteLines(lines.value, q.value?.taxRateBp ?? 600))
const docTitle=computed(()=>isMaint.value?'安芯724维保服务方案报价单':'安芯724维修服务报价单')
const statusLabel=computed(()=>enums.value.statuses?.find(s=>s.value===q.value?.status)?.label || q.value?.status)
const rateText=computed(()=>q.value?.taxRatesBp?.length>1?'多税率':Number(q.value?.taxRatesBp?.[0] ?? q.value?.taxRateBp ?? 600)/100+'%')
const supplier=computed(()=>q.value?.companySnapshot || enums.value.companies?.list.find(c=>c.id===q.value?.companyId) || {name_cn:'服务主体待配置'})
const appendixData=computed(()=>q.value?.appendixSnapshot||enums.value)
const legacyAppendix=computed(()=>q.value?.status!=='DRAFT'&&!q.value?.appendixSnapshot)
const appendixServices=computed(()=>isMaint.value?[...new Set(lines.value.map(l=>l.levelCode))].map(code=>appendixData.value.serviceAppendix?.find(group=>group.levelCode===code)).filter(Boolean):[])
const inspectionSchema=computed(()=>appendixData.value.inspectionTemplate||inspectionTemplate({},appendixData.value.inspectionStandard||[]))
const inspectionStandard=computed(()=>inspectionSchema.value.items||[])
const columnPercent=columns=>{const total=columns.reduce((sum,c)=>sum+Number(c.width),0);return columns.map(c=>Number(c.width)/total*100+'%')}
const sectionTitle=(title,index)=>['一','二','三','四','五','六','七','八','九','十'][index]+'、'+String(title||'').replace(/^\s*[一二三四五六七八九十百]+\s*[、.．]\s*/,'')
const paperColumns=computed(()=>isMaint.value?[
 {key:'lineNo',label:'序号',width:'8%',cls:'sh-ctr'},{key:'modelCode',label:'名称',width:'14%'},{key:'quantity',label:'数量',width:'8%',cls:'sh-ctr'},{key:'serviceYears',label:'年限',width:'8%',cls:'sh-ctr'},{key:'unitPriceFinalFen',label:'单价/年/台',width:'14%',cls:'sh-num'},{key:'lineAmountFen',label:'金额',width:'16%',cls:'sh-num'},{key:'remark',label:'备注',width:'32%'}]:[
 {key:'lineNo',label:'序号',width:'4.5%',cls:'sh-ctr'},{key:'modelName',label:'型号',width:'11%',cls:'sh-ctr'},{key:'quantity',label:'数量',width:'6.5%',cls:'sh-ctr'},{key:'repairCode',label:'维修项目',width:'13%'},{key:'faultSymptom',label:'维修内容',width:'9.5%'},{key:'repairLeadtime',label:'维修时限',width:'8.5%',cls:'sh-ctr'},{key:'unitPriceFinalFen',label:'单价/次/台',width:'8.5%',cls:'sh-num'},{key:'lineAmountFen',label:'金额',width:'8.5%',cls:'sh-num'},{key:'serialNo',label:'序列号',width:'12%'},{key:'remark',label:'备注',width:'18%'}])
const columns=computed(()=>{const cols=paperColumns.value.slice();if(q.value?.taxRatesBp?.length>1)cols.splice(cols.length-1,0,{key:'taxRateBp',label:'税率',width:'8%',cls:'sh-ctr'});return cols})
const columnWidth=(column,cols)=>parseFloat(column.width)/cols.reduce((sum,c)=>sum+parseFloat(c.width),0)*100+'%'
function openVersion(ref){router.push(`/quote/${ref}/preview`)}
function cell(line,key){if(key==='taxRateBp')return Number(line.taxRateBp??q.value?.taxRateBp??600)/100+'%';if(['unitPriceFinalFen','lineAmountFen'].includes(key))return fenToYuanText(line[key]).replace(/^¥/,'');if(key==='repairLeadtime')return line[key]?line[key]+' 天':'—';if(key==='modelName')return line.modelName||line.modelCode||'—';return line[key]||'—'}
function load(){const r=Mock.getQuote(String(route.params.id));if(r.code!==200){loadError.value={code:r.code,msg:r.msg};return}savedQuote.value=r.data;versions.value=Mock.listQuoteVersions(q.value.quoteNo).rows||[];loadError.value=null}
function afterApprovalChange(updated) {
  if (Mock.getQuote(updated.revisionRef).code===403) {
    return router.replace({path:'/workbench',query:{tab:'approvals',scope:'handled',quote:updated.revisionRef}})
  }
  load()
}
function doPrint(){const r=Mock.addQuoteExportLog(q.value.revisionRef || q.value.quoteNo);if(r.code!==200)return ElMessage.error(r.msg);window.print()}
const canReprice = computed(() => q.value?.opportunityId && !q.value.isHistorical && !q.value.commercialLocked && !q.value.requiresOpportunitySetup && can('quote.revise')
  && (['ISSUED','ACCEPTED','REJECTED','EXPIRED','VOID'].includes(q.value.status)
    || (q.value.status === 'DRAFT' && q.value.restoredFromRevision)))
const opportunityChangesText=computed(()=>{
 const diff=q.value?.opportunityChanges
 if(!diff)return ''
 const quantities=diff.quantities.map(row=>`${row.model}：报价 ${row.quoted}，商机 ${row.requested}`).join('、')
 return [diff.fields.length?'商机基础资料已变更':'',quantities].filter(Boolean).join(' · ')
})
const canRestore = computed(() => {
  if (!q.value?.isHistorical || !q.value.issuedAt || !can('quote.revise')) return false
  const current = Mock.getQuote(q.value.quoteNo).data
  return current?.opportunityId && !current.commercialLocked && !current.requiresOpportunitySetup && current.status !== 'CONTRACTED'
})
async function reviseFromHistory() {
  const source = q.value
  const result = Mock.getQuote(source.quoteNo)
  if (result.code !== 200) return ElMessage.error(result.msg)
  const current = result.data
  try {
    const {value} = await ElMessageBox.prompt(!source.isHistorical && current.opportunityChanges?.quantities.some(row=>row.requested===0) ? '新修订会移除商机已删除的型号。填写新修订原因' : '填写新修订原因', source.isHistorical ? '复用历史报价快照' : '按最新配置生成修订', {
      inputValidator: value => String(value || '').trim().length >= 2 || '请输入至少两个字',
    })
    const r = Mock.createQuoteRevision(current.revisionRef, {
      rowVersion:current.rowVersion, reason:value, confirmRemovedModels:!source.isHistorical,
      ...(source.isHistorical ? {sourceRevisionRef:source.revisionRef} : {}),
    })
    if (r.code !== 200) return ElMessage.error(r.msg)
    ElMessage.success(r.msg)
    await router.push('/quote/' + r.data.revisionRef + (source.isHistorical ? '/preview' : ''))
    load()
  } catch { /* 取消 */ }
}
async function issue(){
  const quoteVersion = q.value.rowVersion
  const ref=q.value.revisionRef || q.value.quoteNo
  const validation=Mock.validateQuoteIssue(ref)
  if(validation.code!==200)return showQuoteIssueProblems(validation.issues || [{msg:validation.msg}])
  try{await ElMessageBox.confirm('发出后本版报价金额和附页冻结，确认发出？','发出报价',{type:'warning',confirmButtonText:'确认发出',cancelButtonText:'取消'})}catch{return}
  const result=Mock.issueQuote(ref, { rowVersion: quoteVersion })
  if(result.code!==200)return showQuoteIssueProblems(result.issues || [{msg:result.msg}])
  ElMessage.success(result.msg)
  load()
}
function goList(){
  if (!isApprovalReviewer) return router.push('/quotes')
  const scope=['REVIEW','ESCALATED'].includes(q.value?.approval?.status) ? 'pending' : 'handled'
  router.push({path:'/workbench',query:{tab:'approvals',scope}})
}
function goDoc(){router.push(`/quote/${q.value?.revisionRef || route.params.id}`)}
onMounted(()=>{
  enums.value=Mock.quoteEnums().data||{}
  if (!props.draft) {
    load()
    if (route.query.section==='approval') nextTick(()=>document.getElementById('quote-approval')?.scrollIntoView({block:'nearest'}))
    document.body.classList.add('quote-preview-mode')
  }
})
onBeforeUnmount(()=>{if (!props.draft) document.body.classList.remove('quote-preview-mode')})
</script>
<style scoped>
.page-head h2{margin:0;font-size:22px}.page-head p{margin:5px 0 0;color:var(--c-muted);font-size:13px}.preview-actions{display:flex;gap:8px;flex-wrap:wrap}.preview-actions :deep(.el-button+.el-button){margin-left:0}.paper-label{display:flex;gap:8px;align-items:center;font-size:12px;color:var(--c-muted);margin:12px 0}.sheet-scroll{overflow-x:auto;padding-bottom:4px}.sh-paper{box-sizing:border-box}.sh-t td{white-space:pre-wrap;overflow-wrap:anywhere}.appendix-section{break-inside:avoid;margin-top:16px}.appendix-notice{padding:8px;background:#fff7e8;color:#855b14;font-size:12px}

</style>
<style>
@media print {
 @page{size:A4 portrait;margin:10mm 8mm}
 body.quote-preview-mode,body.quote-preview-mode #app{height:auto!important;overflow:visible!important;background:white!important}
 body.quote-preview-mode .sidebar,body.quote-preview-mode .topbar,body.quote-preview-mode .no-print,body.quote-preview-mode .guide-fab,body.quote-preview-mode .guide-dock,body.quote-preview-mode .el-overlay,body.quote-preview-mode .el-message,body.quote-preview-mode .el-popper{display:none!important}
 body.quote-preview-mode .app,body.quote-preview-mode .main,body.quote-preview-mode .content{display:block!important;height:auto!important;min-height:0!important;overflow:visible!important;margin:0!important;padding:0!important;width:auto!important}
 body.quote-preview-mode .sheet-scroll{overflow:visible!important}
 body.quote-preview-mode .sh-paper{width:auto!important;min-height:0;margin:0;padding:0;border:0;box-shadow:none;break-after:page}
 body.quote-preview-mode .sh-paper:last-child{break-after:auto}
 body.quote-preview-mode .sh-sec-title{break-after:avoid}
 body.quote-preview-mode .sh-t thead{display:table-header-group}
 body.quote-preview-mode .sh-t tr,body.quote-preview-mode .sh-doc-foot{break-inside:avoid}
 body.quote-preview-mode .sh-paper *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
}
</style>
<style scoped>
.pricing-basis{margin-top:14px;padding-top:12px;border-top:1px solid var(--c-line)}
.pricing-basis__header{display:flex;align-items:baseline;flex-wrap:wrap;gap:5px 14px;margin-bottom:6px}
.pricing-basis h3{margin:0;font-size:14px}
.pricing-basis__meta{color:var(--c-muted);font-size:12px;font-variant-numeric:tabular-nums}
.pricing-basis__meta b{margin-left:3px;color:var(--c-ink)}
.pricing-basis__margin{margin:10px 0;padding:0;border:0}
.pricing-basis__code{font-family:var(--c-mono);font-size:12px;white-space:nowrap}
.pricing-basis__source{white-space:nowrap}
.version-picker{display:flex;align-items:center;gap:8px;font-size:12px;color:var(--c-muted)}.version-picker :deep(.el-select){width:144px}.attachment-toolbar{display:flex;justify-content:flex-end;margin:6px 0}.quote-logo{display:block;width:145px;height:auto;max-height:32px;object-fit:contain;object-position:left center}
@media(max-width:500px){.version-picker :deep(.el-select){width:130px}}
</style>
<style>
.quote-version-dropdown .el-select-dropdown__wrap{max-height:114px!important}
.quote-version-dropdown .el-select-dropdown__item{height:34px;line-height:34px}
</style>

<style scoped>
.compare-selectors{display:flex;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap}.compare-selectors .el-select{width:140px}.compare-value{white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow-y:auto;padding:8px;border-radius:8px;line-height:1.6}.compare-before{background:var(--el-color-info-light-9)}.compare-after{background:var(--el-color-primary-light-9)}
</style>

<style scoped>
.compare-context{margin-top:6px;font-size:12px;overflow-wrap:anywhere}.change-line{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;padding:5px 0}.change-label{width:86px;flex:none;color:var(--c-muted)}.old-value{color:var(--c-muted);text-decoration:line-through;overflow-wrap:anywhere}.new-value{color:var(--el-color-primary);overflow-wrap:anywhere}.change-arrow{color:var(--c-muted)}.compare-pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:6px}.compare-pair>div{min-width:0}.compare-pair small{color:var(--c-muted)}.expanded-changes{margin-top:12px}.expanded-change+.expanded-change{margin-top:12px}.appendix-change-summary{padding:6px 0;color:var(--c-ink)}
@media(max-width:700px){.compare-pair{grid-template-columns:1fr}}
</style>
