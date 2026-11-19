<template>
  <div class="rate-page">
    <Teleport defer to="#quote-config-actions">
      <div class="page-head__actions">
        <el-button @click="openLogs">变更记录</el-button>
        <el-button @click="exportCurrent">导出当前费率版本</el-button>
        <el-button type="danger" :disabled="!canConfig" @click="restoreDefaults">恢复默认配置</el-button>
        <el-button :disabled="!canConfig" @click="openImport">导入</el-button>
        <el-button :icon="Refresh" circle aria-label="刷新实时数据" title="刷新实时数据" :loading="loading" @click="refreshData" />
      </div>
    </Teleport>

    <el-alert v-if="!canConfig" class="mb12" type="info" :closable="false" show-icon
      title="当前角色只读：查看费率与市场价可以，修改请切换销售负责人或系统管理员。" />

    <el-card shadow="never" class="price-card mb12">
      <div class="filterbar">
        <span class="muted">型号</span>
        <el-select :model-value="modelId" filterable style="width:250px" aria-label="选择型号" @change="changeModel">
          <el-option v-for="m in models" :key="m.id" :label="`${m.model_code} · ${m.model_name}${m.status === 'DISABLED' ? '（停用）' : ''}`" :value="m.id" />
        </el-select>
        <el-tag :type="selectedModel?.status === 'ENABLED' ? 'success' : 'info'" effect="plain">
          {{ selectedModel?.status === 'ENABLED' ? '启用中' : '已停用（新报价不可选）' }}
        </el-tag>
        <el-tag type="info" effect="plain">系列 {{ selectedModel?.series_family || '—' }}</el-tag>
        <span class="right price-context"><span>取价时点 <b>{{ beijingTime(asof) }}</b></span><el-tag type="warning" effect="light">金额单位：人民币元</el-tag></span>
      </div>

      <div class="price-grid">
        <section class="price-pane current-price-pane">
          <div class="pane-title"><b>当前生效整机市场价</b></div>
          <div v-if="currentPrice" class="price-values">
            <div class="current-wan"><small>万元（录入用）</small><strong>{{ wan(currentPrice.market_price_fen) }} <em>万元</em></strong></div>
            <div class="current-yuan"><small>元（计算用）</small><b>{{ fenToYuanText(currentPrice.market_price_fen) }}</b></div>
            <div class="current-effective"><small>生效时间</small><span>{{ beijingTime(currentPrice.effective_at) }}</span></div>
          </div>
          <div v-else class="empty-note">此刻暂无生效市场价，请新增已生效版本；未来价格将在设定时点生效。</div>
        </section>

        <section class="price-pane">
          <div class="pane-title"><b>价格版本</b><span>共 {{ visiblePrices.length }} 条 · 默认显示五条</span><el-button link type="primary" class="history-button" @click="openPriceHistory">型号历史版本</el-button></div>
          <div class="price-history">
            <div v-for="p in visiblePrices" :key="p.id" class="price-history__row" :class="{ 'is-selected': selectedPriceId === p.id }" tabindex="0" :aria-selected="selectedPriceId === p.id" @click="selectedPriceId = p.id" @keydown.enter="selectedPriceId = p.id" @keydown.space.prevent="selectedPriceId = p.id">
              <time>{{ beijingTime(p.effective_at) }}</time>
              <span class="version-amount">{{ wan(p.market_price_fen) }} 万元 <i>/ {{ fenToYuanText(p.market_price_fen) }}</i></span>
              <el-tag size="small" :type="priceStateType(p)" effect="plain">{{ p.priceStateLabel }}</el-tag>
              <el-button v-if="canConfig && p.priceState === 'PENDING'" link type="danger" class="delete-price" @click.stop="deletePrice(p)">删除</el-button>
            </div>
            <div v-if="!visiblePrices.length" class="empty-note">暂无价格版本</div>
          </div>
          <div class="price-add">
            <div class="unit-switch" role="tablist" aria-label="金额单位">
              <button v-for="unit in ['元', '万元']" :key="unit" type="button" role="tab" :aria-selected="priceUnit === unit" :class="{ 'is-active': priceUnit === unit }" :disabled="!canConfig" @click="togglePriceUnit(unit)">{{ unit }}</button>
            </div>
            <div class="price-field">
              <el-input-number v-model="newPriceAmount" :precision="priceUnit === '万元' ? 6 : 2" :step="priceUnit === '万元' ? 1 : 10000" :controls="false" :disabled="!canConfig" :class="{ 'field-invalid': !!priceErrors.amount }" :aria-invalid="!!priceErrors.amount" :aria-label="`新整机市场价（${priceUnit}）`" @change="validatePrice" />
              <div v-if="priceErrors.amount" class="field-error" role="alert">{{ priceErrors.amount }}</div>
            </div>
            <div class="date-field">
              <el-date-picker v-model="newPriceAt" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" format="YYYY-MM-DD HH:mm"
                :disabled="!canConfig" placeholder="选择生效时间" :class="{ 'field-invalid': !!priceErrors.time }" :aria-invalid="!!priceErrors.time" @change="validatePrice" />
              <div v-if="priceErrors.time" class="field-error" role="alert">{{ priceErrors.time }}</div>
            </div>
            <el-button type="primary" :disabled="!canConfig" @click="addPrice">新增版本</el-button>
          </div>
        </section>
      </div>
    </el-card>

    <el-card shadow="never" class="matrix-card">
      <template #header>
        <div class="matrix-head">
          <b>维保费率矩阵 · {{ selectedModel?.model_code || '未选型号' }}</b>
          <el-button v-if="canConfig && hasDrafts" type="primary" @click="saveDrafts">保存</el-button>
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
                  <div class="cell-input"><el-input-number :model-value="draftValue(band.code, level.code, true)" :step="1000" :controls="false" :class="{ 'field-invalid': !!cellError(band.code, level.code, true) }" :aria-invalid="!!cellError(band.code, level.code, true)"
                      :disabled="!canConfig" @change="stageCell(band.code, level.code, $event, true)" /><span>元/年/台</span></div>
                  <div v-if="cellError(band.code, level.code, true)" class="field-error" role="alert">{{ cellError(band.code, level.code, true) }}</div>
                  <div class="cell-unit">{{ effectiveCell(band.code, level.code).exception_reason || '仅此型号' }}</div>
                </template>
                <template v-else>
                  <div class="cell-input"><el-input-number :model-value="draftValue(band.code, level.code)" :class="{ 'field-invalid': !!cellError(band.code, level.code) }" :aria-invalid="!!cellError(band.code, level.code)" :step="0.05" :precision="4" :controls="false"
                      :disabled="!canConfig" placeholder="未配置" :aria-label="`${selectedModel?.model_code} ${band.label} ${level.name}费率`"
                      @change="stageCell(band.code, level.code, $event)" /><span>%</span></div>
                  <div v-if="cellError(band.code, level.code)" class="field-error" role="alert">{{ cellError(band.code, level.code) }}</div>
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

    <el-dialog append-to-body v-model="showLog" title="变更记录详情" width="min(900px, 94vw)">
      <div class="log-filters">
      <el-date-picker v-model="logRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" @change="logPage = 1" />
      <el-select v-model="logActor" clearable filterable placeholder="全部操作人" aria-label="筛选操作人" @change="logPage = 1"><el-option v-for="actor in logActors" :key="actor.key" :label="actor.name" :value="actor.key" /></el-select>
      <el-select v-model="logModel" clearable filterable placeholder="全部型号" aria-label="筛选型号" @change="logPage = 1"><el-option v-for="model in logModels" :key="model" :label="model" :value="model" /></el-select>
      </div>
      <el-table highlight-current-row row-key="id" :max-height="360" :data="pagedLogs" class="mt12" empty-text="暂无变更记录">
        <el-table-column label="变更时间（北京时间）" min-width="180"><template #default="{row}">{{ beijingTime(row.createdAt) }}</template></el-table-column>
        <el-table-column prop="actorName" label="操作人" min-width="100" />
        <el-table-column label="操作内容" min-width="180"><template #default="{row}">{{ logText(row.action) }}</template></el-table-column>
        <el-table-column label="型号 / 范围" min-width="120"><template #default="{row}">{{ row.modelCode || row.quoteNo || '报价配置' }}</template></el-table-column>
      </el-table>
      <el-pagination v-model:current-page="logPage" :page-size="10" :total="filteredLogs.length" layout="total, prev, pager, next" class="mt12" />
    </el-dialog>

    <el-dialog append-to-body v-model="priceHistoryVisible" :title="`型号历史版本 · ${selectedModel?.model_code || ''}`" width="min(900px, 94vw)">
      <div class="log-filters">
      <el-date-picker v-model="priceRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" @change="pricePage = 1" />
      <el-select v-model="priceCreator" clearable filterable placeholder="全部创建人" aria-label="筛选创建人" @change="pricePage = 1"><el-option v-for="creator in priceCreators" :key="creator" :label="creator" :value="creator" /></el-select>
      </div>
      <el-table highlight-current-row row-key="id" :max-height="360" :data="pagedPrices" class="mt12" empty-text="暂无价格版本">
        <el-table-column label="生效时间（北京时间）" min-width="180"><template #default="{row}">{{ beijingTime(row.effective_at) }}</template></el-table-column>
        <el-table-column label="市场价（万元）" min-width="130"><template #default="{row}">{{ wan(row.market_price_fen) }}</template></el-table-column>
        <el-table-column label="市场价（元）" min-width="150"><template #default="{row}">{{ fenToYuanText(row.market_price_fen) }}</template></el-table-column>
        <el-table-column label="状态" min-width="100"><template #default="{row}"><el-tag :type="priceStateType(row)">{{ row.priceStateLabel }}</el-tag></template></el-table-column>
        <el-table-column prop="created_by" label="创建人" min-width="100" />
      </el-table>
      <el-pagination v-model:current-page="pricePage" :page-size="10" :total="filteredPrices.length" layout="total, prev, pager, next" class="mt12" />
    </el-dialog>

    <el-dialog append-to-body v-model="importVisible" title="导入费率矩阵 / 整机市场价" width="min(760px, 94vw)">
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
        <el-table highlight-current-row :data="importPreview" size="small" class="mt12"><el-table-column prop="line" label="行" width="60"/><el-table-column prop="model" label="型号"/><el-table-column prop="cell" label="矩阵格"/><el-table-column prop="state" label="预检结果"/><el-table-column prop="message" label="说明" min-width="240"/></el-table>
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
import { computed, onMounted, onBeforeUnmount, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { UploadFilled, Refresh } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText, beijingTime, fenToWanText, priceInputToFen } from '@/quote-display'
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import * as XLSX from 'xlsx'
import { createRateWorkbook } from '@/lib/quote/rate-workbook'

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
const selectedPriceId = ref(null)
const priceErrors = ref({ amount: '', time: '' })
const cellServerErrors = ref({})
const priceCreator = ref('')
const priceCreators = computed(() => [...new Set(priceVersions.value.map(row => row.created_by || '未知创建人'))])
const showLog = ref(false)
const importVisible = ref(false), importStep = ref(0), importFile = ref('')
const importPreview = [
  { line:2, model:'B300', cell:'1–3 年 · 基础', state:'修改', message:'示例费率保持不变' },
  { line:3, model:'B300', cell:'4–5 年 · 基础', state:'修改', message:'示例费率 1.500% → 1.600%' },
  { line:5, model:'B300', cell:'1–3 年 · 尊享', state:'错误', message:'费率为空，不能提交' },
]
const priceUnit = ref('万元')
const newPriceAmount = ref(1800)
const drafts = ref({})
const hasDrafts = computed(() => Object.keys(drafts.value).length > 0)
const logRows = ref([]), logRange = ref(null), logPage = ref(1)
const priceHistoryVisible = ref(false), priceRange = ref(null), pricePage = ref(1)
const newPriceAt = ref(beijingTime(new Date(Date.now() + 86400000)))

