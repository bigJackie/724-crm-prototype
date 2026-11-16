<template>
  <div class="rate-page">
    <div class="page-head">
      <div>
        <h2>配置中心 · 维保费率矩阵</h2>
        <p>按型号维护费率，改完即刻生效</p>
      </div>
      <div class="page-head__actions">
        <el-button @click="showLog = !showLog">{{ showLog ? '隐藏变更留痕' : '变更留痕' }}</el-button>
        <el-button @click="exportCurrent">导出当前值</el-button>
        <el-button :disabled="!canConfig" @click="restoreDefaults">恢复默认配置</el-button>
        <el-button :disabled="!canConfig" @click="openImport">导入（预检 → 试运行）</el-button>
      </div>
    </div>

    <el-alert v-if="!canConfig" class="mb12" type="info" :closable="false" show-icon
      title="当前角色只读：查看费率与市场价可以，修改请切换销售负责人或系统管理员。" />

    <el-card shadow="never" class="price-card mb12">
      <div class="filterbar">
        <span class="muted">型号</span>
        <el-select v-model="modelId" filterable style="width:250px" aria-label="选择型号" @change="loadPrices">
          <el-option v-for="m in models" :key="m.id" :label="`${m.model_code} · ${m.model_name}${m.status === 'DISABLED' ? '（停用）' : ''}`" :value="m.id" />
        </el-select>
        <el-tag :type="selectedModel?.status === 'ENABLED' ? 'success' : 'info'" effect="plain">
          {{ selectedModel?.status === 'ENABLED' ? '启用中' : '已停用（新报价不可选）' }}
        </el-tag>
        <el-tag type="info" effect="plain">系列 {{ selectedModel?.series_family || '—' }}</el-tag>
        <span class="right muted">取价时点 <b>{{ asof || '—' }}</b> · 金额单位：人民币元</span>
      </div>

      <div class="price-grid">
        <section class="price-pane">
          <div class="pane-title"><b>当前生效整机市场价</b><span>改价按版本记录 · 同一天可以多条</span></div>
          <div v-if="currentPrice" class="price-values">
            <div><small>万元（录入用）</small><strong>{{ wan(currentPrice.market_price_fen) }} <em>万元</em></strong></div>
            <div><small>元（计算用）</small><b>{{ fenToYuanText(currentPrice.market_price_fen) }}</b></div>
            <div><small>生效时间</small><span>{{ currentPrice.effective_at }}</span></div>
          </div>
          <div v-else class="empty-note">这个型号还没有市场价：先新增一个价格版本，矩阵里的费率才有基数可乘。</div>
        </section>

        <section class="price-pane">
          <div class="pane-title"><b>价格版本（同一天可以多条）</b><span>{{ priceVersions.length }} 条 · 旧版本保留</span></div>
          <div class="price-history">
            <div v-for="p in priceVersions" :key="p.id" class="price-history__row">
              <time>{{ p.effective_at }}</time>
              <span>{{ wan(p.market_price_fen) }} 万元 <i>/ {{ fenToYuanText(p.market_price_fen) }}</i></span>
              <el-tag v-if="p.id === currentPrice?.id" size="small" type="success" effect="plain">当前命中</el-tag>
              <el-tag v-else-if="p.effective_at > asof" size="small" type="warning" effect="plain">待生效</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">历史版本</el-tag>
            </div>
            <div v-if="!priceVersions.length" class="empty-note">暂无价格版本</div>
          </div>
          <div class="price-add">
            <el-input-number v-model="newPriceWan" :min="1" :step="10" :controls="false" :disabled="!canConfig" aria-label="新整机市场价（万元）" />
            <span>万元</span>
            <el-date-picker v-model="newPriceAt" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" format="YYYY-MM-DD HH:mm"
              :disabled="!canConfig" placeholder="选择生效时间" />
            <el-button type="primary" :disabled="!canConfig" @click="addPrice">新增版本</el-button>
          </div>
        </section>
      </div>
    </el-card>

    <el-card shadow="never" class="matrix-card">
      <template #header>
        <div class="matrix-head">
          <b>维保费率矩阵 · {{ selectedModel?.model_code || '未选型号' }}</b>
          <span class="muted">当前角色{{ canConfig ? '可维护费率' : '只读' }}；编辑格子后立即生效</span>
        </div>
      </template>
      <el-empty v-if="!bands.length || !levels.length" description="还没有可编辑的格子" />
      <div v-else class="matrix-scroll">
        <table class="matrix">
          <thead><tr><th>使用年限区间</th><th v-for="level in levels" :key="level.code">{{ level.name }}<small> · {{ level.code }}</small></th></tr></thead>
          <tbody>
            <tr v-for="band in bands" :key="band.code">
              <th>{{ band.label }}</th>
              <td v-for="level in levels" :key="level.code">
                <template v-if="effectiveCell(band.code, level.code)?.price_mode === 'FIXED_UNIT_PRICE'">
                  <div class="exception-label">型号例外 · 固定单价</div>
                  <div class="cell-input"><el-input-number :model-value="fixedYuan(effectiveCell(band.code, level.code))" :min="1" :step="1000" :controls="false"
                      :disabled="!canConfig" @change="saveFixed(band.code, level.code, $event)" /><span>元/年/台</span></div>
                  <div class="cell-unit">{{ effectiveCell(band.code, level.code).exception_reason || '仅此型号' }}</div>
                </template>
                <template v-else>
                  <div class="cell-input"><el-input-number :model-value="ratePercent(effectiveCell(band.code, level.code))" :min="0.0001" :max="10" :step="0.05" :precision="4" :controls="false"
                      :disabled="!canConfig" placeholder="未配置" :aria-label="`${selectedModel?.model_code} ${band.label} ${level.name}费率`"
                      @change="saveRate(band.code, level.code, $event)" /><span>%</span></div>
                  <div class="cell-unit" v-if="effectiveCell(band.code, level.code) && currentPrice">
                    单价 {{ fenToYuanText(unitPrice(effectiveCell(band.code, level.code))) }}
                  </div>
                  <div v-else class="cell-unit muted">{{ currentPrice ? '未配置' : '先加市场价' }}</div>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </el-card>

    <el-card v-if="showLog" shadow="never" class="log-card">
      <template #header><div class="matrix-head"><b>变更留痕</b><span class="muted">记录修改时间与操作人</span></div></template>
      <div v-for="row in changeLogs" :key="row.id" class="log-row">
        <time>{{ row.createdAt }}</time><span><b>{{ row.actorName || '演示用户' }}</b> · {{ logText(row.action) }} {{ row.quoteNo }}</span>
      </div>
      <el-empty v-if="!changeLogs.length" description="暂无变更留痕" :image-size="72" />
    </el-card>

    <el-dialog v-model="importVisible" title="导入费率矩阵 / 整机市场价" width="min(760px, 94vw)">
      <el-steps :active="importStep" finish-status="success" align-center class="import-steps">
        <el-step title="上传文件" /><el-step title="预检" /><el-step title="试运行" />
      </el-steps>
      <div v-if="importStep === 0" class="import-stage">
        <el-upload drag action="#" :auto-upload="false" :limit="1" accept=".csv,.xlsx,.xls" :on-change="onImportFile" :on-remove="() => importFile = ''">
          <el-icon class="el-icon--upload"><UploadFilled /></el-icon>
          <div class="el-upload__text">拖入配置文件，或 <em>点击选择</em></div>
          <template #tip><div class="el-upload__tip">旧原型的导入向导是演示流程，不解析真实文件；这里会展示预检与试运行，不会写入配置。</div></template>
        </el-upload>
        <div v-if="importFile" class="selected-file">已选择：{{ importFile }}</div>
      </div>
      <div v-else-if="importStep === 1" class="import-stage">
        <el-alert type="warning" :closable="false" title="预检示例结果：新增 1 行、修改 1 行、错误 2 行。存在错误时整批不能提交。" />
        <el-table :data="importPreview" size="small" class="mt12"><el-table-column prop="line" label="行" width="60"/><el-table-column prop="model" label="型号"/><el-table-column prop="cell" label="矩阵格"/><el-table-column prop="state" label="预检结果"/><el-table-column prop="message" label="说明" min-width="240"/></el-table>
      </div>
      <div v-else class="import-stage">
        <el-alert type="info" :closable="false" title="试运行会展示变更差异。当前原型没有连接真实导入解析，点击完成只结束演示，不修改共享配置。" />
        <div class="dryrun"><b>B300 · 4–5 年 · 基础</b><span>1.500% → 1.600%</span><el-tag type="warning" effect="plain">示例修改</el-tag></div>
      </div>
      <template #footer>
        <el-button v-if="importStep > 0" @click="importStep--">上一步</el-button>
        <el-button @click="importVisible = false">取消</el-button>
        <el-button v-if="importStep < 2" type="primary" :disabled="importStep === 0 && !importFile" @click="importStep++">{{ importStep === 0 ? '开始预检' : '试运行' }}</el-button>
        <el-button v-else type="primary" @click="finishImport">完成演示</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { UploadFilled } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText } from '@/quote-display'

