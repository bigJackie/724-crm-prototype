<template>
  <div class="quote-editor">
    <div v-show="!draftPreview">
    <el-card v-if="loadError" shadow="never"><el-empty :description="loadError.msg"><el-button @click="goBack">返回报价单列表</el-button></el-empty></el-card>
    <template v-else>
      <div class="page-head"><div><h2>{{ isNew ? '新建报价' : form.quoteNo + ' · v' + form.revisionNo }} <QuoteStatusTag v-if="!isNew" :status="status" :label="statusLabel"/></h2></div><div class="editor-actions"><el-button @click="goBack">返回列表</el-button><el-button v-if="editable" :disabled="!canPersist" :loading="saving" @click="doSaveDraft">保存草稿</el-button><el-button @click="previewDraft">预览报价单</el-button><el-button v-if="!isNew && editable && form.revisionNo===1 && can('quote.delete')" type="danger" plain @click="doDelete">删除</el-button><el-button v-if="editable && can('quote.issue') && (isNew || frozenQuote?.approval?.canSubmit)" type="primary" :disabled="!canPersist" :loading="issuing" @click="doSubmitApproval">提交审批</el-button><el-button v-if="editable && can('quote.issue') && frozenQuote?.approval?.canIssue" type="primary" :disabled="hasUnsavedChanges" :loading="issuing" @click="doIssue">发出报价</el-button></div></div>
      <QuoteApproval v-if="!isNew && !draftPreview" :quote="frozenQuote" :show-submit="frozenQuote?.restoredFromRevision!=null" :show-records="false" @changed="afterApproval"/>
      <el-alert v-if="frozenQuote?.requiresOpportunitySetup && !frozenQuote.commercialLocked" title="请先在商机补齐服务主体和税率" type="warning" :closable="false" class="mb12"/>
      <el-alert v-else-if="!editable && !approvalLocked" :title="readonlyTitle" type="warning" :closable="false" class="mb12"/>
      <el-card shadow="never" class="mb16" data-guide="quote-form">
        <template #header><div class="card-head"><b>① 基本信息</b></div></template>
        <el-form ref="formRef" :model="form" :rules="rules" label-position="top" class="quote-basic">
          <el-form-item label="关联商机" required prop="opportunityId">
            <el-select v-model="form.opportunityId" :disabled="ro || bindingLocked || route.query.origin==='opportunity'" filterable clearable placeholder="搜索商机" @change="onOpportunityPick">
              <el-option v-for="opp in oppOptions" :key="opp.oppId" :value="opp.oppId" :label="`${opp.opp_no} · ${opp.opp_name}`"/>
            </el-select>
          </el-form-item>
          <el-form-item label="报价类型" prop="quoteType"><el-radio-group v-model="form.quoteType" :disabled="ro || opportunityControlled" @change="onTypeChange"><el-radio-button value="MAINT">维保 MAINT</el-radio-button><el-radio-button value="REPAIR">维修 REPAIR</el-radio-button></el-radio-group></el-form-item>
          <el-form-item label="报价负责人" prop="quoteOwnerId" :required="managed && !ro">
            <el-select v-if="opportunityControlled && !ro" v-model="form.quoteOwnerId" :disabled="waitingForOpportunity" filterable placeholder="选择报价负责人">
              <el-option v-for="person in quoteOwners" :key="person.userId" :value="person.userId" :label="person.name"/>
            </el-select>
            <el-input v-else class="quote-locked-input" :model-value="selectedSalesOwnerName" readonly/>
          </el-form-item>
          <el-form-item label="服务主体" prop="companyId" required><el-select v-model="form.companyId" :disabled="ro || opportunityControlled"><el-option v-for="c in visibleCompanies" :key="c.id" :label="c.name_cn" :value="c.id"/></el-select></el-form-item>
          <el-form-item label="客户名称" prop="customerName" required><el-input v-if="opportunityControlled" class="quote-locked-input" :model-value="form.customerName" readonly/><el-select v-else :model-value="customerSelection" :disabled="ro" filterable remote allow-create default-first-option clearable :remote-method="searchCustomers" :loading="custLoading" placeholder="搜索客户名称 / 编码，或输入名称" @change="onCustomerSelection"><el-option v-for="c in custOptions" :key="c.customerCode" :label="c.customerName" :value="c.customerCode"/></el-select></el-form-item>
          <el-form-item label="项目名称" prop="projectName"><el-input v-model="form.projectName" :class="{'quote-locked-input':ro || opportunityControlled}" :readonly="ro || opportunityControlled" placeholder="项目名称" maxlength="200"/></el-form-item>
          <div class="quote-contact-row span-two">
            <el-form-item label="联系人"><el-input v-model="form.contactName" :disabled="ro || waitingForOpportunity" placeholder="联系人"/></el-form-item>
            <el-form-item label="电话" prop="contactPhone"><el-input v-model="form.contactPhone" :disabled="ro || waitingForOpportunity" placeholder="联系电话"/></el-form-item>
          </div>
          <el-form-item v-if="!opportunityControlled && form.quoteType==='REPAIR'" label="服务工单号" prop="workOrderNo"><el-select v-model="form.workOrderNo" :disabled="ro" filterable remote clearable :remote-method="searchWorkOrders" :loading="workOrderLoading" popper-class="quote-work-order-dropdown" placeholder="搜索工单号 / 项目 / 故障" @change="onWorkOrderPick"><el-option v-for="order in workOrderOptions" :key="order.workOrderNo" :label="order.workOrderNo" :value="order.workOrderNo"><div class="work-order-option"><span>{{ order.workOrderNo }} · {{ order.projectName || '历史关联工单' }}</span><small v-if="order.faultSymptom">{{ order.modelCode }} · {{ order.faultSymptom }} · {{ order.status }}</small></div></el-option></el-select></el-form-item>
          <el-form-item v-if="opportunityControlled" label="税率"><el-input class="quote-locked-input" :model-value="waitingForOpportunity ? '' : form.taxRateBp / 100 + '%'" readonly/></el-form-item>
          <el-form-item label="报价备注"><el-input v-model="form.remark" :disabled="ro || waitingForOpportunity" maxlength="200" placeholder="选填"/></el-form-item>
          <el-form-item class="span-two" prop="validTo"><template #label><span>有效期</span><small class="validity-default">（默认{{ defaultValidDays() }}天）</small></template><div class="validity"><el-date-picker v-model="form.validFrom" value-format="YYYY-MM-DD" type="date" :disabled="ro || waitingForOpportunity" placeholder="开始日期"/><span>至</span><el-date-picker v-model="form.validTo" value-format="YYYY-MM-DD" type="date" :disabled="ro || waitingForOpportunity" placeholder="结束日期"/></div></el-form-item>
        </el-form>
      </el-card>
      <el-alert v-if="differenceText" :title="differenceText" type="warning" :closable="false" class="mb12"/>
      <el-button v-if="editable && pendingSync" class="mb12" type="primary" plain @click="syncDraft">同步商机明细</el-button>
      <el-card shadow="never" class="mb16" data-guide="quote-lines">
        <template #header>
          <div class="card-head">
            <b>② 明细行 <el-tag size="small" type="info">{{ form.lines.length }} 行</el-tag></b>
            <div class="batch-coef">
              <span class="muted">批量填充折扣率</span>
              <el-input-number v-model="batchCoef" :min="10" :max="200" :controls="false" :disabled="ro || !can('quote.price')" style="width:80px" aria-label="整单折扣率（%）"/>
              <span>%</span>
              <el-button size="small" :disabled="ro || !can('quote.price')" @click="applyBatchCoef">应用到所有行</el-button>
              <el-button v-if="quantityErrors.size" size="small" type="danger" plain @click="clearOverflow">清理超量明细</el-button>
              <el-button v-if="managed && !ro && form.quoteType==='REPAIR'" size="small" type="primary"
                :disabled="!batchWorkOrderCapacity.size || quantityErrors.size>0" @click="openBatchWorkOrders">批量关联工单</el-button>
            </div>
          </div>
        </template>
        <el-alert v-if="priceError" :title="priceError" type="error" :closable="false" class="mb12"/>
        <el-alert v-if="discountLocked" title="当前账号无权改折扣，请由销售或负责人处理。" type="warning" :closable="false" class="mb12"/>
        <div class="quote-lines-scroll"><table class="quote-line-table" :class="{'repair-line-table':form.quoteType==='REPAIR'}">
          <colgroup><col style="width:34px"/><col :style="{width:form.quoteType==='MAINT' ? '10%' : '8%'}"/><col style="width:88px"/>
            <template v-if="form.quoteType==='MAINT'"><col style="width:13%"/><col style="width:118px"/></template>
            <template v-else><col style="width:17%"/><col style="width:18%"/><col style="width:13%"/></template>
            <col style="width:70px"/><col style="width:68px"/><col/><col style="width:104px"/>
          </colgroup>
          <thead><tr><th>#</th><th>型号 <span class="required">*</span></th><th>数量 <span class="required">*</span></th>
            <template v-if="form.quoteType==='MAINT'"><th>档位 <span class="required">*</span></th><th>使用年限 / 区间 <span class="required">*</span></th></template>
            <template v-else><th>服务工单</th><th>报价代码 <span class="required">*</span></th><th>序列号（SN）</th></template>
            <th>税率</th><th>折扣率 %</th><th class="num">最终单价 / 行金额 / 适用</th><th class="line-action-cell">操作</th></tr>
          </thead>
          <tbody><template v-for="(row,index) in form.lines" :key="row.uid"><tr :data-row-key="row.uid" :class="{'row--error':row.uid===errorUid || quantityErrors.has(row.modelCode) || issueRows.has(row.uid)}" @change="rememberEditedRow(row)">
            <td>{{ index+1 }}</td>
            <td><span v-if="managed">{{ row.modelCode }}</span><el-select v-else v-model="row.modelCode" size="small" filterable :disabled="ro" placeholder="选型号" @change="changeModel(row)"><el-option v-for="m in enums.models" :key="m.modelCode" :label="m.modelCode" :value="m.modelCode"/></el-select></td>
            <td>
              <input v-if="!ro && !row.workOrderNo && quantityLimit(row)>0"
                class="line-quantity-input" type="number" inputmode="numeric" step="1" :min="managed ? 0 : 1"
                :max="quantityLimit(row)" :value="row.quantity" :aria-label="`第 ${index+1} 行数量`"
                @change="setQuantity(row,$event.target)" @keydown.enter.prevent="$event.currentTarget.blur()"/>
              <span v-else class="line-quantity-readonly">{{ row.quantity }}</span>
              <div v-if="quantityErrors.has(row.modelCode)" class="required field-hint">{{ quantityErrors.get(row.modelCode) }}</div>
            </td>
            <template v-if="form.quoteType==='MAINT'">
              <td><el-select v-model="row.levelCode" size="small" :disabled="ro" @change="changeLevel(row)"><el-option v-for="l in enums.levels" :key="l.code" :label="l.name" :value="l.code"/></el-select></td>
              <td>
                <div class="year-field" :class="{'year-field--invalid':!ro && !bandForYears(row.serviceYears)}" :aria-invalid="!ro && !bandForYears(row.serviceYears)">
                  <QuoteStepper :value="row.serviceYears" :label="`第 ${index+1} 行使用年限`" unit=" 年" :readonly="ro"
                    :decrease-by="yearStep(row,-1)" :increase-by="yearStep(row,1)"
                    :can-adjust="delta=>!!bandForYears(Number(row.serviceYears)+delta)" @step="delta=>adjustYears(row,delta)"/>
                  <div v-if="bandForYears(row.serviceYears) || !ro" class="field-hint">{{ bandForYears(row.serviceYears)?.label || '不在配置年限区间' }}</div>
                </div>
              </td>
            </template>
            <template v-else>
              <td>
                <el-select v-if="managed && !ro" :model-value="row.workOrderNo" :title="row.workOrderNo" size="small" filterable clearable :placeholder="!row.workOrderNo && row.repairCode ? '清空代码后可选工单' : '选择工单'" aria-label="服务工单"
                  :disabled="!row.modelCode || !quantityLimit(row) || (!row.workOrderNo && !!row.repairCode)" :class="{'invalid-input':hasIssue(row,'workOrderNo')}" :aria-invalid="hasIssue(row,'workOrderNo')"
                  no-data-text="没有匹配当前客户和型号的工单" popper-class="quote-work-order-dropdown" @change="selectLineOrder(row,$event)">
                  <el-option v-for="order in ordersFor(row)" :key="order.workOrderNo" :label="order.workOrderNo" :value="order.workOrderNo"
                    :disabled="form.lines.some(other=>other.uid!==row.uid && (other.workOrderNo===order.workOrderNo || (order.serialNo && String(other.serialNo||'').trim().toUpperCase()===String(order.serialNo).trim().toUpperCase())))">
                    <div class="work-order-option"><span>{{ order.workOrderNo }}</span><small v-if="order.serialNo">{{ order.serialNo }}</small></div>
                  </el-option>
                </el-select>
                <span v-else class="repair-readonly-value" :title="row.workOrderNo">{{ row.workOrderNo || '—' }}</span>
                <div v-for="message in issueMessages(row,'workOrderNo')" :key="message" class="required field-hint">{{ message }}</div>
              </td>
              <td>
                <el-input v-if="ro || row.workOrderNo" class="repair-locked-field" :model-value="row.repairCode" :title="row.repairCode" size="small" placeholder="—" aria-label="报价代码"
                  :class="{'invalid-input':hasIssue(row,'repairCode')}" readonly/>
                <el-cascader v-else :model-value="repairPath(row)" :options="repairTree(row)" :show-all-levels="false" size="small" filterable clearable :disabled="!row.modelCode" placeholder="选择报价代码" aria-label="报价代码"
                  :class="{'invalid-input':hasIssue(row,'repairCode')}" :aria-invalid="hasIssue(row,'repairCode')" @change="setRepairPath(row,$event)"/>
                <div v-for="message in issueMessages(row,'repairCode')" :key="message" class="required field-hint">{{ message }}</div>
                <div v-if="matchingRepairCodeHints.has(row.uid)" class="field-hint repair-match-hint">{{ matchingRepairCodeHints.get(row.uid) }}</div>
              </td>
              <td>
                <el-input class="repair-locked-field" :model-value="row.serialNo" :title="row.serialNo" size="small" placeholder="—" aria-label="序列号（SN）"
                  :class="{'invalid-input':hasIssue(row,'serialNo')}" readonly/>
                <div v-for="message in issueMessages(row,'serialNo')" :key="message" class="required field-hint">{{ message }}</div>
              </td>
            </template>
            <td class="line-tax">
              <span v-if="managed" class="line-tax-rate">{{ row.taxPercent == null ? '—' : row.taxPercent + '%' }}</span>
              <el-input-number v-else v-model="row.taxPercent" :class="{'invalid-input':row.taxPercent==null || !Number.isFinite(Number(row.taxPercent)) || row.taxPercent<0 || row.taxPercent>100}" size="small" :min="0" :max="100" :precision="2" :controls="false" :disabled="ro" aria-label="税率（%）"/>
              <div class="field-hint">税额 {{ fenToYuanText(pricedOf(row).taxFen) }}</div>
            </td>
            <td><el-input-number v-model="row.coefficient" size="small" :min="10" :max="200" :controls="false" :disabled="ro || !can('quote.price')" aria-label="折扣率（%）"/></td>
            <td class="num"><b>{{ fenToYuanText(pricedOf(row).lineAmountFen) }}</b><div class="field-hint">单价 {{ fenToYuanText(pricedOf(row).unitPriceFinalFen) }}</div><div class="field-hint apply-rate">适用：{{ pricedOf(row).rateText || '—' }}</div></td>
            <td class="line-action-cell"><div class="line-actions"><el-button link type="primary" size="small" @click="toggleMore(row)">{{ row.expanded?'收起':'更多' }}</el-button><el-button v-if="!ro && (!managed || quantityErrors.has(row.modelCode))" link type="danger" size="small" @click="removeLine(row)">删除</el-button></div></td>
          </tr><tr v-if="row.expanded" class="line-more"><td :colspan="form.quoteType==='MAINT' ? 9 : 10"><div class="more-fields"><div><label>标准单价 / 来源（只读）</label><b>{{ fenToYuanText(pricedOf(row).unitPriceStdFen) }}</b><div class="field-hint">{{ pricedOf(row).rateText || '—' }} · 取价时点 {{ pricedOf(row).pricedAt || pricedOf(row).priceAsOfAt || '—' }}</div></div><div><label>折扣快捷档（来自配置中心）</label><div class="editor-actions"><el-button v-for="coef in [100,...markupTiers,90,85,70]" :key="coef" size="small" :disabled="ro || !can('quote.price')" @click="row.coefficient=coef">{{ coef }}%</el-button></div></div><div><label>议价理由 <span v-if="Number(row.coefficient)<100" class="required">*</span></label><el-input v-model="row.discountReason" :disabled="ro" placeholder="折扣低于 100% 必填，至少 2 个字" :class="{'invalid-input':Number(row.coefficient)<100&&row.discountReason.trim().length<2}"/></div><div><label>备注</label><el-input v-model="row.remark" :disabled="ro" placeholder="会印在报价单上" maxlength="200"/></div></div></td></tr></template></tbody>
        </table></div>
        <div v-if="!form.lines.length" class="line-empty">{{ waitingForOpportunity ? '请先选择关联商机' : '还没有明细行' }}</div>
        <div v-if="!ro && !opportunityControlled" class="lines-foot"><el-button type="primary" plain @click="addLine">＋ 添加明细行</el-button></div>
      </el-card>
      <el-card shadow="never" class="mb16" data-guide="quote-summary"><template #header><div class="card-head"><b>③ 实时算价</b></div></template>
        <div class="quote-summary" :class="{'is-stale':stale}"><div><span>标准合计（折扣前）</span><b>{{ fenToYuanText(summary.standardAmountTotalFen) }}</b></div><div><span>整单最低折扣率</span><b>{{ summary.minCoefficientBp==null?'—':summary.minCoefficientBp/100+'%' }}</b></div><div><span>未税金额</span><b>{{ fenToYuanText(summary.amountExclTaxFen) }}</b></div><div><span>税额（按行税率）</span><b>{{ fenToYuanText(summary.taxFen) }}</b></div><div class="summary-total"><span>含税合计</span><b>{{ fenToYuanText(summary.amountInclTaxFen) }}</b></div></div>
        <QuoteMargin v-if="!approvalLocked && !stale" :margin="internalMargin" />
        <el-alert v-if="stale" title="当前明细算价失败，合计是上次成功的结果，不能据此发出。" type="warning" :closable="false" class="mt12"/>
      </el-card>
    </template>
    </div>
    <QuotePreview v-if="draftPreview" :draft="draftPreview" @back="draftPreview=null"/>
    <BatchRepairWorkOrders v-if="batchWorkOrders" :orders="batchWorkOrders" :capacity="batchWorkOrderCapacity"
      @close="batchWorkOrders=null" @apply="applyBatchWorkOrders"/>
  </div>