const selectedModel = computed(() => models.value.find((m) => Number(m.id) === Number(modelId.value)))
const currentPrice = ref(null)
const visiblePrices = computed(() => priceVersions.value)
const inRange = (value, range) => !range?.length || (beijingTime(value).slice(0, 10) >= range[0] && beijingTime(value).slice(0, 10) <= range[1])
const logActor = ref(''), logModel = ref('')
const actorKey = (row) => String(row.actorId || row.actorName || '未知操作人')
const logActors = computed(() => [...new Map(logRows.value.map(row => [actorKey(row), { key: actorKey(row), name: row.actorName || '未知操作人' }])).values()])
const logModels = computed(() => [...new Set(logRows.value.map(row => row.modelCode || '报价配置').filter(Boolean))].sort())
const filteredLogs = computed(() => logRows.value.filter(row => inRange(row.createdAt, logRange.value) && (!logActor.value || actorKey(row) === logActor.value) && (!logModel.value || (row.modelCode || '报价配置') === logModel.value)))
const pagedLogs = computed(() => filteredLogs.value.slice((logPage.value - 1) * 10, logPage.value * 10))
const filteredPrices = computed(() => priceVersions.value.filter(row => inRange(row.effective_at, priceRange.value) && (!priceCreator.value || (row.created_by || '未知创建人') === priceCreator.value)))
const pagedPrices = computed(() => filteredPrices.value.slice((pricePage.value - 1) * 10, pricePage.value * 10))
function openLogs() {
  logRows.value = Mock.quoteOperationLogs().filter((row) => ['SAVE_RATE_CELL', 'SAVE_PRICE_VERSION', 'DELETE_PRICE_VERSION', 'RESTORE_QUOTE_DEFAULTS'].includes(row.action)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)) || b.id - a.id)
  logPage.value = 1
  showLog.value = true
}
function openPriceHistory() { priceCreator.value = ''; priceRange.value = null; pricePage.value = 1; priceHistoryVisible.value = true }
function togglePriceUnit(unit) {
  const fen = newPriceAmount.value == null ? null : priceInputToFen(newPriceAmount.value, priceUnit.value)
  priceUnit.value = unit
  newPriceAmount.value = fen == null ? null : fen / (priceUnit.value === '万元' ? 1000000 : 100)
}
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
const wan = fenToWanText
const dateTime = () => beijingTime(new Date())