const meRole = (Mock.crmMe().data || {}).role
const canConfig = canCap(meRole, 'quote.config')
const loading = ref(false)
const loadError = ref('')
const asof = ref('')
const cells = ref([])
const bands = ref([])
const levels = ref([])
const models = ref([])
const modelId = ref(null)
const priceVersions = ref([])
const showLog = ref(false)
const importVisible = ref(false), importStep = ref(0), importFile = ref('')
const importPreview = [
  { line:2, model:'B300', cell:'1–3 年 · 基础', state:'修改', message:'示例费率保持不变' },
  { line:3, model:'B300', cell:'4–5 年 · 基础', state:'修改', message:'示例费率 1.500% → 1.600%' },
  { line:5, model:'B300', cell:'1–3 年 · 尊享', state:'错误', message:'费率为空，不能提交' },
]
const newPriceWan = ref(1800)
const newPriceAt = ref(new Date(Date.now() + 86400000).toISOString().slice(0, 16).replace('T', ' ') + ':00')

const selectedModel = computed(() => models.value.find((m) => Number(m.id) === Number(modelId.value)))
const currentPrice = computed(() => priceVersions.value.find((p) => p.status === 'ACTIVE' && p.effective_at <= asof.value) || null)
const changeLogs = computed(() => (Mock.quoteOperationLogs() || []).filter((x) => ['SAVE_RATE_CELL', 'SAVE_PRICE_VERSION'].includes(x.action)).slice().reverse().slice(0, 30))
const keyOf = (id, band, level) => `${id}|${band}|${level}`
const cellMap = computed(() => Object.fromEntries(cells.value.map((x) => [keyOf(x.modelId, x.ageBand, x.levelCode), x])))
const effectiveCell = (band, level) => {
  const own = cellMap.value[keyOf(modelId.value, band, level)]
  const global = cellMap.value[keyOf(0, band, level)]
  return own?.effective || global?.effective || null
}
const ratePercent = (cell) => cell?.rate_e6 ? Number((Number(cell.rate_e6) / 10000).toFixed(4)) : null
const fixedYuan = (cell) => Number(cell?.fixed_unit_price_fen || 0) / 100
const unitPrice = (cell) => cell?.price_mode === 'FIXED_UNIT_PRICE'
  ? Number(cell.fixed_unit_price_fen || 0)
  : Math.round(Number(currentPrice.value?.market_price_fen || 0) * Number(cell?.rate_e6 || 0) / 1000000)