</template>
<script setup>
/* 报价单编辑页 —— /quote/new（新建）与 /quote/:id（草稿编辑 / 只读查看）共用。
 *
 * 三条口径，改代码前先看：
 *  1. **金额一律来自后端**：行金额、合计、派生文案（年限区间 / 适用费率）全部读
 *     Mock.priceQuoteLines / getQuote 的返回值，页面只做 /100 与格式化。
 *     前端自己乘一遍的后果是「页面显示一个数、保存后库里另一个数」，这种 bug 极难查。
 *  2. **状态口径来自后端**：能不能改读 Mock.quoteActions(status).canEdit，再与 canCap 取与 ——
 *     状态机在 mock 层，页面不自己写 if (status === 'DRAFT')。
 *  3. **客户档案不是必填**：报价早于建档。有编码带编码，纯手输只带名称（后端会校验名称 ≥2 字）。
 */
import { computed, h, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, View } from '@element-plus/icons-vue'
import Mock from '@/mock'
import {confirmQuoteApprovalRecipient} from '@/lib/quote/approval-confirm'
import QuoteApproval from './components/QuoteApproval.vue'
import QuoteMargin from './components/QuoteMargin.vue'
import { canCap } from '@/permissions'
import { fenToYuanText, taxRateText } from '@/quote-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'
import QuoteStepper from './components/QuoteStepper.vue'
import QuotePreview from './QuotePreview.vue'
import BatchRepairWorkOrders from './components/BatchRepairWorkOrders.vue'
import {allocateRepairWorkOrders,isRepairWorkOrderSlot} from '@/lib/quote/repair-lines'
import {createUnsavedLeaveGuard} from '@/lib/quote/unsaved-changes'
import {showQuoteIssueProblems} from '@/lib/quote/issue-feedback'

