<template>
  <div>
    <!-- 只读提示：销售能看不能改（按钮直接不渲染，不置灰） -->
    <el-alert
      v-if="!canConfig"
      class="mb12"
      type="info"
      :closable="false"
      show-icon
      title="只读：当前角色没有「维护费率矩阵」权限。报价前可在这里确认当前生效费率，改价请联系销售负责人或系统管理员。"
    />

    <el-alert
      class="mb12"
      type="warning"
      :closable="false"
      show-icon
      title="修改费率只影响此后新建或重新保存的报价单，已发出的单据金额不变。"
      description="每次改价都是追加一个新版本，旧版本保留；停用的版本也不删除，因为已发出的单据还引用着它。"
      data-guide="rate-caliber"
    />

    <!-- 当前口径 -->
    <el-card shadow="never" class="mb12">
      <div class="head">
        <div class="head__left">
          <span class="card-head__title">维保费率矩阵</span>
          <span class="muted">行 = 使用年限区间，列 = 服务档位；单价 = 整机价 × 费率 × 年限 × 数量</span>
        </div>
        <div class="head__right muted">
          取价基准时点 {{ asof || '—' }}
          <el-button class="ml8" size="small" :icon="Refresh" @click="load">刷新</el-button>
        </div>
      </div>
    </el-card>

    <el-card v-loading="loading" shadow="never" class="mb12" data-guide="rate-matrix">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">全局默认费率</span>
          <span class="muted">每格显示当前生效那一版的费率 · 生效时点 · 第几版；「vN」点开看历史</span>
        </div>
      </template>

      <el-empty v-if="loadError" :description="loadError">
        <el-button @click="load">重试</el-button>
      </el-empty>

      <div v-else class="matrix-scroll">
      <table class="matrix">
        <thead>
          <tr>
            <th class="matrix__corner">使用年限</th>
            <th v-for="lv in levels" :key="lv.code">{{ lv.name }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="band in ageBands" :key="band.code">
            <th class="matrix__rowhead">{{ band.label }}</th>
            <td v-for="lv in levels" :key="lv.code">
              <div class="cell">
                <div class="cell__price" :class="{ 'cell__price--empty': !cellOf(0, band.code, lv.code).effective }">
                  {{ priceText(cellOf(0, band.code, lv.code)) }}
                </div>
                <div class="cell__meta">
                  <el-popover
                    v-if="cellOf(0, band.code, lv.code).versionCount"
                    placement="bottom"
                    :width="440"
                    trigger="click"
                  >
                    <template #reference>
                      <el-button link type="primary" size="small" title="查看历史版本">
                        v{{ versionOf(cellOf(0, band.code, lv.code)) }} · 共 {{ cellOf(0, band.code, lv.code).versionCount }} 版
                      </el-button>
                    </template>
                    <div class="hist">
                      <div class="hist__title">历史版本（新的在上）</div>
                      <div v-for="h in cellOf(0, band.code, lv.code).history" :key="h.id" class="hist__row">
                        <div class="hist__line">
                          <span class="hist__v">v{{ h.version_no }}</span>
                          <span class="hist__at">{{ h.effective_at }}</span>
                          <span class="hist__price">{{ rawPriceText(h) }}</span>
                          <el-tag size="small" :type="histState(h, cellOf(0, band.code, lv.code)).type" effect="plain">
                            {{ histState(h, cellOf(0, band.code, lv.code)).label }}
                          </el-tag>
                        </div>
                        <div class="hist__actor">{{ traceText(h) }}</div>
                      </div>
                      <div class="hist__tip">停用的版本不会被删除：已发出的报价单还指着它当时的价。</div>
                    </div>
                  </el-popover>
                  <span v-else class="muted">从未配置</span>
                  <span v-if="!cellOf(0, band.code, lv.code).effective && cellOf(0, band.code, lv.code).versionCount" class="muted">
                    · 当前无生效
                  </span>
                </div>
                <div v-if="cellOf(0, band.code, lv.code).effective" class="cell__at muted">
                  生效 {{ dateOnly(cellOf(0, band.code, lv.code).effective.effective_at) }}
                </div>
                <div v-if="canConfig" class="cell__acts">
                  <el-button link type="primary" size="small" @click="openEdit(cellOf(0, band.code, lv.code), band)">改价</el-button>
                  <el-button
                    v-if="cellOf(0, band.code, lv.code).effective"
                    link
                    type="danger"
                    size="small"
                    @click="retire(cellOf(0, band.code, lv.code), band, lv)"
                  >停用</el-button>
                </div>
              </div>
            </td>
          </tr>
        </tbody>
      </table>
      </div>
    </el-card>

    <!-- 型号例外 -->
    <el-card shadow="never" data-guide="rate-exceptions">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">型号级例外</span>
          <span class="muted">型号级例外优先于全局档；改动同样按「追加版本」处理</span>
        </div>
      </template>
      <el-empty v-if="!exceptionCells.length" description="当前没有型号级例外" :image-size="70" />
      <el-table v-else :data="exceptionCells" size="small" border>
        <el-table-column label="型号" width="90">
          <template #default="{ row }"><span class="mono">{{ row.modelCode || '—' }}</span></template>
        </el-table-column>
        <el-table-column label="年限区间" width="100">
          <template #default="{ row }">{{ bandLabel(row.ageBand) }}</template>
        </el-table-column>
        <el-table-column label="档位" width="100">
          <template #default="{ row }">{{ levelName(row.levelCode) }}</template>
        </el-table-column>
        <el-table-column label="当前价" min-width="210">
          <template #default="{ row }">
            <span :class="{ muted: !row.effective }">{{ priceText(row) }}</span>
          </template>
        </el-table-column>
        <el-table-column label="生效时点" width="132">
            <template #default="{ row }">{{ row.effective ? dateOnly(row.effective.effective_at) : '—' }}</template>
        </el-table-column>
        <el-table-column label="版本" width="84">
          <template #default="{ row }">
            <el-popover v-if="row.versionCount" placement="left" :width="440" trigger="click">
              <template #reference>
                <el-button link type="primary" size="small">v{{ versionOf(row) }}</el-button>
              </template>
              <div class="hist">
                <div class="hist__title">历史版本（新的在上）</div>
                <div v-for="h in row.history" :key="h.id" class="hist__row">
                  <div class="hist__line">
                    <span class="hist__v">v{{ h.version_no }}</span>
                    <span class="hist__at">{{ h.effective_at }}</span>
                    <span class="hist__price">{{ rawPriceText(h) }}</span>
                    <el-tag size="small" :type="histState(h, row).type" effect="plain">
                      {{ histState(h, row).label }}
                    </el-tag>
                  </div>
                  <div class="hist__actor">{{ traceText(h) }}</div>
                </div>
              </div>
            </el-popover>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="例外原因" min-width="220" show-overflow-tooltip>
          <template #default="{ row }">{{ (row.effective && row.effective.exception_reason) || '—' }}</template>
        </el-table-column>
        <el-table-column v-if="canConfig" label="操作" width="110">
          <template #default="{ row }">
            <el-button link type="primary" @click="openEdit(row, bandOf(row.ageBand))">改价</el-button>
            <el-button v-if="row.effective" link type="danger" @click="retire(row, bandOf(row.ageBand), { code: row.levelCode, name: levelName(row.levelCode) })">停用</el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 改价：追加一版，不覆盖旧值 -->
    <el-dialog v-model="dlg.visible" :title="dlg.title" width="520px">
      <el-form label-width="112px" :model="dlg">
        <el-form-item label="归属">
          <span>{{ dlg.modelId ? `${dlg.modelCode}（型号级例外）` : '全局默认' }} · {{ bandLabel(dlg.ageBand) }} · {{ dlg.levelName }}</span>
        </el-form-item>
        <el-form-item label="计价方式">
          <el-radio-group v-model="dlg.priceMode">
            <el-radio value="RATE_OF_LIST">按整机价费率</el-radio>
            <el-radio value="FIXED_UNIT_PRICE">固定单价</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="dlg.priceMode === 'RATE_OF_LIST'" label="费率（%）" required>
          <el-input-number v-model="dlg.ratePercent" :min="0.0001" :max="10" :step="0.1" :precision="4" style="width: 100%" />
          <div class="muted form-tip">10000 = 整机价的 1%，上限 10%；1.000% 表示按整机价收 1%</div>
        </el-form-item>
        <el-form-item v-else label="固定单价（元）" required>
          <el-input-number v-model="dlg.fixedYuan" :min="0.01" :step="1000" :precision="2" style="width: 100%" />
        </el-form-item>
        <el-form-item v-if="dlg.modelId" label="例外原因" required>
          <el-input v-model="dlg.exceptionReason" placeholder="为什么这个型号不走全局费率（至少 2 字）" />
        </el-form-item>
        <el-form-item label="生效时点">
          <el-date-picker
            v-model="dlg.effectiveAt"
            type="date"
            value-format="YYYY-MM-DD"
            :disabled-date="beforeToday"
            style="width: 100%"
          />
          <div class="muted form-tip">只能选今天或以后；保存即生效，旧版本保留在历史里</div>
        </el-form-item>
        <el-alert
          type="warning"
          :closable="false"
          show-icon
          title="保存会追加一个新版本，不会改掉原价；已发出的报价单金额不受影响，新建的报价单按新价算。"
        />
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" :loading="dlg.saving" @click="submitEdit">追加版本</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
/* 维保费率矩阵 —— 报价取价的依据。
 *
 * 三条设计口径（改代码前先看）：
 *  1. **改价 = 追加版本**：绝不就地改旧行。已发出的报价单引用的是当时的版本，
 *     就地改会让「历史单的钱」跟着变。所以按钮叫「追加版本」，提示也这么写。
 *  2. **停用 ≠ 删除 ≠ 填 0**：停用后该档位报价直接 Q-1001（无价格，不兜底）；
 *     填 0 会算出一张 0 元单，更糟。确认框里把后果写死。
 *  3. **显示值只用后端给的 `effective.rateText`**：那是「配置页看到的价 = 报价用的价」
 *     的唯一保证。历史版本只有原始值，用「百分数/固定单价」这类不歧义的读法展示。
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText } from '@/quote-display'
import { todayStr, dateToStr } from '@/date'

const meRole = (Mock.crmMe().data || {}).role
const canConfig = canCap(meRole, 'quote.config')

const loading = ref(false)
const loadError = ref('')
const asof = ref('')
const cells = ref([])
const ageBands = ref([])
const levels = ref([])

/* 单元格索引：全局格 modelId=0，例外格按 modelId 区分 */
const keyOf = (modelId, ageBand, levelCode) => `${modelId}|${ageBand}|${levelCode}`
const cellMap = computed(() => {
  const m = {}
  cells.value.forEach((c) => { m[keyOf(c.modelId, c.ageBand, c.levelCode)] = c })
  return m
})
const cellOf = (modelId, ageBand, levelCode) => cellMap.value[keyOf(modelId, ageBand, levelCode)] || {
  modelId, modelCode: '', ageBand, levelCode, effective: null, versionCount: 0, history: [],
}
const exceptionCells = computed(() => cells.value.filter((c) => Number(c.modelId) !== 0))

const bandLabel = (code) => {
  const hit = ageBands.value.find((b) => b.code === code)
  return hit ? hit.label : code
}
const bandOf = (code) => ({ code, label: bandLabel(code) })
const levelName = (code) => {
  const hit = levels.value.find((l) => l.code === code)
  return hit ? hit.name : code
}

/* 当前生效版本：价格用后端 rateText，版本号取那一行的 version_no */
const priceText = (cell) => (cell && cell.effective ? cell.effective.rateText || '—' : '未配置')
const dateOnly = (value) => String(value || '').slice(0, 10) || '—'
const versionOf = (cell) => {
  if (!cell) return ''
  if (cell.effective && cell.effective.version_no) return cell.effective.version_no
  return cell.versionCount || 0
}

/** 只取 MM-DD HH:mm：弹层里不需要年份，秒也没人看 */
const shortTime = (t) => {
  const s0 = String(t || '')
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s0)
  if (m) return `${m[2]}-${m[3]} ${m[4]}:${m[5]}`
  return s0 || '—'
}

