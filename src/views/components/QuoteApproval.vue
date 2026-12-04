<template>
  <el-card v-if="approval || $slots.default" id="quote-approval" shadow="never" class="quote-approval no-print mb12">
    <div class="approval-head">
      <div class="approval-status">
        <b>{{ approval ? '报价审批' : '报价摘要' }}</b>
        <slot name="status" />
        <el-tag v-if="approval" :type="tagType">{{ labels[approval.status] }}</el-tag>
        <span v-if="pending && approval.assigneeName" class="muted">待 {{ approval.assigneeName }} 处理</span>
      </div>
      <div v-if="approval" class="approval-actions">
        <el-button v-if="!quote.commercialLocked && showSubmit && approval.canSubmit" type="primary" @click="submit">提交审批</el-button>
        <el-button v-if="!quote.commercialLocked && approval.canWithdraw" @click="change('withdraw')">撤回审批</el-button>
        <el-button v-if="!quote.commercialLocked && approval.canReturn" @click="returnForEdit">退回修改</el-button>
        <el-button v-if="!quote.commercialLocked && approval.canEscalate" type="primary" plain @click="openEscalation">提交加签</el-button>
        <el-button v-if="!quote.commercialLocked && approval.canApprove" type="success" @click="change('approve')">审批通过</el-button>
      </div>
    </div>
    <div v-if="approval?.costChanged" class="approval-note">成本已更新，请退回报价后重新提交。</div>
    <div v-if="approval?.status==='RETURNED'" class="approval-note">退回原因 · {{ approval.events.at(-1)?.reason }}</div>
    <div v-if="approval?.status==='REVIEW' && approval.needsEscalation" class="approval-note">毛利率低于 {{ approval.marginMinBp / 100 }}%，须提交加签。</div>
    <QuoteMargin v-if="visibleMargin && !$slots.default" :margin="visibleMargin" :quote-lines="quote.lines" details />
    <slot :margin="visibleMargin" :costs-by-line="costsByLine" />
  </el-card>
  <aside v-if="approval && showRecords" class="quote-approval-records no-print" :class="{'is-expanded':recordsExpanded}" aria-label="审批流程与记录">
    <h3 class="records-heading">
      <button type="button" class="records-toggle" :aria-expanded="recordsExpanded" :aria-controls="recordsId" @click="recordsExpanded = !recordsExpanded">
        <span>审批流程与记录</span>
        <el-icon><component :is="recordsExpanded ? ArrowUp : ArrowDown" /></el-icon>
      </button>
    </h3>
    <div v-show="recordsExpanded" :id="recordsId" class="records-body" tabindex="0" role="region" aria-label="审批时间线">
      <section>
        <h4>审批流程</h4>
        <el-timeline>
          <el-timeline-item v-for="step in steps" :key="step.label" :type="step.type" :hollow="step.type==='info'">
            <strong>{{ step.label }}</strong><span v-if="step.person" class="muted flow-person">{{ step.person }}</span>
          </el-timeline-item>
        </el-timeline>
      </section>
      <section v-if="approval.events.length" class="record-history">
        <h4>审批记录</h4>
        <el-timeline>
          <el-timeline-item v-for="(event,index) in approval.events" :key="event.id ?? index" :timestamp="event.at" :type="quoteApprovalTone(event.status)">
            <strong>{{ event.status==='REVIEW' ? '提交审批' : event.status==='ESCALATED' ? '提交加签' : labels[event.status] }}</strong> · {{ event.by }}
            <div v-if="event.reason" class="muted">{{ event.reason }}</div>
          </el-timeline-item>
        </el-timeline>
      </section>
    </div>
  </aside>
  <el-dialog append-to-body v-model="escalation.visible" title="提交加签" width="min(460px,94vw)">
    <el-form label-position="top">
      <el-form-item label="加签人" required :error="escalation.error">
        <el-select v-model="escalation.assigneeId" filterable placeholder="选择加签人" style="width:100%">
          <el-option v-for="person in escalation.people" :key="person.userId" :value="person.userId" :label="`${person.name} · ${person.roleLabel}`"/>
        </el-select>
      </el-form-item>
    </el-form>
    <template #footer><el-button @click="escalation.visible=false">取消</el-button><el-button type="primary" @click="submitEscalation">确认加签</el-button></template>
  </el-dialog>