function priceStateType(row) { return row.priceState === 'CURRENT' ? 'success' : row.priceState === 'PENDING' ? 'warning' : 'info' }
function updatePrices() {
  asof.value = beijingTime(new Date())
  if (!modelId.value) return
  const r = Mock.listPriceVersions(modelId.value, { asof: asof.value })
  if (r.code !== 200) return r
  const nextPrices = r.rows || []
  if (JSON.stringify(priceVersions.value) !== JSON.stringify(nextPrices)) priceVersions.value = nextPrices
  const nextCurrent = r.data?.currentPrice || null
  if (JSON.stringify(currentPrice.value) !== JSON.stringify(nextCurrent)) currentPrice.value = nextCurrent
  const matrix = Mock.listRateMatrix({ asof: asof.value })
  if (matrix.code === 200 && JSON.stringify(cells.value) !== JSON.stringify(matrix.data.cells)) cells.value = matrix.data.cells
  if (selectedPriceId.value && !priceVersions.value.some(row => row.id === selectedPriceId.value)) selectedPriceId.value = null
  return r
}
function loadPrices() {
  priceErrors.value = { amount: '', time: '' }
  const r = updatePrices()
  if (r && r.code !== 200) return ElMessage.error(r.msg)
  newPriceAmount.value = currentPrice.value ? Number(currentPrice.value.market_price_fen) / (priceUnit.value === '万元' ? 1000000 : 100) : null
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
  const r = Mock.listRateMatrix({ asof: beijingTime(new Date()) })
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
  const at = new Date(last.replace(' ', 'T') + '+08:00')
  at.setSeconds(at.getSeconds() + 1)
  return beijingTime(at)
}