/**
 * 版本留痕：费率是钱的源头，出争议第一个问题就是「谁改的、谁停的、为什么」。
 * 停用的版本带 retired_by / retired_at / retire_reason（后端停用时逐行写入），
 * 没停用的版本只有 created_by。
 */
const traceText = (h) => {
  if (!h) return '—'
  if (h.status !== 'ACTIVE') {
    const who = h.retired_by || '—'
    const when = shortTime(h.retired_at)
    const why = h.retire_reason ? `，原因：${h.retire_reason}` : ''
    return `${who} 停用于 ${when}${why}`
  }
  return `${h.created_by || '—'} 改于 ${shortTime(h.created_at)}`
}

/* 历史行的状态标签：ACTIVE 只说明「没被停用」，不代表「正在被用」——
   被新版本覆盖的旧值仍该读作「历史版本」，否则用户会以为有两版同时在生效 */
const histState = (row, cell) => {
  if (row.status !== 'ACTIVE') return { label: '已停用', type: 'info' }
  const cur = cell && cell.effective
  if (cur && Number(cur.id) === Number(row.id)) return { label: '当前生效', type: 'success' }
  return { label: '历史版本', type: 'info' }
}

/* 历史行只有原始值：费率按百分数、固定单价按金额显示。
   不拼「整机价 × 0.01（1.000%）」那种整句 —— 那是后端的格式，页面复刻就成了第二份文案。 */