const wan = (fen) => (Number(fen || 0) / 100000000).toLocaleString('zh-CN', { maximumFractionDigits: 0 })
const dateTime = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

function loadPrices() {
  if (!modelId.value) return
  const r = Mock.listPriceVersions(modelId.value)
  if (r.code !== 200) return ElMessage.error(r.msg)
  priceVersions.value = (r.rows || []).slice().sort((a, b) => String(b.effective_at).localeCompare(String(a.effective_at)))
  const modelVersions = priceVersions.value
  const firstFutureOrCurrent = modelVersions.find((x) => x.effective_at <= asof.value)
  newPriceWan.value = firstFutureOrCurrent ? Number(firstFutureOrCurrent.market_price_fen) / 100000000 : 1800
}

function load() {
  loading.value = true
  loadError.value = ''
  const e = Mock.quoteEnums()
  if (e.code !== 200) { loading.value = false; loadError.value = e.msg; return ElMessage.error(e.msg) }
  const d = e.data || {}
  bands.value = d.rateAxis?.ageBands || []
  levels.value = d.rateAxis?.levels || []
  models.value = d.allModels || d.models || []
  if (!models.value.some((m) => Number(m.id) === Number(modelId.value))) {
    modelId.value = Number((models.value.find((m) => m.status === 'ENABLED') || models.value[0] || {}).id) || null
  }
  const r = Mock.listRateMatrix({})
  loading.value = false
  if (r.code !== 200) { loadError.value = r.msg; return ElMessage.error(r.msg) }
  asof.value = r.data?.asof || ''
  cells.value = r.data?.cells || []
  loadPrices()
}

