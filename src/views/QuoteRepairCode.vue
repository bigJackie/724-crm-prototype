<template>
  <div>
    <el-alert
      v-if="!canConfig"
      class="mb12"
      type="info"
      :closable="false"
      show-icon
      title="只读：当前角色没有「维护维修报价代码」权限。新增与停用请联系销售负责人或系统管理员。"
    />

    <el-card shadow="never" class="mb12" data-guide="repair-codes">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">维修报价代码</span>
          <div class="head-acts">
            <span class="muted">维修单只能按代码取价；改价 = 追加版本，旧版本保留</span>
            <el-button v-if="canConfig" type="primary" size="small" :icon="Plus" @click="openCreate">新增报价代码</el-button>
          </div>
        </div>
      </template>

      <el-empty v-if="loadError" :description="loadError">
        <el-button @click="load">重试</el-button>
      </el-empty>

      <template v-else>
        <el-table v-loading="loading" :data="rows" size="small" border>
          <el-table-column label="报价代码" width="204">
            <template #default="{ row }">
              <span class="mono">{{ row.repair_code }}</span>
              <span v-if="row.demoValue" class="demo">演示值</span>
            </template>
          </el-table-column>
          <el-table-column label="故障现象" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">{{ row.fault_symptom || '—' }}</template>
          </el-table-column>
          <el-table-column label="参考价（含税）" width="140" align="right">
            <template #default="{ row }">{{ fenToYuanText(row.std_price_fen) }}</template>
          </el-table-column>
          <el-table-column label="工期（天）" width="110" align="center">
            <template #default="{ row }">
              {{ row.work_days_min || row.work_days_max ? `${row.work_days_min || '—'}–${row.work_days_max || '—'}` : '—' }}
            </template>
          </el-table-column>
          <el-table-column label="生效时点" width="152">
            <template #default="{ row }">{{ row.effective_at || '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="96">
            <template #default="{ row }">
              <el-tag size="small" :type="row.status === 'ENABLED' ? 'success' : 'info'" effect="plain">
                {{ row.status === 'ENABLED' ? '启用中' : '已停用' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="canConfig" label="操作" width="132" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="openEdit(row)">改价</el-button>
              <el-button v-if="row.status === 'ENABLED'" link type="danger" @click="retire(row)">停用</el-button>
            </template>
          </el-table-column>
          <template #empty>
            <div v-if="!loading" class="empty">还没有维修报价代码，点右上「新增报价代码」创建。</div>
          </template>
        </el-table>
        <div class="muted foot-tip">共 {{ rows.length }} 条（含历史停用版本）。停用的代码不会出现在报价单的维修行下拉里。</div>
      </template>
    </el-card>

    <!-- 新增 / 改价：都是追加一版 -->
    <el-dialog v-model="dlg.visible" :title="dlg.title" width="520px">
      <el-form label-width="104px" :model="dlg">
        <el-form-item label="报价代码" required>
          <el-input v-model="dlg.repairCode" :disabled="dlg.editing" placeholder="AXNV-系列-子系统-4 位流水，如 AXNV-H-SXMS-0009" />
        </el-form-item>
        <el-form-item label="故障现象" required>
          <el-input v-model="dlg.faultSymptom" placeholder="客户看得懂的现象描述，至少 2 字" />
        </el-form-item>
        <el-form-item label="标准价（元）" required>
          <el-input-number v-model="dlg.priceYuan" :min="0.01" :step="500" :precision="2" style="width: 100%" />
          <div class="muted form-tip">参考价（含税），维修单行金额 = 本价 × 折扣 × 数量</div>
        </el-form-item>
        <el-form-item label="生效时点">
          <el-date-picker v-model="dlg.effectiveAt" type="date" value-format="YYYY-MM-DD" :disabled-date="beforeToday" style="width: 100%" />
          <div class="muted form-tip">只能选今天或以后；保存即生效，旧版本保留在列表里</div>
        </el-form-item>
        <el-alert
          type="warning"
          :closable="false"
          show-icon
          title="保存会追加一个新版本，旧版本标为已停用但不删除：已发出的报价单还引用着它。"
        />
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" :loading="dlg.saving" @click="submit">追加版本</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
/* 维修报价代码 —— 维修单离开这张表就没法录（维修行只能按代码取价）。
 *
 * 与费率矩阵同一套规矩：
 *  · 改价 = 追加版本（插新行），不就地改 —— 历史单引用的价格不能跟着变；
 *  · 停用 ≠ 删除：停用后该代码不再出现在报价下拉里，报价报 Q-1001；
 *  · 权限 `quote.config`，销售只读（按钮不渲染）。
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import { fenToYuanText } from '@/quote-display'
import { todayStr, dateToStr } from '@/date'

const meRole = (Mock.crmMe().data || {}).role
const canConfig = canCap(meRole, 'quote.config')

const rows = ref([])
const loading = ref(false)
const loadError = ref('')

const dlg = reactive({
  visible: false,
  saving: false,
  editing: false,
  title: '新增维修报价代码',
  repairCode: '',
  faultSymptom: '',
  priceYuan: 0,
  effectiveAt: '',
})

const beforeToday = (d) => dateToStr(d) < todayStr()

function load() {
  loading.value = true
  loadError.value = ''
  const r = Mock.listRepairCodes()
  loading.value = false
  if (r.code !== 200) {
    rows.value = []
    loadError.value = r.msg
    return ElMessage.error(r.msg)
  }
  rows.value = r.rows || []
}

function openCreate() {
  dlg.editing = false
  dlg.title = '新增维修报价代码'
  dlg.repairCode = ''
  dlg.faultSymptom = ''
  dlg.priceYuan = 0
  dlg.effectiveAt = todayStr()
  dlg.saving = false
  dlg.visible = true
}

function openEdit(row) {
  dlg.editing = true
  dlg.title = `追加版本 · ${row.repair_code}`
  dlg.repairCode = row.repair_code
  dlg.faultSymptom = row.fault_symptom || ''
  dlg.priceYuan = Number(row.std_price_fen || 0) / 100
  dlg.effectiveAt = todayStr()
  dlg.saving = false
  dlg.visible = true
}

function submit() {
  dlg.saving = true
  const r = Mock.saveRepairCode({
    repairCode: dlg.repairCode,
    faultSymptom: dlg.faultSymptom,
    stdPriceFen: Math.round(Number(dlg.priceYuan || 0) * 100),
    effectiveAt: dlg.effectiveAt || todayStr(),
  })
  dlg.saving = false
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg)
  dlg.visible = false
  load()
}

function retire(row) {
  ElMessageBox.prompt(
    `停用后「${row.repair_code} · ${row.fault_symptom}」的<所有启用版本>都会失效，报价里不再可选、取价报 Q-1001；`
      + '已有报价单不受影响（历史版本保留）。请填停用原因：',
    '停用维修报价代码',
    {
      type: 'warning',
      confirmButtonText: '确认停用',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputPlaceholder: '如：该故障项并入其他代码 / 价格策略调整',
      inputValidator: (v) => (String(v || '').trim().length >= 2 ? true : '请填写原因（至少 2 个字）'),
    }
  )
    .then(({ value }) => {
      const r = Mock.retireRepairCode({ repairCode: row.repair_code, reason: String(value || '').trim() })
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

onMounted(load)
</script>

<style scoped>
.head-acts {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.demo {
  margin-left: 6px;
  font-size: 11px;
  color: var(--c-muted-2);
  white-space: nowrap;
}
.form-tip {
  margin-top: 4px;
  line-height: 1.5;
}
.empty {
  padding: 18px 0;
  color: var(--c-muted-2);
  font-size: 13px;
}
.foot-tip {
  margin-top: 10px;
}
</style>