const rawPriceText = (row) => {
  if (!row) return '—'
  /* 后端给 history 每行也带了 rateText（与 effective 同一个 rateTextOf），
     直接显示整句；只有老数据没这个字段时才退回原始值读法。 */
  if (row.rateText) return row.rateText
  if (row.price_mode === 'FIXED_UNIT_PRICE') return `固定单价 ${fenToYuanText(row.fixed_unit_price_fen)}`
  const pct = Number(row.rate_e6) / 10000
  return `费率 ${Number(pct.toFixed(4))}%`
}

function load() {
  loading.value = true
  loadError.value = ''
  const e = Mock.quoteEnums()
  if (e.code === 200) {
    const d = e.data || {}
    ageBands.value = (d.rateAxis && d.rateAxis.ageBands) || []
    levels.value = (d.rateAxis && d.rateAxis.levels) || d.levels || []
  } else {
    ElMessage.error(e.msg)
  }
  const r = Mock.listRateMatrix({})
  loading.value = false
  if (r.code !== 200) {
    loadError.value = r.msg
    cells.value = []
    return ElMessage.error(r.msg)
  }
  asof.value = (r.data && r.data.asof) || ''
  cells.value = (r.data && r.data.cells) || []
}

/* ---------- 改价（追加版本） ---------- */
const dlg = reactive({
  visible: false,
  saving: false,
  title: '追加费率版本',
  modelId: 0,
  modelCode: '',
  ageBand: '',
  levelCode: '',
  levelName: '',
  priceMode: 'RATE_OF_LIST',
  ratePercent: 1,
  fixedYuan: 0,
  exceptionReason: '',
  effectiveAt: '',
})

