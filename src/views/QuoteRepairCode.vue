<template>
  <div class="repair-page">
    <Teleport defer to="#quote-config-actions">
      <div class="head-acts"><el-button :icon="Refresh" circle aria-label="刷新维修报价代码" title="刷新维修报价代码" :loading="loading" @click="refreshData" /><el-button @click="exportCsv">导出当前结果</el-button><el-button v-if="canConfig" @click="importVisible = true">导入</el-button><el-button v-if="canConfig" @click="openTemporary">新增临时代码</el-button><el-button v-if="canConfig" type="primary" :icon="Plus" @click="openCreate">新增代码</el-button></div>
    </Teleport>
    <el-alert v-if="!canConfig" class="mb12" type="info" :closable="false" show-icon title="维修报价及成本由销售负责人或系统管理员维护。" />

    <el-card ref="repairCard" shadow="never" data-guide="repair-codes" class="repair-card">
      <div class="filters">
        <el-select v-model="seriesFilter" clearable placeholder="全部系列" style="width:140px"><el-option v-for="s in seriesOptions" :key="s" :label="s === 'ALL' ? '全型号通用' : s" :value="s" /></el-select>
        <el-select v-model="statusFilter" clearable placeholder="全部状态" style="width:140px"><el-option label="启用" value="ENABLED"/><el-option label="停用" value="DISABLED"/></el-select>
        <el-input v-model="keyword" clearable placeholder="代码 / 故障现象 / 适用型号 / 备注" style="width:260px" />
        <span class="muted result-count">共 {{ filteredRows.length }} 条</span>
      </div>
      <el-empty v-if="loadError" :description="loadError"><el-button @click="load">重试</el-button></el-empty>
      <el-table highlight-current-row row-key="repair_code" v-else v-loading="loading" :max-height="tableMaxHeight" :data="pagedRows" size="small" class="code-table">
        <el-table-column label="报价代码" min-width="172"><template #default="{row}"><el-button link type="primary" class="mono repair-code-link" @click="detail = row">{{ row.repair_code }}</el-button><el-tag v-if="row.temporary" size="small" type="warning" effect="plain">临时</el-tag><span v-if="row.demoValue" class="demo">演示值</span><div v-if="row.temporary && row.remark" class="table-sub repair-remark">{{ row.remark }}</div></template></el-table-column>
        <el-table-column label="适用范围" min-width="88" show-overflow-tooltip><template #default="{row}">{{ row.temporary ? '—' : row.scope === 'MODEL' ? row.model_code : '全型号通用' }}</template></el-table-column>
        <el-table-column label="故障现象" min-width="90" show-overflow-tooltip><template #default="{row}">{{ row.fault_symptom || '—' }}</template></el-table-column>
        <el-table-column label="维修时限（天）" width="92" align="center"><template #default="{row}">{{ row.work_days_min || row.work_days_max ? `${row.work_days_min || '—'}–${row.work_days_max || '—'}` : '—' }}</template></el-table-column>
        <el-table-column label="标准报价（元/次）" min-width="112" align="right"><template #default="{row}">{{ fenToYuanText(row.std_price_fen) }}</template></el-table-column>
        <el-table-column v-if="canViewCost" label="未税单位成本（元/次）" min-width="123" align="right" show-overflow-tooltip><template #default="{row}">{{ row.cost?.unitCostFen == null ? '—' : fenToYuanText(row.cost.unitCostFen) }}</template></el-table-column>
        <el-table-column label="生效时间" min-width="118" show-overflow-tooltip><template #default="{row}">{{ row.temporary ? '—' : row.effective_at || '—' }}</template></el-table-column>
        <el-table-column label="启用" width="72" align="center" class-name="switch-column"><template #default="{row}"><el-switch :model-value="row.status === 'ENABLED'" :disabled="!canConfig || !!switchingCode" :aria-label="`切换 ${row.repair_code} 启用状态`" @change="toggleRepair(row,$event)" /></template></el-table-column>
        <el-table-column v-if="canConfig" label="操作" width="172" fixed="right"><template #default="{row}"><div class="repair-row-actions">
          <el-button v-if="!row.temporary" link type="primary" :disabled="row.status === 'ENABLED'" @click="openEdit(row)">编辑</el-button>
          <el-button v-if="!row.temporary" link type="primary" @click="openCopy(row)">复制到型号</el-button>
          <el-button v-if="row.temporary && row.status === 'ENABLED'" link type="warning" @click="toggleRepair(row,false)">停用</el-button>
          <el-button v-if="row.temporary && row.status !== 'ENABLED'" link type="danger" @click="removeCode(row)">删除</el-button>
          <el-button v-if="canDelete && !row.temporary" link type="danger" :disabled="row.status === 'ENABLED'" @click="removeCode(row)">删除</el-button></div>
        </template></el-table-column>
        <template #empty><div v-if="!loading" class="empty">没有符合条件的维修报价代码。</div></template>
      </el-table>
      <el-pagination v-model:current-page="page" :page-size="10" :total="filteredRows.length" layout="total, prev, pager, next" class="table-pager" />
    </el-card>

    <el-dialog append-to-body :model-value="!!detail" title="维修报价代码详情" width="min(620px, 94vw)" @close="detail = null">
      <el-descriptions v-if="detail" border :column="1">
        <el-descriptions-item label="报价代码">{{ detail.repair_code }}</el-descriptions-item>
        <el-descriptions-item label="代码类型"><el-tag v-if="detail.temporary" size="small" type="warning" effect="plain">临时</el-tag><span v-else>常规</span></el-descriptions-item>
        <el-descriptions-item v-if="detail.temporary" label="备注">{{ detail.remark || '—' }}</el-descriptions-item>
        <el-descriptions-item v-if="!detail.temporary" label="适用范围">{{ detail.scope === 'MODEL' ? detail.model_code : '全型号通用' }}</el-descriptions-item>
        <el-descriptions-item label="故障现象">{{ detail.fault_symptom || '—' }}</el-descriptions-item>
        <el-descriptions-item label="维修时限">{{ detail.work_days_min && detail.work_days_max ? `${detail.work_days_min}–${detail.work_days_max} 天` : '—' }}</el-descriptions-item>
        <el-descriptions-item label="标准报价（元/次）">{{ fenToYuanText(detail.std_price_fen) }}</el-descriptions-item>
        <el-descriptions-item v-if="canViewCost" label="未税单位成本（元/次）">{{ fenToYuanText(detail.cost?.unitCostFen) }}</el-descriptions-item>
        <el-descriptions-item v-if="!detail.temporary" label="生效时间">{{ detail.effective_at || '—' }}</el-descriptions-item>
        <el-descriptions-item label="状态"><el-tag :type="detail.status === 'ENABLED' ? 'success' : 'info'">{{ detail.status === 'ENABLED' ? '启用' : '停用' }}</el-tag></el-descriptions-item>
      </el-descriptions>
      <template #footer><el-button @click="detail = null">关闭</el-button></template>
    </el-dialog>

    <el-dialog append-to-body v-model="dlg.visible" :title="dlg.title" width="min(680px, 94vw)">
      <el-form label-width="160px" :model="dlg">
        <el-form-item label="适用范围" required><el-radio-group v-model="dlg.scope" :disabled="dlg.editing"><el-radio value="ALL">全型号通用</el-radio><el-radio value="MODEL">指定型号</el-radio></el-radio-group></el-form-item>
        <el-form-item v-if="dlg.scope === 'MODEL'" label="型号" required :error="formErrors.modelCode"><el-select v-model="dlg.modelCode" filterable :disabled="dlg.editing" placeholder="选择型号" style="width:100%"><el-option v-for="m in enabledModels" :key="m.id" :label="`${m.model_code} · ${m.model_name}`" :value="m.model_code" /></el-select></el-form-item>
        <el-form-item v-if="!dlg.editing" label="代码预览" required><div class="code-preview">{{ generatedCode || '选择型号后自动生成' }}</div></el-form-item>
        <el-form-item v-else label="报价代码"><span class="mono">{{ dlg.repairCode }}</span></el-form-item>
        <el-form-item label="故障现象" required :error="formErrors.faultIds"><el-select v-model="dlg.faultIds" multiple filterable placeholder="选择故障现象" style="width:100%"><el-option v-for="fault in visibleFaults" :key="fault.id" :value="fault.id" :label="fault.name"/></el-select></el-form-item>
        <el-form-item label="维修时限" required :error="formErrors.workDays"><div class="range-input"><el-input-number v-model="dlg.workDaysMin" :min="1" :max="365" :precision="0" :controls="false"/><span>至</span><el-input-number v-model="dlg.workDaysMax" :min="1" :max="365" :precision="0" :controls="false"/><span>天</span></div></el-form-item>
        <el-form-item label="标准报价（元/次）" required :error="formErrors.priceYuan"><el-input-number v-model="dlg.priceYuan" :min="0.01" :precision="2" :controls="false" style="width:100%"/></el-form-item>
        <el-form-item label="未税单位成本（元/次）" required :error="formErrors.costYuan">
          <el-input-number v-model="dlg.costYuan" :min="0" :max="999999999.99" :precision="2" :controls="false" style="width:100%"/>
        </el-form-item>
        <el-form-item label="生效时间" :error="formErrors.effectiveAt"><el-date-picker v-model="dlg.effectiveAt" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" format="YYYY-MM-DD HH:mm" :disabled-date="beforeToday" style="width:100%" /></el-form-item>
        <el-alert v-if="dlg.editing" class="dialog-note" type="warning" :closable="false" show-icon title="保存会追加新版本，历史报价不变。" />
      </el-form>
      <template #footer><el-button @click="dlg.visible = false">取消</el-button><el-button type="primary" :loading="dlg.saving" @click="submit">{{ dlg.editing ? '保存新版本' : '新增代码' }}</el-button></template>
    </el-dialog>

    <el-dialog append-to-body v-model="tempVisible" title="新增临时代码" width="min(620px, 94vw)">
      <el-alert class="mb12" type="info" :closable="false" title="临时代码不进入常规编号序列，不保存版本历史；适用于 MES 已配置的罕见特例。" />
      <el-form label-width="150px" :model="temp">
        <el-form-item label="临时代码" required :error="tempErrors.repairCode"><el-input v-model="temp.repairCode" maxlength="40" placeholder="如 TMP-20261125-01" /></el-form-item>
        <el-form-item label="故障现象" required :error="tempErrors.faultIds"><el-select v-model="temp.faultIds" multiple filterable placeholder="选择故障现象" style="width:100%"><el-option v-for="fault in visibleFaults" :key="fault.id" :value="fault.id" :label="fault.name"/></el-select></el-form-item>
        <el-form-item label="维修时限" required :error="tempErrors.workDays"><div class="range-input"><el-input-number v-model="temp.workDaysMin" :min="1" :max="365" :precision="0" :controls="false"/><span>至</span><el-input-number v-model="temp.workDaysMax" :min="1" :max="365" :precision="0" :controls="false"/><span>天</span></div></el-form-item>
        <el-form-item label="标准报价（元/次）" required :error="tempErrors.priceYuan"><el-input-number v-model="temp.priceYuan" :min="0.01" :precision="2" :controls="false" style="width:100%"/></el-form-item>
        <el-form-item label="未税单位成本（元/次）" required :error="tempErrors.costYuan"><el-input-number v-model="temp.costYuan" :min="0" :max="999999999.99" :precision="2" :controls="false" style="width:100%" /></el-form-item>
        <el-form-item label="备注" required :error="tempErrors.remark"><el-input v-model="temp.remark" type="textarea" :rows="3" maxlength="200" show-word-limit placeholder="说明临时原因，至少 2 个字" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="tempVisible = false">取消</el-button><el-button type="primary" :loading="tempSaving" @click="submitTemporary">新增临时代码</el-button></template>
    </el-dialog>

    <el-dialog append-to-body v-model="copyVisible" title="复制到型号" width="520px">
      <div v-if="copyRow" class="copy-note">以 <b>{{ copyRow.repair_code }}</b>（{{ copyRow.fault_symptom }}）为模板，故障现象、时限与标准报价会一并复制。</div>
      <el-form label-width="90px"><el-form-item label="目标型号" required><el-select v-model="copyModel" filterable placeholder="选择目标型号" style="width:100%"><el-option v-for="m in copyTargets" :key="m.id" :label="`${m.model_code} · ${m.model_name}`" :value="m.model_code" /></el-select></el-form-item>
        <el-form-item label="维修时限" required :error="copyError"><div class="range-input"><el-input-number v-model="copyDays.min" :min="1" :max="365" :precision="0" :controls="false" /><span>至</span><el-input-number v-model="copyDays.max" :min="1" :max="365" :precision="0" :controls="false" /><span>天</span></div></el-form-item>
        <el-form-item label="未税单位成本（元/次）" required :error="copyCostError"><el-input-number v-model="copyCost" :min="0" :max="999999999.99" :precision="2" :controls="false" style="width:100%" /></el-form-item>
      </el-form>
      <template #footer><el-button @click="copyVisible = false">取消</el-button><el-button type="primary" :disabled="!copyModel" @click="copyToModel">生成并启用</el-button></template>
    </el-dialog>

    <el-dialog append-to-body v-model="importVisible" title="导入维修报价代码" width="min(720px, 94vw)">
      <el-steps :active="importStep" finish-status="success" align-center><el-step title="上传文件"/><el-step title="预检报告"/><el-step title="试运行差异"/></el-steps>
      <el-upload v-if="importStep === 0" drag action="#" :auto-upload="false" :limit="1" accept=".csv,.xlsx,.xls" :on-change="(f)=>importFile=f.name"><div class="el-upload__text">将文件拖到此处，或<em>点击选择</em></div><template #tip><div class="el-upload__tip">保持旧原型行为：只演示上传流程，不解析文件、不写入配置。</div></template></el-upload>
      <div v-else-if="importStep === 1" class="import-summary"><el-alert type="info" :closable="false" title="预检演示：新增 2 条、修改 1 条、无变化 3 条；未读取所选文件内容。"/><el-table highlight-current-row class="mt12" :data="[{kind:'新增',count:2},{kind:'修改',count:1},{kind:'无变化',count:3},{kind:'量级提醒',count:0},{kind:'错误',count:0}]" size="small"><el-table-column prop="kind" label="检查结果"/><el-table-column prop="count" label="行数" width="100"/></el-table></div>
      <el-alert v-else type="warning" :closable="false" title="试运行仅展示演示差异。完成不会新增或修改维修报价代码。" />
      <template #footer><el-button @click="importVisible=false">关闭</el-button><el-button v-if="importStep>0" @click="importStep--">上一步</el-button><el-button v-if="importStep<2" type="primary" :disabled="importStep===0&&!importFile" @click="importStep++">{{importStep===0?'开始预检':'试运行'}}</el-button><el-button v-else type="primary" @click="importVisible=false;importStep=0;importFile='';ElMessage.info('导入演示已结束；配置未修改。')">完成演示</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, onBeforeUnmount, nextTick, reactive, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh } from '@element-plus/icons-vue'