const route = useRoute()
const router = useRouter()

/* 角色在挂载时取一次，与其它页面同一口径 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

const isNew = computed(() => String(route.params.id || '') === 'new')

import { defaultQuoteServiceYears, modelTotals, planOverflowCleanup, quantityDifferences, quoteLineReady, syncQuoteQuantities } from '@/lib/quote/opportunity-basis'
const opportunityBasis = ref(null)
const quoteOwners = ref([])
const pendingSync = ref(false)
const managed = computed(() => Boolean(opportunityBasis.value || frozenQuote.value?.opportunityBasis))
const opportunityControlled = computed(() => isNew.value || managed.value)
const waitingForOpportunity = computed(() => isNew.value && !opportunityBasis.value)
const requestedQuantities=computed(()=>modelTotals(opportunityBasis.value?.products))
const editedRows = reactive(new Map())
const quantityChanges = computed(() => managed.value && !ro.value
  ? quantityDifferences(opportunityBasis.value?.products || [],form.lines)
  : [])
const quantityErrors = computed(() => {
  return new Map(quantityChanges.value
    .filter(item => item.quoted > item.requested)
    .map(item => [item.model,`超出 ${item.quoted - item.requested} 台`]))
})
const overflowCleanup = computed(() => planOverflowCleanup(quantityChanges.value, form.lines, editedRows, hasLineContent))
const differenceText = computed(() => {
  const changes=frozenQuote.value?.opportunityChanges
  if (!changes) return ''
  const detail=changes.quantities.map(item=>`${item.model}：报价 ${item.quoted}，商机 ${item.requested}`).join('、')
  return [changes.fields.length?'商机基础资料已变更':'',detail].filter(Boolean).join(' · ')
})
const enums = ref({ quoteTypes: [], lineTypes: [], levels: [], lineTypeLevels: null, quoteTypeLineTypes: null, models: [], repairCodes: [], statuses: [], rateAxis: null, caliber: null, policy: null })
const form = reactive({
  quoteNo: '', revisionNo:1, revisionRef:'', isHistorical:false,
  quoteType: 'MAINT',
  companyId: '',
  customerCode: '',
  customerName: '',
  projectName:'', workOrderNo:'',
  opportunityId: null, quoteOwnerId:null, salesOwnerId:null, salesOwnerName:'',
  oppNo: '',
  contactName: '',
  contactPhone: '',
  validFrom: '',
  validTo: '',
  taxRateBp: 600,
  remark: '',
  lines: [],
})
const oppOptions = ref([])
const selectedSalesOwnerName=computed(()=>frozenQuote.value?.quoteOwnerName || form.salesOwnerName||'-')
const frozenQuote=ref(null)
const bindingLocked=computed(()=>!isNew.value && !!frozenQuote.value?.opportunityId)
const customerSelection=computed(()=>form.customerCode || form.customerName || '')
const status = ref('DRAFT')
const defaultCoefficient = computed(() => Number(enums.value.caliber?.defaultCoefficient || 100))
const companyOptions = computed(() => (enums.value.companies?.list || []).filter((x) => x.enabled !== false))
const visibleCompanies=computed(() => {
 const existing=enums.value.companies?.list.find(item=>item.id===form.companyId)
 return existing && !companyOptions.value.includes(existing) ? [...companyOptions.value,existing] : companyOptions.value
})
const markupTiers = computed(() => (enums.value.policy?.markup_tiers || []).filter((x) => Number(x) > 100).map(Number))
const batchCoef = ref(100)
const rowVersion = ref(null)
const formRef = ref(null)
const saving = ref(false)
const issuing = ref(false)
const loadError = ref(null)
const draftPreview = ref(null)
const batchWorkOrders = ref(null)
const batchWorkOrderCapacity = computed(() => modelTotals(
  form.lines.filter(row=>row.modelCode && Number(row.quantity)>0 && isRepairWorkOrderSlot(row)), 'modelCode'))
const matchingRepairCodeHints = computed(() => {
  const hints = new Map()
  if (ro.value || form.quoteType!=='REPAIR') return hints
  const groups = new Map()
  for (const row of form.lines) {
    if (!row.modelCode || !row.repairCode || !(row.quantity>0)) continue
    const key = JSON.stringify([row.modelCode,row.repairCode])
    if (!groups.has(key)) groups.set(key, {manual:[],linked:0})
    const group = groups.get(key)
    if (row.workOrderNo) group.linked += 1
    else group.manual.push(row.uid)
  }
  for (const {manual,linked} of groups.values()) {
    const matches = manual.length + linked - 1
    if (matches<1) continue
    const text = `同型号同代码另有 ${matches} 行${linked ? `（${linked} 行已关联工单）` : ''}`
    for (const uid of manual) hints.set(uid,text)
  }
  return hints
})

/* 取价结果：行金额/派生文案按行 uid 存，汇总单放一份 —— 行数组本身不掺计算结果，
   否则「用户改输入」与「后端回填」会互相覆盖 */
const pricedMap = ref({})
const summary = ref({})
const internalMargin = ref(null)
const priceError = ref('')
const priceNotice = ref('')
const stale = ref(false)
/* 后端 fail() 会带回 lineNo（结构化定位），据此把出错那行标红，不用去解析中文 msg */
const errorUid = ref('')
const issueRows = reactive(new Map())
const hasIssue = (row,field) => issueRows.get(row.uid)?.some(problem=>problem.field===field) || false
const issueMessages = (row, field) => [...new Set((issueRows.get(row.uid) || [])
  .filter(problem=>problem.field===field)
  .map(problem=>problem.msg))]

let uidSeq = 0
const nextUid = () => ++uidSeq