function nextRateEffective(band, level) {
  const cell = cellMap.value[keyOf(modelId.value, band, level)] || cellMap.value[keyOf(0, band, level)]
  const last = cell?.history?.[0]?.effective_at || ''
  const next = dateTime()
  if (!last || next > last) return next
  const at = new Date(last.replace(' ', 'T') + 'Z')
  at.setSeconds(at.getSeconds() + 1)
  return at.toISOString().slice(0, 19).replace('T', ' ')
}

function saveRate(band, level, value) {
  const pct = Number(value)
  if (!(pct > 0)) return
  const existing = effectiveCell(band, level)
  const r = Mock.saveRateCell({
    modelId: Number(modelId.value), ageBand: band, levelCode: level,
    priceMode: 'RATE_OF_LIST', rateE6: Math.round(pct * 10000),
    exceptionReason: existing && Number(existing.model_id) === 0 ? '旧原型矩阵中的型号费率' : (existing?.exception_reason || ''),
    effectiveAt: nextRateEffective(band, level),
  })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(`已保存：${selectedModel.value?.model_code} / ${bandLabel(band)} / ${levelName(level)} = ${pct.toFixed(3)}%`)
  load()
}

function saveFixed(band, level, value) {
  const yuan = Number(value)
  if (!(yuan > 0)) return
  const r = Mock.saveRateCell({ modelId: Number(modelId.value), ageBand: band, levelCode: level,
    priceMode: 'FIXED_UNIT_PRICE', fixedUnitPriceFen: Math.round(yuan * 100), exceptionReason: '型号固定单价例外', effectiveAt: nextRateEffective(band, level) })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success('型号例外单价已保存')
  load()
}

function bandLabel(code) { return bands.value.find((x) => x.code === code)?.label || code }
function levelName(code) { return levels.value.find((x) => x.code === code)?.name || code }

function addPrice() {
  const fen = Math.round(Number(newPriceWan.value || 0) * 100000000)
  const r = Mock.savePriceVersion({ modelId: Number(modelId.value), marketPriceFen: fen, effectiveAt: newPriceAt.value })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg)
  load()
}

function exportCurrent() {
  const lines = [['model_code','age_band','service_level_code','price_mode','rate_e6','fixed_unit_price_fen','market_price_fen','effective_at']]
  bands.value.forEach((band) => levels.value.forEach((level) => {
    const cell = effectiveCell(band.code, level.code)
    lines.push([selectedModel.value?.model_code || '', band.code, level.code, cell?.price_mode || '', cell?.rate_e6 || '', cell?.fixed_unit_price_fen || '', currentPrice.value?.market_price_fen || '', cell?.effective_at || ''])
  }))
  const csv = lines.map((row) => row.map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }))
  link.download = `维保费率矩阵_${selectedModel.value?.model_code || '当前型号'}.csv`
  link.click()
  URL.revokeObjectURL(link.href)
}

function restoreDefaults() {
  ElMessageBox.confirm('将恢复报价相关配置种子（型号、市场价、费率、维修代码、附页与折扣策略）；已有报价单与操作留痕不会删除。', '恢复默认配置', {
    type: 'warning', confirmButtonText: '恢复配置', cancelButtonText: '取消',
  }).then(() => {
    const r = Mock.restoreQuoteDefaults()
    if (r.code !== 200) return ElMessage.error(r.msg)
    ElMessage.success(r.msg)
    load()
  }).catch(() => {})
}
function openImport() { importStep.value = 0; importFile.value = ''; importVisible.value = true }
function onImportFile(file) { importFile.value = file?.name || '' }
function finishImport() { importVisible.value = false; ElMessage.info('导入演示已结束；没有修改报价配置。') }

function logText(action) { return action === 'SAVE_RATE_CELL' ? '修改了费率矩阵' : '新增了整机市场价版本' }

onMounted(load)
</script>