function draftValue(band, level, fixed = false) {
  const key = `${band}|${level}`
  return key in drafts.value ? drafts.value[key].value : fixed ? fixedYuan(effectiveCell(band, level)) : ratePercent(effectiveCell(band, level))
}
function stageCell(band, level, value, fixed = false) {
  const original = fixed ? fixedYuan(effectiveCell(band, level)) : ratePercent(effectiveCell(band, level))
  const key = `${band}|${level}`
  delete cellServerErrors.value[key]
  if (value === original) delete drafts.value[key]
  else drafts.value[key] = { band, level, value, fixed }
}
function cellError(band, level, fixed = false) {
  const value = draftValue(band, level, fixed)
  if (value == null || value === '') return '未配置，请填写' + (fixed ? '固定单价' : '费率')
  if (!Number.isFinite(Number(value)) || Number(value) <= 0) return '请输入大于 0 的' + (fixed ? '单价' : '费率')
  if (!fixed && Number(value) > 10) return '费率不能超过 10%'
  return cellServerErrors.value[`${band}|${level}`] || ''
}
function saveDrafts() {
  const entries = Object.entries(drafts.value)
  if (entries.some(([, d]) => cellError(d.band, d.level, d.fixed))) return ElMessage.error('请先修正标红输入框中的问题')
  for (const [key, d] of entries) {
    const existing = effectiveCell(d.band, d.level)
    const r = Mock.saveRateCell({ modelId: Number(modelId.value), ageBand: d.band, levelCode: d.level,
      priceMode: d.fixed ? 'FIXED_UNIT_PRICE' : 'RATE_OF_LIST',
      ...(d.fixed ? { fixedUnitPriceFen: Math.round(Number(d.value) * 100) } : { rateE6: Math.round(Number(d.value) * 10000) }),
      exceptionReason: existing?.exception_reason || '按型号维护费率', effectiveAt: nextRateEffective(d.band, d.level) })
    if (r.code !== 200) { cellServerErrors.value[key] = r.msg; return ElMessage.error('费率未全部保存，请检查标红输入框；未保存修改已保留') }
    delete drafts.value[key]
  }
  ElMessage.success('费率已保存')
  load()
}
async function confirmDiscard() {
  if (!hasDrafts.value) return true
  try {
    await ElMessageBox.confirm('存在未保存的费率修改，继续将放弃这些修改。', '放弃未保存修改', { type: 'warning', confirmButtonText: '放弃修改', confirmButtonClass: 'el-button--danger', cancelButtonText: '继续编辑' })
    drafts.value = {}
    return true
  } catch { return false }
}
async function changeModel(value) {
  if (await confirmDiscard()) { modelId.value = value; loadPrices() }
}
async function refreshData() {
  if (!await confirmDiscard()) return
  loading.value = true
  try { await Mock.refreshQuoteData(); load(); ElMessage.success('已刷新最新数据') }
  catch (error) { ElMessage.error(error.message || '刷新失败'); loading.value = false }
}
onBeforeRouteLeave(confirmDiscard)
onBeforeRouteUpdate(confirmDiscard)

