<template>
  <div class="repair-page">
    <div class="page-head">
      <div><h2>配置中心 · 维修报价代码</h2><p>维护代码、故障现象、维修时限与标准报价</p></div>
      <div class="head-acts"><el-button @click="exportCsv">导出当前结果</el-button><el-button v-if="canConfig" @click="importVisible = true">导入（预检 → 试运行）</el-button><el-button v-if="canConfig" type="primary" :icon="Plus" @click="openCreate">新增代码</el-button></div>
    </div>
    <el-alert v-if="!canConfig" class="mb12" type="info" :closable="false" show-icon title="当前角色只读：维修报价代码仅销售负责人和系统管理员可维护。" />

    <el-card shadow="never" data-guide="repair-codes">
      <div class="filters">
        <el-select v-model="seriesFilter" clearable placeholder="全部系列" style="width:140px"><el-option v-for="s in seriesOptions" :key="s" :label="s" :value="s" /></el-select>
        <el-select v-model="statusFilter" clearable placeholder="全部状态" style="width:140px"><el-option label="启用" value="ENABLED"/><el-option label="停用" value="DISABLED"/></el-select>
        <el-input v-model="keyword" clearable placeholder="代码 / 故障现象 / 适用型号" style="width:260px" />
        <span class="muted result-count">共 {{ filteredRows.length }} 条</span>
      </div>
      <el-empty v-if="loadError" :description="loadError"><el-button @click="load">重试</el-button></el-empty>
      <el-table v-else v-loading="loading" :data="filteredRows" size="small" class="code-table">
        <el-table-column label="报价代码" width="220"><template #default="{row}"><span class="mono">{{ row.repair_code }}</span><span v-if="row.demoValue" class="demo">演示值</span></template></el-table-column>
        <el-table-column label="适用范围" width="150"><template #default="{row}">{{ row.scope === 'MODEL' ? row.model_code : '全型号通用' }}</template></el-table-column>
        <el-table-column label="故障现象" min-width="170" show-overflow-tooltip><template #default="{row}">{{ row.fault_symptom || '—' }}</template></el-table-column>
        <el-table-column label="维修时限（天）" width="140" align="center"><template #default="{row}">{{ row.work_days_min || row.work_days_max ? `${row.work_days_min || '—'}–${row.work_days_max || '—'}` : '—' }}</template></el-table-column>
        <el-table-column label="标准报价（元/次）" width="150" align="right"><template #default="{row}">{{ fenToYuanText(row.std_price_fen) }}</template></el-table-column>
        <el-table-column label="生效时间" width="170"><template #default="{row}">{{ row.effective_at || '—' }}</template></el-table-column>
        <el-table-column label="状态" width="100"><template #default="{row}"><el-tag size="small" :type="row.status === 'ENABLED' ? 'success' : 'info'" effect="plain">{{ row.status === 'ENABLED' ? '启用' : '停用' }}</el-tag></template></el-table-column>
        <el-table-column v-if="canConfig" label="操作" width="250" fixed="right"><template #default="{row}">
          <el-button link type="primary" @click="openEdit(row)">改价</el-button>
          <el-button link type="primary" @click="openCopy(row)">复制到型号</el-button>
          <el-button v-if="row.status === 'ENABLED'" link type="danger" @click="retire(row)">停用</el-button>
          <el-button v-else link type="primary" @click="reEnable(row)">启用</el-button>
        </template></el-table-column>
        <template #empty><div v-if="!loading" class="empty">没有符合条件的维修报价代码。</div></template>
      </el-table>
      <div class="foot-tip muted">停用的代码不出现在新报价的选项中；历史报价保留当时的价格。</div>
    </el-card>

    <el-dialog v-model="dlg.visible" :title="dlg.title" width="min(680px, 94vw)">
      <el-form label-width="112px" :model="dlg">
        <el-form-item label="适用范围" required><el-radio-group v-model="dlg.scope" :disabled="dlg.editing"><el-radio value="ALL">全型号通用</el-radio><el-radio value="MODEL">指定型号</el-radio></el-radio-group></el-form-item>
        <el-form-item v-if="dlg.scope === 'MODEL'" label="型号" required><el-select v-model="dlg.modelCode" filterable :disabled="dlg.editing" placeholder="选择型号" style="width:100%"><el-option v-for="m in models" :key="m.id" :label="`${m.model_code} · ${m.model_name}`" :value="m.model_code" /></el-select></el-form-item>
        <el-form-item v-if="!dlg.editing" label="代码预览" required><div class="code-preview">{{ generatedCode || '填写系列与分类代码后自动生成' }}</div></el-form-item>
        <el-form-item v-else label="报价代码"><span class="mono">{{ dlg.repairCode }}</span></el-form-item>
        <el-form-item v-if="!dlg.editing && dlg.scope === 'ALL'" label="系列"><el-select v-model="dlg.seriesCode" allow-create filterable placeholder="选择或输入系列" style="width:100%"><el-option v-for="s in seriesOptions" :key="s" :label="s" :value="s" /></el-select></el-form-item>
        <el-form-item v-if="!dlg.editing" label="分类代码" required><el-input v-model="dlg.subsystemCode" placeholder="如 SXMS" maxlength="8" /></el-form-item>
        <el-form-item label="故障现象" required><el-input v-model="dlg.faultSymptom" placeholder="客户看得懂的故障描述" /></el-form-item>
        <el-form-item label="维修时限"><div class="range-input"><el-input-number v-model="dlg.workDaysMin" :min="0" :max="365" :controls="false"/><span>至</span><el-input-number v-model="dlg.workDaysMax" :min="0" :max="365" :controls="false"/><span>天</span></div></el-form-item>
        <el-form-item label="标准报价" required><el-input-number v-model="dlg.priceYuan" :min="0.01" :step="500" :precision="2" style="width:100%"/><div class="muted form-tip">元/次，维修报价单按代码取价</div></el-form-item>
        <el-form-item label="生效时间"><el-date-picker v-model="dlg.effectiveAt" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" format="YYYY-MM-DD HH:mm" :disabled-date="beforeToday" style="width:100%" /></el-form-item>
        <el-alert v-if="dlg.editing" class="dialog-note" type="warning" :closable="false" show-icon title="保存会追加新版本，历史报价不变。" />
      </el-form>
      <template #footer><el-button @click="dlg.visible = false">取消</el-button><el-button type="primary" :loading="dlg.saving" @click="submit">{{ dlg.editing ? '保存新版本' : '新增代码' }}</el-button></template>
    </el-dialog>

    <el-dialog v-model="copyVisible" title="复制到型号" width="520px">
      <div v-if="copyRow" class="copy-note">以 <b>{{ copyRow.repair_code }}</b>（{{ copyRow.fault_symptom }}）为模板，故障现象、时限与标准报价会一并复制。</div>
      <el-form label-width="90px"><el-form-item label="目标型号" required><el-select v-model="copyModel" filterable placeholder="选择目标型号" style="width:100%"><el-option v-for="m in models" :key="m.id" :label="`${m.model_code} · ${m.model_name}`" :value="m.model_code" /></el-select></el-form-item></el-form>
      <template #footer><el-button @click="copyVisible = false">取消</el-button><el-button type="primary" :disabled="!copyModel" @click="copyToModel">生成并启用</el-button></template>
    </el-dialog>

    <el-dialog v-model="importVisible" title="导入维修报价代码" width="min(720px, 94vw)">
      <el-steps :active="importStep" finish-status="success" align-center><el-step title="上传文件"/><el-step title="预检报告"/><el-step title="试运行差异"/></el-steps>
      <el-upload v-if="importStep === 0" drag action="#" :auto-upload="false" :limit="1" accept=".csv,.xlsx,.xls" :on-change="(f)=>importFile=f.name"><div class="el-upload__text">将文件拖到此处，或<em>点击选择</em></div><template #tip><div class="el-upload__tip">保持旧原型行为：只演示上传流程，不解析文件、不写入配置。</div></template></el-upload>
      <div v-else-if="importStep === 1" class="import-summary"><el-alert type="info" :closable="false" title="预检演示：新增 2 条、修改 1 条、无变化 3 条；未读取所选文件内容。"/><el-table class="mt12" :data="[{kind:'新增',count:2},{kind:'修改',count:1},{kind:'无变化',count:3},{kind:'量级提醒',count:0},{kind:'错误',count:0}]" size="small"><el-table-column prop="kind" label="检查结果"/><el-table-column prop="count" label="行数" width="100"/></el-table></div>
      <el-alert v-else type="warning" :closable="false" title="试运行仅展示演示差异。完成不会新增或修改维修报价代码。" />
      <template #footer><el-button @click="importVisible=false">关闭</el-button><el-button v-if="importStep>0" @click="importStep--">上一步</el-button><el-button v-if="importStep<2" type="primary" :disabled="importStep===0&&!importFile" @click="importStep++">{{importStep===0?'开始预检':'试运行'}}</el-button><el-button v-else type="primary" @click="importVisible=false;importStep=0;importFile='';ElMessage.info('导入演示已结束；配置未修改。')">完成演示</el-button></template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText } from '@/quote-display'