</template>

<script setup>
import { computed, h, reactive, ref, useId, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowDown, ArrowUp } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { showQuoteIssueProblems } from '@/lib/quote/issue-feedback'
import {quoteApprovalLabels as labels,quoteApprovalTone} from '@/lib/quote/approval-display'
import {confirmQuoteApprovalRecipient} from '@/lib/quote/approval-confirm'
import QuoteMargin from './QuoteMargin.vue'
import { fenToYuanText } from '@/quote-display'

const props = defineProps({ quote: Object, showSubmit: Boolean, showRecords: { type: Boolean, default: true } })
const emit = defineEmits(['changed'])
const approval = computed(() => props.quote?.approval)
const recordsExpanded = ref(true)
const recordsId = useId()
const escalation = reactive({visible:false,assigneeId:null,people:[],error:''})
function openEscalation() {
  const result = Mock.listQuoteEscalationCandidates(props.quote.revisionRef)
  if (result.code!==200) return ElMessage.error(result.msg)
  Object.assign(escalation,{visible:true,assigneeId:null,people:result.rows,error:''})
}
function submitEscalation() {
  if (!escalation.assigneeId) { escalation.error='请选择加签人'; return }
  const result = Mock.updateQuoteApproval(props.quote.revisionRef,{rowVersion:props.quote.rowVersion,action:'escalate',assigneeId:escalation.assigneeId})
  if (result.code!==200) { escalation.error=result.msg; return }
  escalation.visible=false
  finish(result,'已提交加签')
}
watch(() => props.quote?.revisionRef, () => { recordsExpanded.value = true })
const pending = computed(() => ['REVIEW', 'ESCALATED'].includes(approval.value?.status))
const visibleMargin = computed(() => props.quote?.internalMargin)
const costsByLine = computed(() => new Map((visibleMargin.value?.items || []).map(item => [item.lineNo, item])))
const tagType = computed(()=>quoteApprovalTone(approval.value?.status))
const steps = computed(() => {
  const { status, events, firstReviewerRole, firstReviewerName, needsEscalation, assigneeName } = approval.value
  const lastSubmitted = events.findLastIndex(event => event.status==='REVIEW')
  const wentToEscalation = lastSubmitted >= 0 && events.slice(lastSubmitted+1).some(event => event.status==='ESCALATED')
  const finishedReview = status==='APPROVED' || wentToEscalation
  const stopped = ['RETURNED','WITHDRAWN','STALE'].includes(status)
  return [
    { label:'提交审批', type:lastSubmitted >= 0 ? 'success' : 'primary' },
    { label:firstReviewerRole ? `${firstReviewerRole}初审` : '首轮审批', person:firstReviewerName,
      type:finishedReview ? 'success' : status==='REVIEW' ? 'warning' : stopped ? 'danger' : 'info' },
    ...(['UNSUBMITTED','REVIEW'].includes(status) || needsEscalation || wentToEscalation ? [{ label:needsEscalation || wentToEscalation ? '加签' : '按需加签', person:status==='ESCALATED' ? assigneeName : '',
      type:wentToEscalation ? quoteApprovalTone(status) : 'info' }] : []),
  ]
})

function finish(result, message) {
  if (result.code !== 200) {
    if (result.issues?.length) return showQuoteIssueProblems(result.issues, '无法提交审批')
    return ElMessage.error(result.msg)
  }
  ElMessage.success(message)
  emit('changed', result.data)
}

async function submit() {
  if (!await confirmQuoteApprovalRecipient()) return
  finish(Mock.submitQuoteApproval(props.quote.revisionRef, { rowVersion: props.quote.rowVersion }), '已提交审批')
}