function validatePrice() {
  const fen = priceInputToFen(newPriceAmount.value, priceUnit.value)
  priceErrors.value = { amount: '', time: '' }
  if (newPriceAmount.value == null || !Number.isSafeInteger(fen) || fen <= 0) priceErrors.value.amount = '请输入大于 0 且精确到分的市场价'
  const at = newPriceAt.value
  if (!at || beijingTime(at) === '—') priceErrors.value.time = '请选择有效的生效时间'
  const earlierPending = priceVersions.value.some(row => row.priceState === 'PENDING' && row.effective_at < at)
  if (!priceErrors.value.amount && currentPrice.value && !earlierPending && fen === Number(currentPrice.value.market_price_fen)) priceErrors.value.amount = '最近待生效版本不能与当前市场价相同'
  return !priceErrors.value.amount && !priceErrors.value.time
}
async function addPrice() {
  updatePrices()
  if (!validatePrice()) return
  if (newPriceAt.value < beijingTime(new Date())) {
    try { await ElMessageBox.confirm('选择的生效时间早于当前时间，将改为本次提交时的当前时间生效。是否继续？', '生效时间提醒', { type: 'warning', confirmButtonText: '使用当前时间', cancelButtonText: '取消' }) }
    catch { return }
    newPriceAt.value = beijingTime(new Date())
  }
  const r = Mock.savePriceVersion({ modelId: Number(modelId.value), marketPriceFen: priceInputToFen(newPriceAmount.value, priceUnit.value), effectiveAt: newPriceAt.value })
  if (r.code !== 200) { priceErrors.value[r.field === 'effectiveAt' ? 'time' : 'amount'] = r.msg; return }
  newPriceAt.value = r.data.effective_at
  ElMessage.success(r.msg)
  load()
}
async function deletePrice(row) {
  selectedPriceId.value = row.id
  try { await ElMessageBox.confirm(`确认删除 ${beijingTime(row.effective_at)} 的待生效市场价？删除后不会按该版本生效。`, '删除待生效价格版本', { type: 'warning', confirmButtonText: '确认删除', confirmButtonClass: 'el-button--danger', cancelButtonText: '取消' }) }
  catch { return }
  const r = Mock.deletePriceVersion(row.id)
  if (r.code !== 200) { updatePrices(); return ElMessage.error(r.msg) }
  updatePrices()
  ElMessage.success(r.msg)
}
function exportCurrent() {
  const r = Mock.getRateMatrixExport({ modelId: Number(modelId.value), asof: beijingTime(new Date()) })
  if (r.code !== 200) return ElMessage.error(r.msg)
  XLSX.writeFile(createRateWorkbook(r.data), `维保费率版本_${r.data.modelCode}.xlsx`)
}