import {normalizeRepairFault} from '@/lib/quote/repair-catalog'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText, beijingTime } from '@/quote-display'
import { todayStr, dateToStr } from '@/date'
import { repairExportCsv } from '@/lib/quote/repair-export'

const role = (Mock.crmMe().data || {}).role
const canConfig = canCap(role, 'quote.config')
const canDelete = canCap(role, 'quote.repair.delete')
const canViewCost = canCap(role, 'quote.cost.view')
const rows = ref([]), models = ref([]), loading = ref(false), loadError = ref('')
const detail = ref(null)
const keyword = ref(''), seriesFilter = ref(''), statusFilter = ref(''), page = ref(1)
const repairCard = ref(null), tableMaxHeight = ref(400)
const copyVisible = ref(false), copyRow = ref(null), copyModel = ref(''), copyError = ref('')
const copyDays = reactive({ min: null, max: null })
const copyCost = ref(null), copyCostError = ref('')
const importVisible = ref(false), importStep = ref(0), importFile = ref('')
const formErrors = ref({})
const switchingCode = ref('')
const dlg = reactive({ costYuan:null, costVersion:null, visible:false, saving:false, editing:false, title:'新增维修报价代码', repairCode:'', faultIds:[], priceYuan:1000,
  effectiveAt:'', scope:'ALL', modelCode:'', workDaysMin:null, workDaysMax:null })