function openEdit(cell, band) {
  const eff = cell.effective || {}
  dlg.modelId = Number(cell.modelId) || 0
  dlg.modelCode = cell.modelCode || ''
  dlg.ageBand = cell.ageBand
  dlg.levelCode = cell.levelCode
  dlg.levelName = levelName(cell.levelCode)
  dlg.priceMode = eff.price_mode || 'RATE_OF_LIST'
  dlg.ratePercent = eff.rate_e6 ? Number((Number(eff.rate_e6) / 10000).toFixed(4)) : 1
  dlg.fixedYuan = eff.fixed_unit_price_fen ? Number(eff.fixed_unit_price_fen) / 100 : 0
  dlg.exceptionReason = eff.exception_reason || ''
  dlg.effectiveAt = todayStr()
  dlg.title = `追加费率版本 · ${bandLabel(cell.ageBand)} · ${levelName(cell.levelCode)}`
  dlg.saving = false
  dlg.visible = true
}

/* 生效时点只允许今天及以后：给过去时间后端会按「不得早于上一条」拒，
   与其让人填了再报错，不如一开始就选不了 */
const beforeToday = (d) => dateToStr(d) < todayStr()

function submitEdit() {
  const payload = {
    modelId: dlg.modelId,
    ageBand: dlg.ageBand,
    levelCode: dlg.levelCode,
    priceMode: dlg.priceMode,
    effectiveAt: dlg.effectiveAt || todayStr(),
  }
  if (dlg.priceMode === 'RATE_OF_LIST') {
    payload.rateE6 = Math.round(Number(dlg.ratePercent || 0) * 10000)
  } else {
    payload.fixedUnitPriceFen = Math.round(Number(dlg.fixedYuan || 0) * 100)
  }
  if (dlg.modelId) payload.exceptionReason = dlg.exceptionReason
  dlg.saving = true
  const r = Mock.saveRateCell(payload)
  dlg.saving = false
  if (r.code !== 200) return ElMessage.error(r.msg)
  /* 后端 msg 已经是「已追加费率版本 v2（2026-11-11 起生效）」，直接用 —— 不自己拼版本号 */
  ElMessage.success(r.msg)
  dlg.visible = false
  load()
}