function restoreDefaults() {
  ElMessageBox.confirm('将恢复报价相关配置种子（型号、市场价、费率、维修代码、附页与折扣策略）；已有报价单与操作留痕不会删除。', '恢复默认配置', {
    type: 'error', confirmButtonClass: 'el-button--danger', confirmButtonText: '恢复配置', cancelButtonText: '取消',
  }).then(() => {
    const r = Mock.restoreQuoteDefaults()
    if (r.code !== 200) return ElMessage.error(r.msg)
    ElMessage.success(r.msg)
    drafts.value = {}
    load()
  }).catch(() => {})
}
function openImport() { importStep.value = 0; importFile.value = ''; importVisible.value = true }
function onImportFile(file) { importFile.value = file?.name || '' }
function finishImport() { importVisible.value = false; ElMessage.info('导入演示已结束；没有修改报价配置。') }

function logText(action) { return ({ CONTRACT_QUOTE_FROM_OPPORTUNITY:'登记商机签约并转合同', CREATE_QUOTE_REVISION:'生成了报价修订版', SAVE_QUOTE_AGE_BANDS:'更新使用年限并补全默认费率', SAVE_QUOTE_SERVICE_LEVELS:'更新档位并补全默认费率', SAVE_QUOTE_MAINTENANCE:'更新维保设置', SAVE_RATE_CELL: '修改了费率矩阵', SAVE_PRICE_VERSION: '新增了整机市场价版本', DELETE_PRICE_VERSION: '删除了待生效价格版本', RESTORE_QUOTE_DEFAULTS: '恢复了默认报价配置' })[action] || action }

let priceClock
onMounted(() => { load(); priceClock = setInterval(updatePrices, 1000) })
onBeforeUnmount(() => clearInterval(priceClock))
</script>