import { todayStr, dateToStr } from '@/date'

const canConfig = canCap((Mock.crmMe().data || {}).role, 'quote.config')
const rows = ref([]), models = ref([]), loading = ref(false), loadError = ref('')
const keyword = ref(''), seriesFilter = ref(''), statusFilter = ref('')
const copyVisible = ref(false), copyRow = ref(null), copyModel = ref('')
const importVisible = ref(false), importStep = ref(0), importFile = ref('')
const dlg = reactive({ visible:false, saving:false, editing:false, title:'新增维修报价代码', repairCode:'', faultSymptom:'', priceYuan:0,
  effectiveAt:'', scope:'ALL', modelCode:'', seriesCode:'H', subsystemCode:'SXMS', workDaysMin:null, workDaysMax:null })
const seriesOptions = computed(() => [...new Set(rows.value.map((x) => x.series_code || String(x.repair_code || '').split('-')[1]).filter(Boolean))].sort())
const filteredRows = computed(() => {
  const key = keyword.value.trim().toLowerCase()
  return rows.value.filter((row) => {
    if (seriesFilter.value && (row.series_code || String(row.repair_code).split('-')[1]) !== seriesFilter.value) return false
    if (statusFilter.value && row.status !== statusFilter.value) return false
    if (key && !`${row.repair_code} ${row.fault_symptom} ${row.model_code || ''} ${row.subsystem_code || ''}`.toLowerCase().includes(key)) return false
    return true
  })
})
const beforeToday = (d) => dateToStr(d) < todayStr()
const localDateTime = (offset = 0) => { const d = new Date(Date.now() + offset); const p = (x) => String(x).padStart(2,'0'); return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}` }

function load() {
  loading.value = true; loadError.value = ''
  const r = Mock.listRepairCodes(); const e = Mock.quoteEnums()
  loading.value = false
  if (r.code !== 200) { rows.value = []; loadError.value = r.msg; return ElMessage.error(r.msg) }
  rows.value = r.rows || []
  if (e.code === 200) models.value = e.data.allModels || e.data.models || []
}
function nextCode(series, segment) {
  const prefix = `AXNV-${series}-${segment}-`
  const max = rows.value.reduce((n, row) => {
    const code = String(row.repair_code || '')
    if (!code.startsWith(prefix)) return n
    return Math.max(n, Number(code.slice(prefix.length)) || 0)
  }, 0)
  return prefix + String(max + 1).padStart(4, '0')
}
const generatedCode = computed(() => {
  if (dlg.editing) return dlg.repairCode
  if (dlg.scope === 'MODEL') {
    const m = models.value.find((x) => x.model_code === dlg.modelCode)
    return m ? nextCode(m.series_family, m.model_code) : ''
  }
  const series = String(dlg.seriesCode || '').toUpperCase().replace(/[^A-Z0-9]/g,'')
  const segment = String(dlg.subsystemCode || '').toUpperCase().replace(/[^A-Z0-9]/g,'')
  return series && segment ? nextCode(series, segment) : ''
})
function openCreate() {
  Object.assign(dlg, { visible:true, saving:false, editing:false, title:'新增维修报价代码', repairCode:'', faultSymptom:'', priceYuan:0,
    effectiveAt:localDateTime(86400000), scope:'ALL', modelCode:'', seriesCode:seriesOptions.value.includes('H') ? 'H' : (seriesOptions.value[0] || ''), subsystemCode:'SXMS', workDaysMin:null, workDaysMax:null })
}
function openEdit(row) {
  Object.assign(dlg, { visible:true, saving:false, editing:true, title:`追加版本 · ${row.repair_code}`, repairCode:row.repair_code,
    faultSymptom:row.fault_symptom || '', priceYuan:Number(row.std_price_fen || 0)/100, effectiveAt:localDateTime(1000), scope:row.scope || 'ALL',
    modelCode:row.model_code || '', seriesCode:row.series_code || '', subsystemCode:row.subsystem_code || '', workDaysMin:row.work_days_min, workDaysMax:row.work_days_max })
}
function submit() {
  const r = Mock.saveRepairCode({ repairCode: dlg.editing ? dlg.repairCode : generatedCode.value, faultSymptom:dlg.faultSymptom,
    stdPriceFen:Math.round(Number(dlg.priceYuan || 0)*100), effectiveAt:dlg.effectiveAt || localDateTime(), scope:dlg.scope,
    modelCode:dlg.modelCode, seriesCode:dlg.scope === 'MODEL' ? models.value.find((x)=>x.model_code===dlg.modelCode)?.series_family : dlg.seriesCode,
    subsystemCode:dlg.scope === 'MODEL' ? dlg.modelCode : dlg.subsystemCode, workDaysMin:dlg.workDaysMin, workDaysMax:dlg.workDaysMax })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg); dlg.visible = false; load()
}
function openCopy(row) { copyRow.value = row; copyModel.value = ''; copyVisible.value = true }
function copyToModel() {
  const model = models.value.find((x) => x.model_code === copyModel.value)
  if (!model) return
  const code = nextCode(model.series_family, model.model_code)
  const r = Mock.saveRepairCode({ repairCode:code, faultSymptom:copyRow.value.fault_symptom,
    stdPriceFen:copyRow.value.std_price_fen, effectiveAt:localDateTime(1000), scope:'MODEL', modelCode:model.model_code,
    seriesCode:model.series_family, subsystemCode:model.model_code, workDaysMin:copyRow.value.work_days_min, workDaysMax:copyRow.value.work_days_max })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(`已生成 ${code}，仅适用于 ${model.model_code}`); copyVisible.value = false; load()
}
function reEnable(row) { openEdit(row); dlg.title = `重新启用 · ${row.repair_code}` }
function retire(row) {
  ElMessageBox.prompt(`停用后「${row.repair_code} · ${row.fault_symptom}」不再出现在新报价选项中；历史报价不受影响。请填写原因：`, '停用维修报价代码', {
    type:'warning', inputType:'textarea', inputPlaceholder:'请说明停用原因', confirmButtonText:'确认停用', cancelButtonText:'取消',
    inputValidator:(v) => String(v || '').trim().length >= 2 || '请填写原因（至少 2 个字）',
  }).then(({value}) => { const r = Mock.retireRepairCode({repairCode:row.repair_code,reason:String(value || '').trim()}); if(r.code !== 200) return ElMessage.error(r.msg); ElMessage.success(r.msg); load() }).catch(()=>{})
}
function exportCsv() {
  const rowsToExport = filteredRows.value
  const data = [['repair_code','scope','model_code','series_code','subsystem_code','fault_symptom','work_days_min','work_days_max','std_price_fen','status'], ...rowsToExport.map((r)=>[r.repair_code,r.scope || 'ALL',r.model_code || '',r.series_code || '',r.subsystem_code || '',r.fault_symptom || '',r.work_days_min || '',r.work_days_max || '',r.std_price_fen || '',r.status])]
  const csv = data.map((row)=>row.map((v)=>`"${String(v ?? '').replaceAll('"','""')}"`).join(',')).join('\r\n')
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'})); link.download='维修报价代码.csv'; link.click(); URL.revokeObjectURL(link.href)
}
onMounted(load)
</script>

<style scoped>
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
.foot-tip { margin-top:12px; font-size:12px; }
.empty { padding:12px; color:var(--c-muted); }
.code-preview { padding:8px 12px; border-radius:9px; background:var(--c-fill-2); color:var(--c-primary); font-family:var(--c-mono); font-size:14px; }
.range-input { display:flex; align-items:center; gap:9px; }
.range-input :deep(.el-input-number) { width:130px; }
.form-tip { margin-top:4px; line-height:1.5; }
.dialog-note { margin:4px 0 0 112px; }
.copy-note { margin-bottom:14px; color:var(--c-ink-2); font-size:13px; line-height:1.7; }
.mb12 { margin-bottom:12px; }
@media(max-width:700px){ .page-head{flex-direction:column;} .filters>*{width:100%!important;} .result-count{margin-left:0;} }
</style>