const tempVisible = ref(false), tempSaving = ref(false), tempErrors = ref({})
const temp = reactive({ repairCode:'', faultIds:[], workDaysMin:null, workDaysMax:null, priceYuan:1000, costYuan:null, remark:'' })
const priceNotAboveCost = computed(() => Number.isFinite(dlg.priceYuan) && Number.isFinite(dlg.costYuan)
  && Math.round(dlg.priceYuan * 100) <= Math.round(dlg.costYuan * 100))
const tempPriceNotAboveCost = computed(() => Number.isFinite(temp.priceYuan) && Number.isFinite(temp.costYuan)
  && Math.round(temp.priceYuan * 100) <= Math.round(temp.costYuan * 100))
const enabledModels = computed(() => models.value.filter(m => m.status === 'ENABLED'))
const copyTargets = computed(() => enabledModels.value.filter(m => copyRow.value?.scope !== 'MODEL' || m.model_code !== copyRow.value.model_code))
const seriesOptions = computed(() => [...new Set(rows.value.map(row => row.series_code).filter(Boolean))].sort())
const filteredRows = computed(() => {
  const key = keyword.value.trim().toLowerCase()
  return rows.value.filter(row => (!seriesFilter.value || row.series_code === seriesFilter.value)
    && (!statusFilter.value || row.status === statusFilter.value)
    && (!key || `${row.repair_code} ${row.fault_symptom} ${row.model_code || ''} ${row.remark || ''}`.toLowerCase().includes(key)))
})
const pagedRows = computed(() => filteredRows.value.slice((page.value - 1) * 10, page.value * 10))
watch([keyword, seriesFilter, statusFilter], () => { page.value = 1; nextTick(sizeTable) })
const faultOptions=ref([]), retainedFaultIds=ref([])
const visibleFaults=computed(() => faultOptions.value.filter(fault => fault.status==='ENABLED' || retainedFaultIds.value.includes(fault.id)))
const beforeToday = d => dateToStr(d) < todayStr()
const localDateTime = (offset = 0) => beijingTime(new Date(Date.now() + offset))
const generatedCode = computed(() => {
  // 显式读取 rows，使刷新后的编号预览重新计算；只有保存会实际占号。
  void rows.value
  if (dlg.editing) return dlg.repairCode
  const r = Mock.previewRepairCode({ scope: dlg.scope, modelCode: dlg.modelCode })
  return r.code === 200 ? r.data.repairCode : ''
})
function sizeTable() {
  const card = repairCard.value?.$el
  const table = card?.querySelector('.el-table')
  const content = card?.closest('.content')
  if (!table || !content) return
  const bottom = content.getBoundingClientRect().bottom - parseFloat(getComputedStyle(content).paddingBottom)
  const pager = card.querySelector('.table-pager')
  tableMaxHeight.value = Math.max(150, Math.floor(bottom - (table.getBoundingClientRect().top + content.scrollTop) - (pager?.getBoundingClientRect().height || 32) - 36))
}
async function load() {
  loading.value = true; loadError.value = ''
  const r = Mock.listRepairCodes({ includeCost: canViewCost }), e = Mock.quoteEnums()
  faultOptions.value=Mock.listQuoteRepairFaults().rows || []
  loading.value = false
  if (r.code !== 200) { rows.value = []; loadError.value = r.msg; return ElMessage.error(r.msg) }
  rows.value = r.rows || []
  if (e.code === 200) models.value = e.data.allModels || []
  page.value = Math.min(page.value, Math.max(1, Math.ceil(filteredRows.value.length / 10)))
  await nextTick(); sizeTable()
}
async function refreshData() {
  loading.value = true
  try { await Mock.refreshQuoteData(); await load(); ElMessage.success('已刷新维修报价代码') }
  catch (error) { loading.value = false; ElMessage.error(error.message || '刷新失败') }
}
function openCreate() {
  formErrors.value = {}
  retainedFaultIds.value = []
  Object.assign(dlg, { visible:true, saving:false, editing:false, title:'新增维修报价代码', repairCode:'', faultIds:[], priceYuan:1000, costYuan:null, costVersion:null,
    effectiveAt:localDateTime(), scope:'ALL', modelCode:'', workDaysMin:null, workDaysMax:null })
}
function openTemporary() {
  tempErrors.value = {}
  Object.assign(temp, { repairCode:'', faultIds:[], workDaysMin:null, workDaysMax:null, priceYuan:1000, costYuan:null, remark:'' })
  tempVisible.value = true
}
function openEdit(row) {
  if (!canConfig || row.status === 'ENABLED') return
  const cost = row.cost
  formErrors.value = {}
  const previousId = row.fault_catalog_id || faultOptions.value.find(fault => fault.name === normalizeRepairFault(row.fault_symptom))?.id
  retainedFaultIds.value = row.fault_catalog_ids ?? (previousId ? [previousId] : [])
  const nextAt = beijingTime(new Date(new Date(row.effective_at.replace(' ', 'T') + '+08:00').getTime() + 1000))
  const earliestAt = localDateTime(1000)
  const effectiveAt = nextAt > earliestAt ? nextAt : earliestAt
  Object.assign(dlg, { visible:true, saving:false, editing:true, title:`追加版本 · ${row.repair_code}`, repairCode:row.repair_code,
    costVersion:cost?.version ?? null, costYuan:cost?.unitCostFen == null ? null : cost.unitCostFen/100,
    faultIds:[...retainedFaultIds.value], priceYuan:Number(row.std_price_fen)/100, effectiveAt, scope:row.scope || 'ALL',
    modelCode:row.model_code || '', workDaysMin:row.work_days_min, workDaysMax:row.work_days_max })
}
function daysError(min, max) {
  return min == null || max == null || !Number.isInteger(Number(min)) || !Number.isInteger(Number(max)) || Number(min) < 1 || Number(max) > 365 || Number(max) < Number(min) ? '请输入 1–365 天的完整时限，结束天数不能小于开始天数' : ''
}
async function submit() {
  if (dlg.saving) return
  const errors = {}
  if (dlg.scope === 'MODEL' && !dlg.modelCode) errors.modelCode = '请选择型号'
  if (!dlg.faultIds.length) errors.faultIds = '请至少选择一个故障现象'
  if (!(Number(dlg.priceYuan) > 0)) errors.priceYuan = '标准报价必须大于 0'
  if (!Number.isFinite(dlg.costYuan)) errors.costYuan = '请输入未税单位成本'
  const workDays = daysError(dlg.workDaysMin, dlg.workDaysMax)
  if (workDays) errors.workDays = workDays
  if (!dlg.effectiveAt) errors.effectiveAt = '请选择生效时间'
  formErrors.value = errors
  if (Object.keys(errors).length) return
  const payload = { createNew: !dlg.editing, repairCode: dlg.editing ? dlg.repairCode : undefined, faultIds:[...dlg.faultIds],
    stdPriceFen:Math.round(Number(dlg.priceYuan)*100), effectiveAt:dlg.effectiveAt, scope:dlg.scope,
    modelCode:dlg.modelCode, workDaysMin:dlg.workDaysMin, workDaysMax:dlg.workDaysMax,
    unitCostFen:Math.round(dlg.costYuan*100),costVersion:dlg.costVersion }
  dlg.saving = true
  try {
    if (priceNotAboveCost.value) {
      await ElMessageBox.confirm(`标准报价 ${fenToYuanText(payload.stdPriceFen)} 低于或等于未税单位成本 ${fenToYuanText(payload.unitCostFen)}，存在毛利倒挂风险，确认继续保存？`, '确认保存维修报价代码', {
        type:'warning', confirmButtonText:'确认保存', cancelButtonText:'返回修改', closeOnClickModal:false,
      })
    }
    const r = Mock.saveRepairCode(payload)
    if (r.code !== 200) { if (r.field) formErrors.value[r.field] = r.msg; else ElMessage.error(r.msg); return }
    ElMessage.success(r.msg); dlg.visible = false; await load()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error.message || '保存失败')
  } finally { dlg.saving = false }
}
async function submitTemporary() {
  if (tempSaving.value) return
  const errors = {}
  if (!String(temp.repairCode || '').trim()) errors.repairCode = '请输入临时代码'
  if (!temp.faultIds.length) errors.faultIds = '请至少选择一个故障现象'
  if (!(Number(temp.priceYuan) > 0)) errors.priceYuan = '标准报价必须大于 0'
  if (!Number.isFinite(temp.costYuan)) errors.costYuan = '请输入未税单位成本'
  const workDays = daysError(temp.workDaysMin, temp.workDaysMax)
  if (workDays) errors.workDays = workDays
  if (String(temp.remark || '').trim().length < 2) errors.remark = '请填写备注，至少 2 个字'
  tempErrors.value = errors
  if (Object.keys(errors).length) return
  tempSaving.value = true
  try {
    const stdPriceFen = Math.round(Number(temp.priceYuan) * 100)
    const unitCostFen = Math.round(Number(temp.costYuan) * 100)
    if (tempPriceNotAboveCost.value) {
      await ElMessageBox.confirm(`标准报价 ${fenToYuanText(stdPriceFen)} 低于或等于未税单位成本 ${fenToYuanText(unitCostFen)}，存在毛利倒挂风险，确认继续保存？`, '确认保存临时代码', {
        type:'warning', confirmButtonText:'确认保存', cancelButtonText:'返回修改', closeOnClickModal:false,
      })
    }
    const r = Mock.saveTemporaryRepairCode({ repairCode: temp.repairCode.trim(), faultIds:[...temp.faultIds],
      stdPriceFen, unitCostFen,
      workDaysMin: temp.workDaysMin, workDaysMax: temp.workDaysMax, remark: temp.remark.trim() })
    if (r.code !== 200) { if (r.field) tempErrors.value[r.field] = r.msg; else ElMessage.error(r.msg); return }
    ElMessage.success(r.msg)
    tempVisible.value = false
    await load()
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(error.message || '保存失败')
  } finally { tempSaving.value = false }
}
function openCopy(row) { copyRow.value = row; copyModel.value = ''; copyDays.min = row.work_days_min; copyDays.max = row.work_days_max; copyError.value = ''; copyCost.value = row.cost?.unitCostFen == null ? null : row.cost.unitCostFen / 100; copyCostError.value = ''; copyVisible.value = true }
function copyToModel() {
  if (!copyModel.value || !copyTargets.value.some(m => m.model_code === copyModel.value)) return ElMessage.error('请选择其他启用型号')
  copyError.value = daysError(copyDays.min, copyDays.max)
  copyCostError.value = Number.isFinite(copyCost.value) ? '' : '请输入未税单位成本'
  if (copyError.value || copyCostError.value) return
  const r = Mock.saveRepairCodeCopy({ sourceId: copyRow.value.id, targetModelCode: copyModel.value,
    effectiveAt:localDateTime(1000), workDaysMin:copyDays.min, workDaysMax:copyDays.max, unitCostFen:Math.round(copyCost.value * 100) })
  if (r.code !== 200) { if (r.field === 'workDays') copyError.value = r.msg; else ElMessage.error(r.msg); return }
  ElMessage.success(r.msg); copyVisible.value = false; load()
}
async function toggleRepair(row, enabled) {
  const repairCode = row.repair_code
  if (switchingCode.value) return
  switchingCode.value = repairCode
  try {
    let reason = ''
    if (!enabled) {
      const answer = await ElMessageBox.prompt(`停用「${repairCode}」后，新报价不能再选用。请填写原因：`, '停用维修报价代码', {
        type:'warning', inputType:'textarea', inputPlaceholder:'请输入停用原因', confirmButtonText:'确认停用', confirmButtonClass:'el-button--danger', cancelButtonText:'取消',
        inputValidator:value => String(value || '').trim().length >= 2 || '请填写至少 2 个字的原因',
      })
      reason = String(answer.value).trim()
    }
    const r = Mock.setRepairCodeStatus({ repairCode, status: enabled ? 'ENABLED' : 'DISABLED', reason })
    if (r.code !== 200) return ElMessage.error(r.msg)
    ElMessage.success(r.msg)
    await load()
  } catch (error) { if (error !== 'cancel' && error !== 'close') ElMessage.error(error.message || '状态切换失败') }
  finally { switchingCode.value = '' }
}
async function removeCode(row) {
  if (row.status === 'ENABLED') return ElMessage.warning('请先停用，再删除报价代码')
  try { await ElMessageBox.confirm(`确认删除「${row.repair_code}」及其全部版本？删除后新报价不能再选用，已发报价的价格快照仍保留。`, '删除维修报价代码', { type:'warning', confirmButtonText:'确认删除', confirmButtonClass:'el-button--danger', cancelButtonText:'取消' }) }
  catch { return }
  const r = Mock.deleteRepairCode({ repairCode: row.repair_code })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg); load()
}
function exportCsv() {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([repairExportCsv(filteredRows.value)], { type:'text/csv;charset=utf-8' }))
  link.download = '维修报价代码.csv'; link.click(); URL.revokeObjectURL(link.href)
}
let observer, disposed = false
onMounted(async () => {
  await load()
  if (disposed) return
  observer = new ResizeObserver(sizeTable)
  const content = repairCard.value?.$el.closest('.content')
  if (content) observer.observe(content)
  window.addEventListener('resize', sizeTable)
})
onBeforeUnmount(() => { disposed = true; observer?.disconnect(); window.removeEventListener('resize', sizeTable) })
</script>