<style scoped>
.rate-page { display: flex; flex-direction: column; gap: 12px; }
.price-context { display: flex; gap: 12px; align-items: center; color: var(--c-muted); font-size: 12px; }
.price-context b { color: var(--c-primary); font-variant-numeric: tabular-nums; }
.version-amount { color: var(--c-primary); font-weight: 600; }
.history-button { margin-left: auto; }
.page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; padding: 4px 0 6px; }
.page-head h2 { margin: 0; color: var(--c-ink); font-size: 24px; font-weight: 650; letter-spacing: -.02em; }
.page-head p { margin: 7px 0 0; color: var(--c-muted); font-size: 14px; }
.page-head__actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
.page-head__actions :deep(.el-button + .el-button) { margin-left: 0; }
.filterbar { display: flex; align-items: center; gap: 10px; padding-bottom: 12px; border-bottom: 1px solid var(--c-line); flex-wrap: wrap; }
.right { margin-left: auto; }
.price-grid { display: grid; grid-template-columns: minmax(240px, 0.65fr) minmax(0, 1.35fr); gap: 12px; padding-top: 16px; }
.price-pane { min-width: 0; padding: 16px; border: 1px solid var(--c-line); border-radius: var(--c-radius); background: var(--c-fill-2); }
.pane-title { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; color: var(--c-ink-2); font-size: 13px; }
.pane-title span { color: var(--c-muted-2); font-size: 12px; }
.price-values { display: flex; align-items: flex-end; gap: 24px; flex-wrap: wrap; min-height: 76px; }
.price-values div { display: flex; flex-direction: column; gap: 5px; }
.price-values small { color: var(--c-muted); font-size: 11px; }
.price-values strong { color: var(--c-ink); font-size: 24px; }
.price-values em { color: var(--c-muted); font-size: 12px; font-style: normal; font-weight: 400; }
.price-values b,.price-values span { color: var(--c-ink-2); font-size: 14px; font-weight: 500; }
.price-history { max-height: 200px; overflow: auto; scrollbar-gutter: stable; }
.price-history__row { display: flex; align-items: center; gap: 10px; height: 40px; flex-shrink: 0; white-space: nowrap; box-sizing: border-box; border-bottom: 1px solid var(--c-line-2); color: var(--c-ink-2); font-size: 12px; }
.price-history__row time { color: #64748b; font-variant-numeric: tabular-nums; }
.price-history__row i { color: #0f766e; font-style: normal; }
.price-add { display: flex; align-items: flex-start; gap: 8px; margin-top: 12px; flex-wrap: nowrap; }
.price-add > * { flex-shrink: 0; }
.price-add :deep(.el-date-editor) { width: 205px; }
.unit-switch { height: 32px; box-sizing: border-box; align-items: stretch; display: inline-flex; gap: 2px; padding: 3px; border-radius: var(--c-pill); background: rgba(0, 0, 0, .05); align-self: flex-start; white-space: nowrap; }
.unit-switch button { border: 0; outline: 0; box-shadow: none; background: transparent; border-radius: var(--c-pill); padding: 0 12px; height: 26px; box-sizing: border-box; line-height: 26px; font: inherit; font-size: 13px; color: var(--c-muted); cursor: pointer; }
.unit-switch button.is-active { background: #fff; color: var(--c-ink); box-shadow: var(--c-shadow-xs); }
.unit-switch button:focus-visible { outline: 2px solid var(--c-primary); outline-offset: 1px; }
.unit-switch button:disabled { cursor: not-allowed; opacity: .6; }
.price-history__row { cursor: pointer; }
.price-history__row.is-selected { background: var(--el-color-primary-light-9); }
.price-history__row:focus-visible { outline: 2px solid var(--c-primary); outline-offset: -2px; }
.delete-price { margin-left: auto; }
.price-field { width: 132px; }
.date-field { width: 205px; }
.price-add > .el-button { margin-left: auto; align-self: flex-start; }
.field-error { color: var(--el-color-danger); font-size: 12px; line-height: 1.4; margin-top: 5px; }
.rate-page :deep(.field-invalid .el-input__wrapper), .rate-page :deep(.el-input__wrapper.field-invalid) { box-shadow: 0 0 0 1px var(--el-color-danger) inset !important; }
.log-filters { display: flex; flex-wrap: wrap; gap: 10px; }
.log-filters :deep(.el-select) { width: 165px; }
.log-filters :deep(.el-date-editor) { flex: 0 0 300px; width: 300px; max-width: 100%; }
.price-card :deep(.el-card__body) { padding: 20px 22px; }
.price-values .current-wan strong { color: var(--c-primary); }
.price-values .current-yuan b { color: #0f766e; }
.price-values .current-effective span { color: #b45309; }
.price-add :deep(.el-date-editor) { width: 205px; }
.price-add :deep(.el-input-number) { width: 132px; }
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
@media (max-width: 1200px) { .price-add { flex-wrap: wrap; } }
@media (max-width: 960px) { .price-grid { grid-template-columns: 1fr; } .right { margin-left: 0; width: 100%; } }
@media (max-width: 680px) { .page-head { flex-direction: column; } .page-head h2 { font-size: 20px; } .log-row { flex-direction: column; gap: 3px; } }
</style>