<style scoped>
.rate-page { display: flex; flex-direction: column; gap: 12px; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 4px 0 6px; }
.page-head h2 { margin: 0; color: var(--c-ink); font-size: 24px; font-weight: 650; letter-spacing: -.02em; }
.page-head p { margin: 7px 0 0; color: var(--c-muted); font-size: 14px; }
.page-head__actions { display: flex; gap: 8px; flex-wrap: wrap; }
.filterbar { display: flex; align-items: center; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--c-line); flex-wrap: wrap; }
.right { margin-left: auto; }
.price-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; padding-top: 12px; }
.price-pane { min-width: 0; padding: 16px; border: 1px solid var(--c-line); border-radius: var(--c-radius); background: var(--c-fill-2); }
.pane-title { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; color: var(--c-ink-2); font-size: 13px; }
.pane-title span { color: var(--c-muted-2); font-size: 12px; }
.price-values { display: flex; align-items: flex-end; gap: 24px; flex-wrap: wrap; min-height: 76px; }
.price-values div { display: flex; flex-direction: column; gap: 5px; }
.price-values small { color: var(--c-muted); font-size: 11px; }
.price-values strong { color: var(--c-ink); font-size: 24px; }
.price-values em { color: var(--c-muted); font-size: 12px; font-style: normal; font-weight: 400; }
.price-values b,.price-values span { color: var(--c-ink-2); font-size: 14px; font-weight: 500; }
.price-history { max-height: 110px; overflow: auto; }
.price-history__row { display: flex; align-items: center; gap: 10px; min-height: 30px; border-bottom: 1px solid var(--c-line-2); color: var(--c-ink-2); font-size: 12px; }
.price-history__row time { color: var(--c-muted); font-variant-numeric: tabular-nums; }
.price-history__row i { color: var(--c-muted); font-style: normal; }
.price-add { display: flex; align-items: center; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
.price-add :deep(.el-date-editor) { width: 205px; }
.price-add :deep(.el-input-number) { width: 92px; }
.matrix-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.matrix-scroll { overflow-x: auto; }
.matrix { width: 100%; min-width: 840px; border-collapse: collapse; table-layout: fixed; }
.matrix th,.matrix td { padding: 12px 14px; border-bottom: 1px solid var(--c-line); text-align: left; vertical-align: top; }
.matrix thead th { color: var(--c-muted); background: var(--c-fill-2); font-size: 12px; font-weight: 550; }
.matrix thead small { color: var(--c-muted-2); font-size: 11px; font-weight: 400; }
.matrix tbody th { width: 150px; color: var(--c-ink); font-size: 14px; font-weight: 600; }
.matrix td { min-width: 150px; }
.cell-input { display: flex; align-items: center; gap: 6px; }
.cell-input :deep(.el-input-number) { width: 128px; }
.cell-input :deep(.el-input__wrapper) { border-radius: 9px; }
.cell-input span { color: var(--c-muted); font-size: 12px; white-space: nowrap; }
.cell-unit { margin-top: 6px; color: var(--c-primary); font-size: 12px; font-variant-numeric: tabular-nums; }
.exception-label { margin-bottom: 6px; color: var(--c-warn-text); font-size: 11px; }
.empty-note { padding: 10px 0; color: var(--c-muted); font-size: 12px; }
.log-row { display: flex; gap: 18px; padding: 9px 0; border-bottom: 1px solid var(--c-line-2); color: var(--c-ink-2); font-size: 13px; }
.log-row time { min-width: 180px; color: var(--c-muted); font-variant-numeric: tabular-nums; }
.import-steps { margin: 4px 0 24px; }
.import-stage { min-height: 220px; }
.selected-file { margin-top: 12px; color: var(--c-ink-2); font-size: 13px; }
.mt12 { margin-top: 12px; }
.dryrun { display:flex; align-items:center; gap:14px; margin-top:18px; padding:14px; border:1px solid var(--c-line); border-radius:var(--c-radius); color:var(--c-ink-2); }
.dryrun span { margin-left:auto; color:var(--c-primary); font-variant-numeric:tabular-nums; }
.mb12 { margin-bottom: 0; }
@media (max-width: 960px) { .price-grid { grid-template-columns: 1fr; } .right { margin-left: 0; width: 100%; } }
@media (max-width: 680px) { .page-head { flex-direction: column; } .page-head h2 { font-size: 20px; } .log-row { flex-direction: column; gap: 3px; } }
</style>