/* ---------- 停用 ---------- */
function retire(cell, band, level) {
  ElMessageBox.prompt(
    `停用后「${bandLabel(band.code)} · ${level.name}」这一档的<所有版本>都会失效，`
      + '报价会直接失败（Q-1001 无价格，不会回落到更早的旧价）。'
      + '已发出的报价单不受影响，因为历史版本不删。请填停用原因：',
    '停用该档费率',
    {
      type: 'warning',
      confirmButtonText: '确认停用',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputPlaceholder: '如：该档位已下线 / 价格策略调整',
      inputValidator: (v) => (String(v || '').trim().length >= 2 ? true : '请填写原因（至少 2 个字）'),
    }
  )
    .then(({ value }) => {
      const r = Mock.retireRateCell({
        modelId: Number(cell.modelId) || 0,
        ageBand: cell.ageBand,
        levelCode: cell.levelCode,
        reason: String(value || '').trim(),
      })
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

onMounted(load)
</script>

<style scoped>
.head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.head__left {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.head__right {
  display: flex;
  align-items: center;
  font-size: 12px;
}
.ml8 {
  margin-left: 8px;
}
.form-tip {
  margin-top: 4px;
  line-height: 1.5;
}

/* ---------------- 矩阵表 ---------------- */
.matrix {
  width: 100%;
  border-collapse: separate;
  border-spacing: 6px;
  table-layout: fixed;
}
.matrix th {
  font-size: 12px;
  font-weight: 500;
  color: var(--c-muted);
  padding: 6px 8px;
  text-align: left;
}
.matrix__corner {
  width: 110px;
}
.matrix__rowhead {
  vertical-align: top;
  padding-top: 14px !important;
  color: var(--c-ink-2) !important;
  font-weight: 600 !important;
}
.cell {
  background: var(--c-fill-2);
  border: 1px solid var(--c-line-2);
  border-radius: var(--c-radius-sm);
  padding: 10px 12px;
  min-height: 92px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.cell__price {
  font-size: 13px;
  font-weight: 500;
  color: var(--c-ink);
  line-height: 1.45;
}
.cell__price--empty {
  color: var(--c-muted-2);
  font-weight: 400;
}
.cell__meta {
  font-size: 11.5px;
}
.cell__at {
  font-size: 11px;
}
.cell__acts {
  margin-top: auto;
  display: flex;
  gap: 10px;
}
.cell__acts :deep(.el-button.is-link) {
  min-height: 26px;
  padding: 0 7px;
  border-radius: 6px;
}
.cell__meta :deep(.el-button.is-link) {
  min-height: 24px;
  padding: 0 6px;
  border-radius: 6px;
}

/* 历史弹层 */
.hist {
  font-size: 12px;
}
.hist__title {
  font-weight: 600;
  margin-bottom: 6px;
}
.hist__row {
  padding: 6px 0;
  border-bottom: 1px dashed var(--c-line-2);
}
.hist__line {
  display: flex;
  align-items: center;
  gap: 8px;
}
/* 谁改/谁停：单起一行，原因写全（不塞 title 里） */
.hist__actor {
  margin-top: 3px;
  padding-left: 42px;
  color: var(--c-muted-2);
  font-size: 11.5px;
  line-height: 1.45;
}
.hist__v {
  width: 34px;
  color: var(--c-muted);
}
.hist__at {
  width: 132px;
  color: var(--c-muted);
  font-variant-numeric: tabular-nums;
}
.hist__price {
  flex: 1;
}

.hist__tip {
  margin-top: 8px;
  color: var(--c-muted-2);
  font-size: 11.5px;
  line-height: 1.5;
}

@media (max-width: 900px) {
  .matrix-scroll { overflow-x: auto; }
  .matrix { min-width: 980px; }
}
</style>