<style scoped>
:deep(.switch-column .cell){display:flex;justify-content:center;align-items:center;text-overflow:clip;overflow:visible}:deep(.switch-column .el-switch){flex:none}

.repair-row-actions{display:flex;gap:8px;align-items:center}.repair-row-actions :deep(.el-button+.el-button){margin-left:0}

.head-acts { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.head-acts :deep(.el-button + .el-button) { margin-left: 0; }
.repair-page { display:flex; flex-direction:column; gap:12px; }
.page-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; padding:4px 0 6px; }
.page-head h2 { margin:0; color:var(--c-ink); font-size:24px; font-weight:650; letter-spacing:-.02em; }
.page-head p { margin:7px 0 0; color:var(--c-muted); font-size:14px; }
.head-acts { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.filters { display:flex; align-items:center; gap:10px; margin-bottom:12px; flex-wrap:wrap; }
.result-count { margin-left:auto; }
.mono { font-family:var(--c-mono); font-size:12px; }
.demo { display:inline-block; margin-left:6px; color:var(--c-muted-2); font-size:11px; }
.code-table { width:100%; }
.table-pager { margin-top: 12px; }
.repair-card { min-width: 0; }
.foot-tip { margin-top:12px; font-size:12px; }
.empty { padding:12px; color:var(--c-muted); }
.code-preview { height:32px; width:100%; display:flex; align-items:center; box-sizing:border-box; padding:0 12px; border-radius:9px; background:var(--c-fill-2); color:var(--c-primary); font-family:var(--c-mono); font-size:14px; }
.range-input { display:flex; align-items:center; gap:9px; }
.range-input :deep(.el-input-number) { width:130px; }
.form-tip { margin-top:4px; line-height:1.5; }
.repair-code-link { max-width:100%; }
.repair-code-link + .el-tag { margin-left:6px; vertical-align:middle; }
.repair-remark { margin-top:4px; overflow-wrap:anywhere; }
.dialog-note { margin-top:4px; }
.copy-note { margin-bottom:14px; color:var(--c-ink-2); font-size:13px; line-height:1.7; }
.mb12 { margin-bottom:12px; }
@media(max-width:700px){ .page-head{flex-direction:column;} .filters>*{width:100%!important;} .result-count{margin-left:0;} }
</style>