async function change(action, reason) {
  const quote = props.quote
  const revisionRef = quote.revisionRef
  const rowVersion = quote.rowVersion
  if (action === 'approve' || action === 'withdraw') {
    const facts = [revisionRef, `含税金额 ${fenToYuanText(quote.amountInclTaxFen)}`]
    if (action === 'approve' && quote.internalMargin?.grossMargin != null) {
      facts.push(`毛利率 ${new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:2}).format(quote.internalMargin.grossMargin)}`)
    }
    if (action === 'withdraw') facts.push('撤回后需重新提交审批。')
    try {
      await ElMessageBox.confirm(h('div',facts.map(text=>h('p',{style:'margin:6px 0;overflow-wrap:anywhere'},text))),
        action === 'approve' ? '通过报价审批' : '撤回报价审批', {
          type:action === 'approve' ? 'info' : 'warning',
          confirmButtonText:action === 'approve' ? '确认通过' : '确认撤回',cancelButtonText:'取消',closeOnClickModal:false,
        })
    } catch { return }
    if (props.quote?.revisionRef !== revisionRef) return
  }
  const labels = { withdraw: '已撤回审批', return: '已退回报价', escalate: '已提交加签', approve: '报价审批已通过' }
  finish(Mock.updateQuoteApproval(revisionRef, { rowVersion, action, reason }), labels[action])
}

async function returnForEdit() {
  let value
  try {
    ({ value } = await ElMessageBox.prompt('请填写退回原因', '退回修改', {
      confirmButtonText: '确认退回',
      cancelButtonText: '取消',
      inputValidator: text => String(text || '').trim().length >= 2 || '请填写至少 2 个字',
    }))
  } catch {
    return
  }
  change('return', value)
}
</script>

<style scoped>
.approval-head,.approval-status,.approval-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.approval-head{justify-content:flex-start;column-gap:16px}
.approval-actions :deep(.el-button+.el-button){margin-left:0}
.approval-note{margin-top:12px;color:var(--c-muted)}
.records-body h4{margin:0 0 12px;font-size:13px}
.records-body :deep(.el-timeline){padding:0 0 0 2px;margin:0}
.records-body :deep(.el-timeline-item){padding-bottom:12px}
.records-body :deep(.el-timeline-item:last-child){padding-bottom:0}
.record-history{margin-top:14px;padding-top:14px;border-top:1px solid var(--el-border-color-lighter)}
.flow-person{margin-left:6px}
.quote-approval-records{position:fixed;inset:136px 24px auto auto;z-index:30;display:flex;flex-direction:column;width:max-content;max-width:calc(100vw - 32px);max-height:min(440px,calc(100dvh - 156px));border:1px solid var(--el-border-color-light);border-radius:14px;background:var(--el-bg-color);box-shadow:var(--el-box-shadow-light);overflow:hidden}
.quote-approval-records.is-expanded{width:260px}
.records-heading{margin:0;font-size:14px}
.records-toggle{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:12px 14px;border:0;background:transparent;color:var(--c-ink);font:inherit;font-weight:650;text-align:left;cursor:pointer}
.records-toggle:hover{background:var(--el-fill-color-light)}
.quote-approval-records:not(.is-expanded){border-color:var(--el-color-primary-dark-2);background:var(--el-color-primary-dark-2)}
.quote-approval-records:not(.is-expanded) .records-toggle{color:#fff}
.quote-approval-records:not(.is-expanded) .records-toggle:hover{background:var(--el-color-primary)}
.quote-approval-records:not(.is-expanded) .records-toggle:focus-visible{outline-color:#fff}
.records-toggle:focus-visible,.records-body:focus-visible{outline:2px solid var(--el-color-primary);outline-offset:-2px}
.records-body{min-height:0;overflow:auto;overscroll-behavior:contain;padding:12px 14px;border-top:1px solid var(--el-border-color-lighter);overflow-wrap:anywhere}
@media (max-width:1199px){.quote-approval-records{position:static;inset:auto;width:auto;max-width:none;max-height:360px;margin-top:12px}.quote-approval-records.is-expanded{width:auto}}
@media (max-width:760px){.quote-approval-records{max-height:min(34dvh,calc(100dvh - 156px))}}
@media print{.quote-approval-records{display:none!important}}
</style>