/* ---------- 日期 ---------- */
const todayStr = () => {
  const d = new Date()
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
const addDays = (dateStr, n) => {
  const [y, m, d] = String(dateStr).split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const p = (x) => String(x).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}
/* 默认有效期天数只从后端取（quoteEnums().caliber.validDays），页面不再存第二份 30 天。
   取不到就不预填止期 —— 后端 saveQuote 会用同一个常量补齐，宁可让用户选，
   也不要页面先猜一个数、和后端算出来的不一致。 */
const defaultValidDays = () => {
  const d = Number(enums.value.caliber?.validDaysByType?.[form.quoteType] || enums.value.caliber?.validDays)
  return Number.isInteger(d) && d > 0 ? d : 0
}

/* ---------- 权限与可编辑性 ---------- */
const act = computed(() => Mock.quoteActions(isNew.value ? 'DRAFT' : status.value))
const approvalLocked = computed(() => ['REVIEW','ESCALATED'].includes(frozenQuote.value?.approval?.status))
const editable = computed(() => (!approvalLocked.value && (isNew.value ? can('quote.create') : !form.isHistorical && !frozenQuote.value?.commercialLocked && !frozenQuote.value?.requiresOpportunitySetup && !frozenQuote.value?.restoredFromRevision && act.value.canEdit && can('quote.edit'))))
const ro = computed(() => !editable.value)

/* 折扣死锁：没有 quote.price、但单子里已有折扣 → 保存/发出必然被后端 403。
   与其让人点了才吃报错，不如一开始就禁掉并说明该找谁（提示条见模板 data-guide="discount-lock"）。 */
const discountLocked = computed(() => {
  if (can('quote.price')) return false
  return form.lines.some((l) => Number(l.coefficient || 100) !== 100)
})
const canPersist = computed(() => editable.value && !discountLocked.value)

const statusLabel = computed(() => {
  const hit = (enums.value.statuses || []).find((s) => s.value === status.value)
  return hit ? hit.label : status.value
})
const readonlyTitle = computed(() => {
  if (form.isHistorical) return '历史修订只读'
  if (status.value === 'DRAFT' && frozenQuote.value?.restoredFromRevision) return '历史快照草稿可在预览中发出'
  if (status.value === 'ISSUED') return '已发出的报价单可通过预览或列表生成下一修订版。'
  return `这张报价单当前是「${statusLabel.value}」，不能修改。`
})

/* ---------- 税率：bps ⇄ 百分数 ---------- */
/* 只做单位换算（1% = 100bp），不是业务计算；金额一律走后端 */
const taxPercent = computed({
  get: () => Number((Number(form.taxRateBp || 0) / 100).toFixed(2)),
  set: (v) => { form.taxRateBp = Math.round(Number(v || 0) * 100) },
})
const ratePercentText = computed(() => `${Number((Number(form.taxRateBp || 0) / 100).toFixed(2))}%`)
const caliberText = computed(() => {
  const rate = taxRateText(enums.value.caliber)
  return rate ? `行金额为含税价，税额按 ${rate} 从含税价倒拆` : '行金额为含税价，税额从含税价倒拆'
})

/* ---------- 枚举派生 ---------- */
/* 档位按「行类型 → 允许档位」过滤：配对表由后端 quoteEnums().lineTypeLevels 给出
   （维保行 STANDARD/PRO/MAX、备件行只能 SPARE、维修行没有档位）。
   页面读同一份数据，就不存在「页面允许、后端必拒」的组合。
   lineTypeLevels 缺失（老接口）时退化成「排除 SPARE」，不让下拉变成空。 */
/** 维保单可选的行类型：由后端 quoteTypeLineTypes 决定，页面不写死（维修单只有 REPAIR_ITEM，
 *  那一列整列不渲染，所以这里只服务维保单） */
const maintLineTypes = computed(() => {
  const allow = (enums.value.quoteTypeLineTypes || {})[form.quoteType] || []
  return (enums.value.lineTypes || []).filter((t) => allow.indexOf(t.value) >= 0)
})

/**
 * 切换某一行的行类型。
 * 关键点：**不静默改档位**。档位与行类型是配对关系（维保服务 STANDARD/PRO/MAX、备件只能 SPARE），
 * 切换后原档位若不合法，就清空它并明说「为什么清了、该重新选什么」——
 * 悄悄替用户换成合法值，会让金额跟着变而他不知道发生了什么。
 */
function onLineTypeChange(row, next, index) {
  if (!next || row.lineType === next) return
  row.lineType = next
  const allow = (enums.value.lineTypeLevels || {})[next] || []
  if (row.levelCode && allow.indexOf(row.levelCode) < 0) {
    const names = (enums.value.levels || [])
      .filter((l) => allow.indexOf(l.code) >= 0)
      .map((l) => l.name)
    const typeName = (enums.value.lineTypes || []).filter((t) => t.value === next).map((t) => t.label)[0] || next
    row.levelCode = ''
    ElMessage.warning(
      `第 ${index + 1} 行已切成「${typeName}」，原档位不适用，已清空；`
      + `请重新选择档位（${names.join(' / ') || '无可用档位'}）`
    )
  }
}

function levelsFor(lineType) {
  const allow = (enums.value.lineTypeLevels || {})[lineType]
  if (allow) return (enums.value.levels || []).filter((l) => allow.indexOf(l.code) >= 0)
  return (enums.value.levels || []).filter((l) => l.code !== 'SPARE')
}

function repairCodesFor(row) {
  return (enums.value.repairCodes || []).filter((code) => code.scope !== 'MODEL' || code.modelCode === row.modelCode)
}

/* 取价引擎回的 ageBand 是 AGE_1_3 这种 code，中文名从字典 rateAxis.ageBands 取 ——
   在页面里写一张 code→「1–3 年」的表就是第二份字典，加区间时会漏 */
const ageBandLabel = (code) => {
  if (!code) return ''
  const hit = ((enums.value.rateAxis && enums.value.rateAxis.ageBands) || []).find((b) => b.code === code)
  return hit ? hit.label : code
}

const ageBands = computed(() => enums.value.rateAxis?.ageBands || [])
const defaultServiceYears = computed(() => defaultQuoteServiceYears(ageBands.value))
function bandForYears(years) {
  const value = Number(years)
  return Number.isInteger(value) ? ageBands.value.find(band => value >= band.min && value <= band.max) : undefined
}
function yearStep(row, direction) {
  const current = Number(row.serviceYears)
  const candidates = ageBands.value.map(band => direction < 0
    ? Math.min(current - 1, band.max)
    : Math.max(current + 1, band.min))
    .filter(value => bandForYears(value))
    .map(value => Math.abs(value - current))
  return candidates.length ? Math.min(...candidates) : 1
}
function adjustYears(row, delta) {
  const years = Number(row.serviceYears) + delta
  if (ro.value || !bandForYears(years)) return
  row.serviceYears = years
  rememberEditedRow(row)
}
function changeLevel(row){
  row.lineType=(enums.value.levels.find(l=>l.code===row.levelCode)?.lineTypes||[])[0] || 'MAINT_SERVICE'
  rememberEditedRow(row)
}
function changeModel(row){if(row.repairCode&&!repairCodesFor(row).some(code=>code.repairCode===row.repairCode)){row.repairCode='';ElMessage.warning('原维修代码不适用新型号，请重新选择')}}
function repairTree(row){return [{value:'MODEL',label:'本型号',children:repairCodesFor(row).filter(c=>c.scope==='MODEL').map(c=>({value:c.repairCode,label:c.repairCode+' · '+c.faultSymptom+(c.temporary?'（临时）':'')}))},{value:'ALL',label:'全型号通用',children:repairCodesFor(row).filter(c=>c.scope!=='MODEL').map(c=>({value:c.repairCode,label:c.repairCode+' · '+c.faultSymptom+(c.temporary?'（临时）':'')}))}].filter(group=>group.children.length)}
function repairPath(row){const code=repairCodesFor(row).find(c=>c.repairCode===row.repairCode);return code?[code.scope==='MODEL'?'MODEL':'ALL',code.repairCode]:[]}
function setRepairPath(row,path){
  if (ro.value || row.workOrderNo) return
  row.repairCode=path?.[1] || ''
  row.lineType='REPAIR_ITEM'
  rememberEditedRow(row)
}
async function previewDraft() {
  if (ro.value) return goPreview()
  if (!(await validateAll())) return
  const { quoteType, taxRateBp, lines, companyId, validFrom, validTo, projectName, customerName, contactName, contactPhone, remark } = buildPayload()
  const ready = lines.flatMap((line, index) => isRowReady(form.lines[index]) ? [{...line,lineNo:index+1}] : [])
  const result = Mock.priceQuoteLines({quoteType,taxRateBp,lines:ready})
  if (result.code!==200) {
    errorUid.value = form.lines[Number(result.lineNo)-1]?.uid || ''
    return ElMessage.error(result.msg)
  }
  const priced = new Map(result.data.lines.map(line=>[line.lineNo,line]))
  draftPreview.value = {
    ...result.data.summary, status:'DRAFT', quoteNo:form.quoteNo, revisionNo:form.revisionNo,
    quoteType, taxRateBp, companyId, validFrom, validTo, projectName, customerName, contactName, contactPhone, remark,
    lines:lines.map((line,index)=>({...line,lineNo:index+1,...priced.get(index+1)})),
  }
}

/* ---------- 客户档案：远程搜索 + 回填 ---------- */
const workOrderOptions=ref([]),workOrderLoading=ref(false),workOrderCache=new Map()
const custOptions = ref([])
const custLoading = ref(false)
const custCache = new Map()

async function searchCustomers(keyword) {
  custLoading.value = true
  const r = Mock.listCustomers({ keyword: keyword || '', pageNum: 1, pageSize: 20 })
  custLoading.value = false
  if (r.code !== 200) {
    custOptions.value = []
    return ElMessage.error(r.msg)
  }
  custOptions.value = r.rows || []
  custOptions.value.forEach((c) => custCache.set(c.customerCode, c))
}

function onCustomerPick(code) {
  if (!code) {form.customerName='';form.contactName='';form.contactPhone='';return}
  const c = custCache.get(code)
  if (!c) return
  form.customerName = c.customerName || ''
  /* 联系人/电话只在空着时回填：用户已经手填的不要被覆盖 */
  form.contactName = c.contactName || ''
  form.contactPhone = c.contactPhone || ''
}

function searchWorkOrders(keyword=''){
 workOrderLoading.value=true
 const r=Mock.listMesWorkOrders({keyword,customerCode:form.customerCode||'',pageNum:1,pageSize:30})
 workOrderLoading.value=false
 if(r.code!==200)return ElMessage.error(r.msg)
 workOrderOptions.value=r.rows||[]
 workOrderOptions.value.forEach(row=>workOrderCache.set(row.workOrderNo,row))
 if(!keyword&&form.workOrderNo&&!workOrderOptions.value.some(row=>row.workOrderNo===form.workOrderNo))workOrderOptions.value.unshift(workOrderCache.get(form.workOrderNo)||{workOrderNo:form.workOrderNo})
}
function onWorkOrderPick(number){
 const row=workOrderCache.get(number)
 if(!row)return
 if(!form.projectName)form.projectName=row.projectName||''
 if(form.lines.length===1&&!form.lines[0].modelCode&&enums.value.models.some(model=>model.modelCode===row.modelCode)){
  form.lines[0].modelCode=row.modelCode;form.lines[0].serialNo=row.serialNo||''
 }
}
watch(()=>[form.customerCode,form.quoteType],()=>{
 if(form.quoteType!=='REPAIR')return
 const selected=workOrderCache.get(form.workOrderNo)
 if(editable.value&&selected?.customerCode&&form.customerCode&&selected.customerCode!==form.customerCode)form.workOrderNo=''
 searchWorkOrders('')
})

function ordersFor(row){
 const orders=workOrderOptions.value.filter(order=>order.modelCode===row.modelCode &&
   (form.customerCode ? order.customerCode===form.customerCode : order.customerName===form.customerName))
 return row.workOrderNo && !orders.some(order=>order.workOrderNo===row.workOrderNo)
   ? [...orders,{workOrderNo:row.workOrderNo}] : orders
}
function openBatchWorkOrders() {
  if (ro.value || !managed.value || quantityErrors.value.size || !batchWorkOrderCapacity.value.size) return
  const orders = []
  for (let pageNum=1; ; pageNum+=1) {
    const result = Mock.listMesWorkOrders({customerCode:form.customerCode || '', pageNum, pageSize:100})
    if (result.code!==200) return ElMessage.error(result.msg)
    const rows = result.rows || []
    orders.push(...rows)
    if (!rows.length || orders.length>=result.total) break
  }
  const used = new Set(form.lines.map(row=>row.workOrderNo).filter(Boolean))
  const usedSerials = new Set(form.lines.map(row=>String(row.serialNo||'').trim().toUpperCase()).filter(Boolean))
  batchWorkOrders.value = orders.filter(order=>
    (form.customerCode ? order.customerCode===form.customerCode : order.customerName===form.customerName)
    && batchWorkOrderCapacity.value.has(order.modelCode) && !used.has(order.workOrderNo)
    && !(order.serialNo && usedSerials.has(String(order.serialNo).trim().toUpperCase()))
    && repairCodesFor(order).some(code=>code.repairCode===order.repairCode))
}
function applyBatchWorkOrders(orders) {
  if (ro.value || !managed.value || !batchWorkOrders.value || !orders.length || quantityErrors.value.size) return
  const lines = allocateRepairWorkOrders(form.lines, orders, (row, order) => ({
    ...row, uid:nextUid(), quantity:1, workOrderNo:order.workOrderNo,
    repairCode:order.repairCode, serialNo:order.serialNo || '', expanded:false,
  }))
  if (!lines) return ElMessage.warning('可关联的数量或工单已变化，请重新选择')
  form.lines = lines
  for (const order of orders) {
    workOrderCache.set(order.workOrderNo, order)
    rememberEditedRow(form.lines.find(row=>row.workOrderNo===order.workOrderNo))
  }
  batchWorkOrders.value = null
}
function selectLineOrder(row,value){
 if (ro.value || !managed.value || !quantityLimit(row)) return
 const order=workOrderCache.get(value)
 if (value && (!order || !ordersFor(row).some(candidate=>candidate.workOrderNo===value) ||
   form.lines.some(other=>other.uid!==row.uid && other.workOrderNo===value))) return
 row.workOrderNo=order?.workOrderNo||''
 row.serialNo=order?.serialNo||''
 row.repairCode=order?.repairCode||''
 if (order) row.quantity=1
 rememberEditedRow(row)
 balanceRows()
 if (order && !repairCodesFor(row).some(code=>code.repairCode===row.repairCode)) {
  ElMessage.warning('该工单没有可用报价代码，请先补工单或维修代码配置')
 }
}
function hasLineContent(row){
 return Boolean(row.workOrderNo || row.repairCode || row.levelCode || row.remark || row.discountReason)
}
function makeRemainder(modelCode,quantity){
 return {...newLine(),modelCode,quantity,levelCode:'',taxPercent:form.taxRateBp/100}
}
function rememberEditedRow(row) {
  if (ro.value) return
  issueRows.delete(row.uid)
  if (row.modelCode) editedRows.set(row.modelCode, row.uid)
}
function balanceRows(dropRemoved=false){
 if(opportunityBasis.value)form.lines=syncQuoteQuantities(opportunityBasis.value.products,form.lines,makeRemainder,{dropRemoved})
}
function quantityLimit(row) {
  return opportunityControlled.value ? requestedQuantities.value.get(row.modelCode) || 0 : Number.MAX_SAFE_INTEGER
}
async function setQuantity(row,input){
  const limit = quantityLimit(row)
  const entered = input.valueAsNumber
  const minimum = managed.value ? 0 : 1
  if (ro.value || row.workOrderNo || !limit || !Number.isFinite(entered) || entered < minimum) {
    input.value = row.quantity
    return
  }
  const quantity = Math.min(Math.trunc(entered),limit)
  if (quantity===0 && hasLineContent(row)) {
    input.value = row.quantity
    try {
      await ElMessageBox.confirm('数量归零将移除已填写的明细，确认继续？','确认归零',{type:'warning',confirmButtonClass:'el-button--danger'})
    } catch { return }
    if (ro.value || !form.lines.includes(row)) return
  }
  input.value = quantity
  row.quantity = quantity
  rememberEditedRow(row)
  balanceRows()
}
async function syncDraft(){
 const expected=new Set(opportunityBasis.value.products.map(item=>item.model))
 if(form.lines.some(row=>!expected.has(row.modelCode)&&hasLineContent(row))){
  try{await ElMessageBox.confirm('同步将移除商机已删除的型号及其明细，确认继续？','同步商机明细',{type:'warning',confirmButtonClass:'el-button--danger'})}
  catch{return}
 }
 balanceRows(true)
 pendingSync.value=false
 schedulePrice()
}
function setOpportunityFields(data){
 Object.assign(form,{oppNo:data.oppNo,projectName:data.projectName,customerCode:data.customerCode,customerName:data.customerName,
  companyId:data.companyId || form.companyId,taxRateBp:data.taxRateBp ?? 600})
 quoteOwners.value=data.quoteOwners || []
 opportunityBasis.value=data.managed?data:null
}
function onCustomerSelection(value){
  if(custCache.has(value)){form.customerCode=value;onCustomerPick(value)}
  else {form.customerCode='';form.customerName=String(value||'');form.contactName='';form.contactPhone=''}
}
async function onOpportunityPick(id){
  const previousId=oppOptions.value.find(item=>item.opp_no===form.oppNo)?.oppId ?? null
  if (isNew.value && previousId && Number(id)!==previousId) {
    const previousSelection={...buildPayload(),opportunityId:previousId}
    delete previousSelection.quoteNo
    delete previousSelection.rowVersion
    if (cleanState.value!==null && JSON.stringify(previousSelection)!==cleanState.value) {
      try{await ElMessageBox.confirm('切换商机会清空已录入的明细、工单、序列号和联系人修改，确认切换？','切换商机',{type:'warning',confirmButtonClass:'el-button--danger'})}
      catch{form.opportunityId=previousId;return}
    }
  }
  if(!id){
    Object.assign(form,{oppNo:'',quoteOwnerId:null,salesOwnerId:null,salesOwnerName:'',projectName:'',customerCode:'',customerName:'',contactName:'',contactPhone:'',workOrderNo:'',lines:[]})
    opportunityBasis.value=null
    markClean()
    return
  }
  const entry = oppOptions.value.find(item => Number(item.oppId) === Number(id))
  if (isNew.value && entry?.existingQuoteRef) {
    form.opportunityId = oppOptions.value.find(item => item.opp_no === form.oppNo)?.oppId ?? null
    const current = Mock.getQuote(entry.existingQuoteRef).data
    const suffix = current?.status === 'DRAFT' && !current.restoredFromRevision ? '' : '/preview'
    markClean()
    await router.replace('/quote/' + entry.existingQuoteRef + suffix)
    return
  }
  const r=Mock.getOpportunityQuotePrefill(Number(id))
  if(r.code!==200){
    // 助理代录保留最小目录例外，不借绑定读取越界商机详情。
    const minimal=oppOptions.value.find(o=>Number(o.oppId)===Number(id))
    if(r.code!==403||!minimal){form.opportunityId=previousId;return ElMessage.error(r.msg)}
    if (isNew.value){form.opportunityId=previousId;return ElMessage.warning('请先取得经办此商机的权限')}
    form.oppNo=minimal.opp_no;form.salesOwnerId=minimal.ownerId||null;form.salesOwnerName=minimal.ownerName||'-';return
  }
  const p=r.data
  if (isNew.value && (!p.managed || ![600,1300].includes(Number(p.taxRateBp)))) {
    form.opportunityId=previousId
    return ElMessage.warning('请先在商机补齐服务主体和 6% 或 13% 税率')
  }
  if (p.quoteType && form.quoteType !== p.quoteType) applyType(p.quoteType)
  setOpportunityFields(p)
  if (p.managed) {
    const preferred = route.query.origin==='opportunity' ? Number(route.query.quoteOwnerId) : p.businessOwnerId || Mock.crmMe().data.userId
    form.quoteOwnerId = quoteOwners.value.some(person=>person.userId===preferred) ? preferred : null
    form.lines = []
    form.workOrderNo = ''
  }
  form.oppNo=p.oppNo;form.salesOwnerId=p.salesOwnerId;form.salesOwnerName=p.salesOwnerName
  form.projectName=p.projectName;form.customerCode=p.customerCode;form.customerName=p.customerName
  form.contactName=p.contactName;form.contactPhone=p.contactPhone
  if(p.customerCode){const customer={customerCode:p.customerCode,customerName:p.customerName,contactName:p.contactName,contactPhone:p.contactPhone};custCache.set(p.customerCode,customer);if(!custOptions.value.some(c=>c.customerCode===p.customerCode))custOptions.value.push(customer)}
  if (p.managed) balanceRows()
  else if (!form.lines.length || (form.lines.length === 1 && !form.lines[0].modelCode)) {
    form.lines = (p.products || []).map(item => ({
      ...newLine(), modelCode:item.model, quantity:item.quantity,
      taxPercent:p.taxRateBp == null ? 6 : p.taxRateBp/100,
    }))
    if (!form.lines.length) addLine()
  }
  markClean()
}
function toggleMore(row){row.expanded=!row.expanded}

/* ---------- 明细行 ---------- */
const defaultLineType = () => (form.quoteType === 'REPAIR' ? 'REPAIR_ITEM' : (enums.value.levels[0]?.lineTypes?.[0] || 'MAINT_SERVICE'))

function newLine() {
  const repair = form.quoteType === 'REPAIR'
  return {
    uid: nextUid(),
    lineType: defaultLineType(),
    modelCode: '',
    serviceYears: repair ? null : defaultServiceYears.value,
    /* 档位给个默认值：STANDARD 是基础档，多半人就用它；留空会让人以为忘了选 */
    levelCode: repair ? '' : (enums.value.levels[0]?.code || ''),
    repairCode: '', workOrderNo:'',
    quantity: 1,
    coefficient: defaultCoefficient.value, taxPercent:6,
    discountReason: '',
    remark: '', serialNo:'', expanded:false,
  }
}

function addLine() {
  form.lines.push(newLine())
}

function applyBatchCoef() {
  const value = Number(batchCoef.value)
  if (!Number.isFinite(value) || value < 10 || value > 200) return ElMessage.error('折扣率须在 10%–200% 之间')
  form.lines.forEach((line) => { line.coefficient = value })
  ElMessage.success(`已将折扣率填充为 ${value}%`)
}

async function removeLine(row) {
  if (ro.value || (managed.value && !quantityErrors.value.has(row.modelCode))) return
  try {
    await ElMessageBox.confirm('确认删除这条报价明细？', '删除报价明细', { type: 'warning', confirmButtonText: '确认删除', confirmButtonClass: 'el-button--danger', cancelButtonText: '取消' })
    if (ro.value || (managed.value && !quantityErrors.value.has(row.modelCode))) return
    form.lines=form.lines.filter(line=>line.uid!==row.uid)
    balanceRows()
  } catch {}
}

async function clearOverflow() {
  const changes = overflowCleanup.value
  if (!changes.size) return
  const details = form.lines.flatMap((row, index) => {
    if (!changes.has(row.uid)) return []
    const quantity = changes.get(row.uid)
    return [h('li', `第 ${index + 1} 行 · ${row.modelCode} · ${quantity==null ? `删除 ${row.quantity} 台` : `${row.quantity} 台 → ${quantity} 台`}`)]
  })
  const hasRemovals = [...changes.values()].includes(null)
  try {
    await ElMessageBox.confirm(
      h('div', [h('p', hasRemovals ? '确认清理以下明细？不足的数量将自动补为待填写明细。' : '确认将以下明细调整到商机数量上限？'), h('ul', details)]),
      '清理超量明细',
      {type:'warning', confirmButtonText:hasRemovals ? '确认清理' : '确认调整', confirmButtonClass:'el-button--danger', cancelButtonText:'取消'},
    )
  } catch { return }
  const current = overflowCleanup.value
  if (current.size !== changes.size || [...changes].some(([uid, value]) => current.get(uid) !== value)) return
  form.lines = form.lines.filter(row => changes.get(row.uid) !== null)
  for (const row of form.lines) {
    if (changes.has(row.uid)) row.quantity = changes.get(row.uid)
  }
  pendingSync.value = pendingSync.value && form.lines.some(row => !requestedQuantities.value.has(row.modelCode) && hasLineContent(row))
  balanceRows()
}

/* 行「齐没齐」：没齐的行不发去算价（后端会按行号报错，一个空行就让整单算不出钱）。
   这不是业务校验，只是为了不在用户还没选型号时就弹「第 1 行必须给 modelCode」。 */
const isRowReady = (row) => (form.quoteType === 'REPAIR'
  ? !!row.repairCode
  : quoteLineReady(row,form.quoteType) && !!bandForYears(row.serviceYears))

const toPayloadLine = (row) => {
  const base = {
    lineType:form.quoteType==='REPAIR'?'REPAIR_ITEM':(enums.value.levels.find(level=>level.code===row.levelCode)?.lineTypes?.[0] || row.lineType || defaultLineType()),
    quantity: row.quantity,
    coefficient: row.coefficient, taxRateBp:row.taxPercent==null?null:Math.round(Number(row.taxPercent)*100),
    discountReason: row.discountReason || '',
    remark: row.remark,
  }
  if (form.quoteType === 'REPAIR') return { ...base, modelCode:row.modelCode, serialNo:row.serialNo, repairCode:row.repairCode, ...(managed.value && {workOrderNo:row.workOrderNo}) }
  return { ...base, modelCode: row.modelCode, serviceYears: row.serviceYears, levelCode: row.levelCode }
}

const pricedOf = (row) => pricedMap.value[row.uid] || {}
const lineRowClass = ({ row }) => (row.uid === errorUid.value ? 'row--error' : '')

/* ---------- 实时算价：debounce 300ms ---------- */
let priceTimer = null
let priceSeq = 0

function schedulePrice() {
  if (priceTimer) clearTimeout(priceTimer)
  priceTimer = setTimeout(runPrice, 300)
}

function runPrice() {
  if(frozenQuote.value && (status.value!=='DRAFT' || form.isHistorical || frozenQuote.value.restoredFromRevision || approvalLocked.value || (frozenQuote.value.approval?.canIssue && !hasUnsavedChanges.value))){
    const snapshot=frozenQuote.value;pricedMap.value=Object.fromEntries(form.lines.map((row,index)=>[row.uid,snapshot.lines[index]||{}]));summary.value={...snapshot};internalMargin.value=snapshot.internalMargin || null;priceError.value='';stale.value=false;return
  }
  const sent = form.lines.flatMap((row, index) => isRowReady(row) ? [{ row, lineNo: index + 1 }] : [])
  const seq = ++priceSeq
  let r
  try {
    r = Mock.priceQuoteLines({
      quoteType: form.quoteType,
      taxRateBp: form.taxRateBp,
      lines: sent.map(({ row, lineNo }) => ({ ...toPayloadLine(row), lineNo })),
    })
  } catch (e) {
    /* 接口没上线是开发期问题，不该让整页白屏：退化成行内提示，其余功能照常 */
    priceError.value = `算价服务不可用：${e && e.message ? e.message : e}`
    stale.value = true
    return
  }
  if (seq !== priceSeq) return

  if (r.code !== 200) {
    /* 行内一条就够，不弹 toast：用户正在连续改行，弹窗会糊满屏 */
    priceError.value = r.msg
    pricedMap.value = {}
    stale.value = true
    const bad = r.lineNo ? form.lines[Number(r.lineNo) - 1] : null
    errorUid.value = bad ? bad.uid : ''
    if(bad&&!bad.hadPriceError){bad.expanded=true;bad.hadPriceError=true}
    return
  }
  priceError.value = ''
  form.lines.forEach(row=>{row.hadPriceError=false})
  errorUid.value = ''
  stale.value = false
  const data = r.data || {}
  const map = {}
  ;(data.lines || []).forEach((l, i) => {
    const row = sent[i]?.row
    if (row) map[row.uid] = l
  })
  pricedMap.value = map
  summary.value = data.summary || {}
  internalMargin.value = data.internalMargin || null
  priceNotice.value = data.priceNotice || ''
}

/* 明细结构变化（增删行）要立刻重算；字段变化走 debounce */
watch(() => form.lines.length, () => schedulePrice())
watch(
  () => form.lines.map((l) => [l.lineType, l.modelCode, l.serviceYears, l.levelCode, l.repairCode, l.quantity, l.coefficient, l.taxPercent, l.discountReason].join('|')).join('~'),
  () => schedulePrice()
)
watch(() => form.taxRateBp, () => schedulePrice())

/* ---------- 类型切换：会清空明细，先确认 ---------- */
/* el-select 的 @change 是在 v-model 已经改成新值之后才触发的 ——
   所以「上一个值」不能从 form.quoteType 取（那时候它已经是新值了，回滚等于没回滚）。
   单独记一个「已确认生效的类型」，取消时回滚到它。 */
const settledType = ref('MAINT')

function onTypeChange(next) {
  if (!form.lines.length) {
    applyType(next)
    return
  }
  ElMessageBox.confirm('切换报价类型会清空现有明细行，是否继续？', '切换报价类型', {
    type: 'warning',
    confirmButtonClass: 'el-button--danger', confirmButtonText: '继续切换',
    cancelButtonText: '取消',
  })
    .then(() => applyType(next))
    .catch(() => {
      form.quoteType = settledType.value
    })
}

function applyType(next) {
  form.quoteType = next
  if(form.validFrom)form.validTo=addDays(form.validFrom,defaultValidDays())
  settledType.value = next
  if(next!=='REPAIR')form.workOrderNo=''
  form.lines = [newLine()]
  pricedMap.value = {}
  priceError.value = ''
  schedulePrice()
}

/* ---------- 校验 ---------- */
const rules = {
  opportunityId:[{required:true,message:'请选择正式商机',trigger:'change'}],
  quoteOwnerId:[{validator:(_rule,value,callback)=>{
    if (!managed.value || quoteOwners.value.some(person=>person.userId===value)) return callback()
    callback(new Error('请选择报价负责人'))
  },trigger:'change'}],
  workOrderNo:[{validator:(_rule,value,cb)=>{const row=workOrderCache.get(value);return row?.customerCode&&form.customerCode&&row.customerCode!==form.customerCode?cb(new Error('工单客户与报价客户不一致')):cb()},trigger:'change'}],
  projectName:[{required:true,message:'请填写项目名称',trigger:'blur'}],
  contactPhone:[{validator:(_rule,value,cb)=>!value || /^[0-9-]{7,20}$/.test(value)?cb():cb(new Error('电话须为 7–20 位数字或横线')),trigger:'blur'}],
  validTo:[{validator:(_rule,_value,cb)=>{
    if(!form.validFrom || !form.validTo)return cb(new Error('请选择报价的开始日期和结束日期'))
    return form.validTo < form.validFrom ? cb(new Error('报价结束日期不能早于开始日期')) : cb()
  },trigger:'change'}],
  quoteType: [{ required: true, message: '请选择报价类型', trigger: 'change' }],
  customerName: [
    {
      validator: (_rule, value, cb) => {
        /* 有档案就不看手输名（后端以档案名为准）；没有档案则名称必填 ≥2 字 */
        if (form.customerCode) return cb()
        if (String(value || '').trim().length < 2) return cb(new Error('客户名称必填（至少 2 个字），也可从客户档案选择'))
        return cb()
      },
      trigger: 'blur',
    },
  ],
  taxRateBp: [
    {
      validator: (_rule, value, cb) => {
        const v = Number(value)
        if (!Number.isInteger(v) || v < 0 || v > 10000) return cb(new Error('税率必须是 0–100% 之间'))
        return cb()
      },
      trigger: 'change',
    },
  ],
}

/* 有效期控件 ⇄ 单据字段：控件收一个数组，单据存起止两个字段（后端契约是 validFrom/validTo） */
const validRange = computed({
  get: () => (form.validFrom && form.validTo ? [form.validFrom, form.validTo] : []),
  set: (v) => {
    form.validFrom = (v && v[0]) || ''
    form.validTo = (v && v[1]) || ''
  },
})

/* ---------- 载入 ---------- */
function loadEnums() {
  const r = Mock.quoteEnums()
  if (r.code !== 200) {
    loadError.value = { code: r.code, msg: r.msg }
    return ElMessage.error(r.msg)
  }
  const d = r.data || {}
  enums.value = {
    quoteTypes: d.quoteTypes || [],
    lineTypes: d.lineTypes || [],
    levels: d.levels || [],
    lineTypeLevels: d.lineTypeLevels || null,
    quoteTypeLineTypes: d.quoteTypeLineTypes || null,
    models: d.models || [],
    repairCodes: d.repairCodes || [],
    statuses: d.statuses || [],
    rateAxis: d.rateAxis || null,
    caliber: d.caliber || null,
    policy:d.policy || null,
    companies: d.companies || { list: [], defaultId: '' },
  }
  if (!form.companyId) form.companyId = d.companies?.defaultId || ''
  /* 税率默认值只能来自后端 caliber，页面写死 600 就是第二个事实来源 */
  form.taxRateBp = Number((d.caliber && d.caliber.defaultTaxRateBp) || 600)
}

/** 重新读一次单据：保存/发出之后必须走这里。
 *  原因：router-view 的 key 是 path，同一张单保存前后 path 不变，组件不会重建，
 *  不主动同步就会出现「发出成功但页面还显示可编辑」和「第二次保存撞乐观锁」。 */
function loadQuote(quoteNo) {
  const no = String(quoteNo || route.params.id || '')
  const r = Mock.getQuote(no)
  if (r.code !== 200) {
    /* 记 code：403 是权限（不在数据范围），其它是「没了 / 已删」，页面要分开渲染 */
    loadError.value = { code: r.code, msg: r.msg }
    return ElMessage.error(r.msg)
  }
  loadError.value = null
  fillForm(r.data || {})
  markClean()
  runPrice()
}

function showQuoteMutationError(result) {
  if (result.existingQuoteRef) {
    ElMessage.info(result.msg)
    oppOptions.value = Mock.listQuoteOpportunities().rows || []
    return
  }
  if (result.bizCode === 'Q-4002' || result.bizCode === 'Q-4003') {
    form.customerCode = ''
    custOptions.value = []
    return ElMessage.warning(`${result.msg}；请重新选择有效客户，客户名称快照已保留。`)
  }
  if (result.bizCode === 'Q-4004' || result.bizCode === 'Q-4005') {
    if (form.quoteNo) loadQuote(form.revisionRef || form.quoteNo)
    return ElMessage.warning(`${result.msg}；已刷新报价单状态。`)
  }
  if(result.lineNo){errorUid.value=form.lines[Number(result.lineNo)-1]?.uid || '';priceError.value=result.msg}
  return ElMessage.error(result.msg)
}

function fillForm(q) {
  issueRows.clear()
  frozenQuote.value=q
  form.revisionNo=q.revisionNo||1;form.revisionRef=q.revisionRef||q.quoteNo;form.isHistorical=!!q.isHistorical
  form.quoteNo = q.quoteNo
  form.quoteType = q.quoteType
  form.companyId = q.companyId || q.companySnapshot?.id || enums.value.companies?.defaultId || ''
  settledType.value = q.quoteType
  form.customerCode = q.customerCode || ''
  form.projectName = q.projectName || ''
  if(q.workOrderNo)workOrderCache.set(q.workOrderNo,q.workOrderSnapshot||{workOrderNo:q.workOrderNo})
  form.workOrderNo = q.workOrderNo || ''
  form.customerName = q.customerName || ''
  form.opportunityId = q.opportunityId || null
  form.salesOwnerId=q.salesOwnerId||null;form.salesOwnerName=q.salesOwnerName||''
  form.oppNo = q.oppNo || ''
  if(q.opportunityId&&!oppOptions.value.some(opp=>Number(opp.oppId)===Number(q.opportunityId)))oppOptions.value.push({oppId:q.opportunityId,opp_no:q.oppNo||'',opp_name:q.opportunitySnapshot?.opportunityName||q.projectName||'已绑定商机'})
  form.contactName = q.contactName || ''
  form.contactPhone = q.contactPhone || ''
  form.validFrom = q.validFrom || todayStr()
  form.validTo = q.validTo || (defaultValidDays() ? addDays(form.validFrom, defaultValidDays()) : '')
  form.taxRateBp = Number(q.taxRateBp ?? 600)
  form.remark = q.remark || ''
  status.value = q.status
  rowVersion.value = q.rowVersion
  form.lines = (q.lines || []).map((l) => ({
    uid: nextUid(),
    lineType: l.lineType,
    modelCode: l.modelCode || '',
    serviceYears: l.serviceYears == null
      ? (q.quoteType==='MAINT' && q.status==='DRAFT' && !q.isHistorical && !q.restoredFromRevision ? defaultServiceYears.value : null)
      : Number(l.serviceYears),
    levelCode: l.levelCode || '',
    repairCode: l.repairCode || '',workOrderNo:l.workOrderNo || '',
    quantity: l.quantity,
    coefficient: Number(l.coefficient || 100), taxPercent:Number(l.taxRateBp ?? q.taxRateBp ?? 600)/100,
    discountReason: l.discountReason || '',
    remark: l.remark || '', serialNo:l.serialNo || '', expanded:false,
  }))
  form.quoteOwnerId=q.quoteOwnerId ?? null
  pendingSync.value=false
  opportunityBasis.value=null
  if (q.opportunityId && q.status==='DRAFT' && !q.isHistorical && !q.restoredFromRevision) {
    const data=Mock.getOpportunityQuotePrefill(q.opportunityId).data
    if(data?.managed){
      setOpportunityFields(data)
      form.lines.forEach(row=>row.taxPercent=form.taxRateBp/100)
      const expected=new Set(data.products.map(item=>item.model))
      const removed=form.lines.filter(row=>!expected.has(row.modelCode))
      pendingSync.value=removed.some(hasLineContent)
      balanceRows(!pendingSync.value)
    }
  }
  /* 老单据的客户若不在当前选项里，补一条占位选项，否则下拉显示成空编码 */
  if (form.customerCode) {
    custCache.set(form.customerCode, {
      customerCode: form.customerCode,
      customerName: form.customerName,
      projectName: form.projectName, workOrderNo: form.workOrderNo,
    contactName: form.contactName,
      contactPhone: form.contactPhone,
    })
    custOptions.value = [{ customerCode: form.customerCode, customerName: form.customerName }]
  }
}

/** 新建态：从商机进来时带出商机号与客户，其余留空 */
async function applyQueryPrefill() {
  const type=String(route.query.type || route.query.quoteType || '')
  if(enums.value.quoteTypes.some(t=>t.value===type))applyType(type)
  const oppId = route.query.opportunityId
  if (!oppId) {
    if (route.query.customerName) form.customerName = String(route.query.customerName)
    if (route.query.customerCode) {
      form.customerCode = String(route.query.customerCode)
      onCustomerPick(form.customerCode)
    }
    return
  }
  const prefill=Mock.getOpportunityQuotePrefill(Number(oppId))
  if(!type&&prefill.code===200&&prefill.data.quoteType)applyType(prefill.data.quoteType)
  form.opportunityId=Number(oppId)
  await onOpportunityPick(Number(oppId))
}

/* ---------- 保存 / 发出 / 删除 ---------- */
/**
 * 组装 saveQuote 的入参。
 *
 * ★★ `rowVersion` 那两行**不能删**：更新（有 quoteNo）时后端要求必带版本号，
 *    缺了直接 500 Q-1004「更新必须携带 rowVersion」。版本号由 getQuote 给，
 *    且每次保存成功后要重新取（见 loadQuote 的注释），否则下次保存就是旧号、撞乐观锁 Q-2002。
 *    重构这个函数时「顺手删掉一行」是最容易犯的错。
 *
 * 金额类字段一律不传：后端按明细重算，传了也不认（页面显示的钱与落库的钱同源）。
 */
function buildPayload() {
  const payload = {
    quoteType: form.quoteType,
    enforceOpportunityBasis:true,
    ...(managed.value && {quoteOwnerId:form.quoteOwnerId}),
    companyId: form.companyId,
    taxRateBp: form.taxRateBp,
    validFrom: form.validFrom,
    validTo: form.validTo,
    projectName: form.projectName, workOrderNo: form.workOrderNo,
    contactName: form.contactName,
    contactPhone: form.contactPhone,
    remark: form.remark,
    /* 客户：有编码传编码（后端以档案为准），没有编码只传名称 */
    customerName: form.customerName,
    lines: form.lines.map(toPayloadLine),
  }
  if (form.customerCode) payload.customerCode = form.customerCode
  if (form.quoteNo) {
    payload.quoteNo = form.revisionRef || form.quoteNo
    /* 乐观锁：不带 → Q-1004；带旧号 → Q-2002。见函数头注释，别删 */
    if (rowVersion.value != null) payload.rowVersion = rowVersion.value
  }
  payload.opportunityId = form.opportunityId || null
  return payload
}

const cleanState=ref(null)
function editState(){const payload=buildPayload();delete payload.quoteNo;delete payload.rowVersion;return JSON.stringify(payload)}
function markClean(){cleanState.value=editState()}
const hasUnsavedChanges=computed(()=>editable.value&&cleanState.value!==null&&cleanState.value!==editState())
function warnBeforeUnload(event){if(!hasUnsavedChanges.value)return;event.preventDefault();event.returnValue=''}
watch(hasUnsavedChanges,value=>{window[value?'addEventListener':'removeEventListener']('beforeunload',warnBeforeUnload)},{flush:'sync'})
const confirmLeave=createUnsavedLeaveGuard({
 isDirty:()=>hasUnsavedChanges.value,
 confirm:()=>ElMessageBox.confirm('当前报价有未保存的修改。','未保存的修改',{confirmButtonText:'保存并离开',cancelButtonText:'放弃修改',distinguishCancelAndClose:true,type:'warning',cancelButtonClass:'el-button--danger is-plain'}),
 save:async()=>{
  if(!await validateAll())return false
  saving.value=true
  try{
   const result=Mock.saveQuote(buildPayload())
   if(result.code!==200){showQuoteMutationError(result);return false}
   loadQuote(result.data.revisionRef||result.data.quoteNo)
   ElMessage.success(result.msg);return true
  }finally{saving.value=false}
 }
})
onBeforeRouteLeave(confirmLeave)
onBeforeRouteUpdate(confirmLeave)
onBeforeUnmount(()=>{window.removeEventListener('beforeunload',warnBeforeUnload);if(priceTimer)clearTimeout(priceTimer)})

async function validateAll() {
  if (pendingSync.value) { ElMessage.warning('请先同步商机明细');return false }
  if (form.quoteType==='MAINT') {
    const invalidYear = form.lines.findIndex(row => !bandForYears(row.serviceYears))
    if (invalidYear >= 0) {
      ElMessage.warning(`第 ${invalidYear + 1} 行使用年限不在配置区间内`)
      return false
    }
  }
  if (!formRef.value) return true
  try {
    await formRef.value.validate()
    return true
  } catch (e) {
    return false
  }
}

async function doSaveDraft() {
  if (!(await validateAll())) return
  saving.value = true
  const r = Mock.saveQuote(buildPayload())
  saving.value = false
  if (r.code !== 200) return showQuoteMutationError(r)
  markClean()
  ElMessage.success(r.msg)
  if (isNew.value) {
    /* 新建成功后切到该单的编辑地址：不切的话再点一次保存会又建一张新单。
       路径变化 → 组件重建 → 从服务端读到刚存的结果 */
    router.replace(`/quote/${r.data.revisionRef || r.data.quoteNo}`)
  } else {
    /* 同一路径不会重建：手动重载，否则 rowVersion 停在旧值，下次保存会被乐观锁拦下 */
    loadQuote(r.data.revisionRef || r.data.quoteNo)
  }
}

async function doSubmitApproval() {
  if (!await validateAll()) return
  issueRows.clear()
  issuing.value = true
  try {
    if (!await confirmQuoteApprovalRecipient()) return
    let quote = frozenQuote.value
    if (isNew.value || hasUnsavedChanges.value) {
      const saved = Mock.saveQuote(buildPayload())
      if (saved.code !== 200) return showQuoteMutationError(saved)
      quote = saved.data
      markClean()
    }
    const result = Mock.submitQuoteApproval(quote.revisionRef, { rowVersion: quote.rowVersion })
    afterApproval(result.code === 200 ? result.data : quote)
    if (result.code !== 200) {
      if (result.issues?.length) return showIssueErrors(result.issues, '无法提交审批')
      return showQuoteMutationError(result)
    }
    ElMessage.success('已提交审批')
  } finally {
    issuing.value = false
  }
}

function afterApproval(quote) {
  if (!isNew.value && Mock.getQuote(quote.revisionRef).code===403) {
    return router.replace({path:'/workbench',query:{tab:'approvals',scope:'handled',quote:quote.revisionRef}})
  }
  if (isNew.value) router.replace(`/quote/${quote.revisionRef}`)
  else loadQuote(quote.revisionRef)
}

async function doIssue() {
  if (hasUnsavedChanges.value) return
  const ref = form.revisionRef || form.quoteNo
  const version = rowVersion.value
  const validation = Mock.validateQuoteIssue(ref)
  if (validation.code !== 200) return showIssueErrors(validation.issues || [{msg:validation.msg}])
  try {
    await ElMessageBox.confirm('发出后本版内容和金额冻结。确认发出？', '发出报价', {
      type: 'warning', confirmButtonText: '确认发出', cancelButtonText: '取消',
    })
  } catch {
    return
  }
  if (hasUnsavedChanges.value) return
  issuing.value = true
  const result = Mock.issueQuote(ref, { rowVersion: version })
  issuing.value = false
  if (result.code !== 200) return showQuoteMutationError(result)
  ElMessage.success(result.msg)
  loadQuote(ref)
}

function showIssueErrors(problems, title = '报价未发出') {
  for (const problem of problems) {
    const row = form.lines[problem.lineNo - 1]
    if (!row) continue
    issueRows.set(row.uid,[...(issueRows.get(row.uid) || []),problem])
    if (problem.field==='discountReason') row.expanded=true
  }
  return showQuoteIssueProblems(problems, title)
}

function doDelete() {
  ElMessageBox.confirm(
    `删除后这张报价单不再出现在列表里。确认删除 ${form.quoteNo}？`,
    '删除报价单',
    { type: 'warning', confirmButtonClass: 'el-button--danger', confirmButtonText: '确认删除', cancelButtonText: '取消' }
  )
    .then(() => {
      const r = Mock.deleteQuote(form.revisionRef || form.quoteNo)
      if (r.code !== 200) return showQuoteMutationError(r)
      markClean()
      ElMessage.success(r.msg)
      router.push('/quotes')
    })
    .catch(() => {})
}

function goPreview() {
  router.push(`/quote/${form.revisionRef || form.quoteNo}/preview`)
}

function goBack() {
  router.push('/quotes')
}

onMounted(async () => {
  loadEnums()
  oppOptions.value = (can('quote.create')||can('quote.edit')) ? (Mock.listQuoteOpportunities().rows || []) : []
  if (isNew.value) {
    form.validFrom = todayStr()
    form.validTo = defaultValidDays() ? addDays(form.validFrom, defaultValidDays()) : ''
    await applyQueryPrefill()
    if (!isNew.value) return
    if (route.query.copyFrom) {
      const source=Mock.getQuote(String(route.query.copyFrom));
      if(source.code===200){fillForm(source.data);form.quoteNo='';form.revisionRef='';form.revisionNo=1;form.isHistorical=false;form.opportunityId=null;form.oppNo='';form.salesOwnerId=null;form.salesOwnerName='';status.value='DRAFT';rowVersion.value=null;form.validFrom=todayStr();form.validTo=addDays(form.validFrom,defaultValidDays());}
      else loadError.value={code:source.code,msg:source.msg}
    }
    searchCustomers('')
    /* 新建页一进来就算一次：合计区显示 ¥0.00 也是后端返回的（不靠前端拼 0） */
    if(form.quoteType==='REPAIR')searchWorkOrders('')
    runPrice()
  } else {
    loadQuote()
  }
  await nextTick()
  markClean()
})
</script>


<style scoped>
.quote-editor .page-head h2{margin:0;font-size:26px}.quote-editor .page-head p{margin:5px 0 0;color:var(--c-muted);font-size:13px}.editor-actions,.batch-coef{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.editor-actions :deep(.el-button+.el-button){margin-left:0}.mb16{margin-bottom:16px}.quote-basic{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 20px}.quote-basic .span-two{grid-column:span 2}.quote-basic :deep(.el-form-item__label){font-size:12px;color:var(--c-muted)}.quote-basic :deep(.el-select){width:100%}.field-hint{font-size:11px;color:var(--c-muted);line-height:1.5;margin-top:5px;width:100%}.validity{display:flex;align-items:center;gap:8px;width:100%}.validity :deep(.el-date-editor){width:140px;flex:1;min-width:0}.card-head{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap}.quote-line-table{table-layout:fixed;width:100%;border-collapse:collapse;font-size:12px}.quote-line-table th{font-weight:500;color:var(--c-muted);background:var(--c-fill-2);font-size:11px;text-align:left}.quote-line-table td,.quote-line-table th{padding:10px 6px;border-bottom:1px solid var(--c-line);vertical-align:top}.quote-line-table :deep(.el-input-number),.quote-line-table :deep(.el-select),.quote-line-table :deep(.el-cascader){width:100%}.quote-line-table .num{text-align:right}.quote-line-table .row--error>td{box-shadow:inset 0 -1px var(--el-color-danger);background:var(--el-color-danger-light-9)}.quote-line-table td .el-button+.el-button{margin-left:6px}.apply-rate{overflow-wrap:anywhere}.lines-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:14px;font-size:12px}.more-fields{display:grid;grid-template-columns:1fr 1fr;gap:20px}.more-fields label{display:block;margin-bottom:6px;color:var(--c-muted)}.line-more{background:var(--c-fill-2)}.required{color:var(--el-color-danger)}.invalid-input :deep(.el-input__wrapper){box-shadow:0 0 0 1px var(--el-color-danger) inset}.quote-summary{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}.quote-summary span{display:block;font-size:12px;color:var(--c-muted);margin-bottom:10px}.quote-summary b{font-size:20px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.summary-total b{color:var(--c-primary)}.summary-foot>.field-hint{flex:1;width:auto}.summary-foot>.editor-actions{flex:none}.summary-foot{display:flex;justify-content:space-between;align-items:center;gap:20px;margin-top:20px;padding-top:16px;border-top:1px solid var(--c-line)}.line-empty{text-align:center;padding:24px;color:var(--c-muted)}.quote-lines-scroll{overflow-x:auto}.is-stale{opacity:.55}
@media(max-width:900px){.quote-summary{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media(max-width:760px){.quote-line-table{min-width:700px}}
@media(max-width:600px){.quote-basic{grid-template-columns:1fr}.quote-basic .span-two{grid-column:auto}.quote-summary{grid-template-columns:repeat(2,minmax(0,1fr))}.summary-foot{flex-wrap:wrap}.more-fields{grid-template-columns:1fr}}
</style>
<style scoped>
.quote-basic .el-form-item { min-width:0; }
.quote-contact-row { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:0 20px; }
.quote-basic .quote-locked-input :deep(.el-input__wrapper) {
  background:var(--el-disabled-bg-color);
  box-shadow:0 0 0 1px var(--el-disabled-border-color) inset;
}
.quote-basic .quote-locked-input :deep(.el-input__inner) { color:var(--el-text-color-secondary); }
.validity { max-width:440px; }
.validity-default{font-size:11px;font-weight:400;color:var(--c-muted);margin-left:6px}.quote-summary{padding:2px 0}.quote-editor .editor-actions{flex:none}.more-fields label{font-size:12px}.quote-line-table th{white-space:normal}.quote-line-table td>.field-hint{overflow-wrap:anywhere}
</style>
<style scoped>
.work-order-option{line-height:1.4;padding:5px 0;display:flex;flex-direction:column;gap:3px}.work-order-option small{font-size:11px;color:var(--c-muted)}
</style>
<style>
.quote-work-order-dropdown .el-select-dropdown__item{height:auto;min-height:52px;line-height:1.4}.quote-work-order-dropdown .work-order-option>span{white-space:normal;overflow-wrap:anywhere}
</style>

<style scoped>
.opportunity-owner-row{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(110px,1fr);gap:12px}.opportunity-owner-row>.el-form-item{min-width:0}
@media(max-width:600px){.opportunity-owner-row{grid-template-columns:1fr}}
</style>

<style scoped>
.repair-line-table { min-width:830px; }
.repair-readonly-value { display:inline-flex; align-items:center; min-height:24px; overflow-wrap:anywhere; }
.repair-match-hint { color:var(--el-color-warning-dark-2); }
.repair-locked-field :deep(.el-input__wrapper) { background:var(--el-disabled-bg-color); }
.repair-locked-field :deep(.el-input__inner) { text-overflow:ellipsis; }
.line-quantity-input {
  box-sizing:border-box;
  width:100%;
  height:24px;
  padding:0 6px;
  appearance:textfield;
  text-align:center;
  font:inherit;
  font-variant-numeric:tabular-nums;
  color:var(--el-text-color-regular);
  background:var(--el-fill-color-blank);
  border:1px solid var(--el-border-color);
  border-radius:var(--el-border-radius-base);
}
.line-quantity-input::-webkit-inner-spin-button,.line-quantity-input::-webkit-outer-spin-button { appearance:none; margin:0; }
.line-quantity-input:focus { border-color:var(--el-color-primary); outline:0; }
.line-quantity-readonly { display:inline-flex; align-items:center; min-height:24px; font-variant-numeric:tabular-nums; }
.quote-line-table .line-action-cell { padding-inline:8px 14px; }
.line-actions { display:flex; align-items:center; gap:6px; min-height:26px; white-space:nowrap; }
.quote-line-table .line-actions .el-button.is-link { padding:0 3px; }
.quote-line-table td .line-actions .el-button + .el-button { margin-left:0; }
.line-actions .el-button--danger { color:var(--el-color-danger); }
.batch-coef { margin-inline-start:auto; justify-content:flex-end; }
.batch-coef .el-button + .el-button { margin-left:0; }
.year-field--invalid :deep(.step-group) { border-color:var(--el-color-danger); }
.year-field--invalid .field-hint { color:var(--el-color-danger); }
.line-tax-rate { display:inline-flex; align-items:center; min-height:24px; white-space:nowrap; font-variant-numeric:tabular-nums; }
.line-tax :deep(.el-input__wrapper) { padding-inline:4px; }
.invalid-input :deep(.el-select__wrapper) { box-shadow:0 0 0 1px var(--el-color-danger) inset; }
</style>
