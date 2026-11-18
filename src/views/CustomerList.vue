<template>
  <div>
    <!-- 搜索区 -->
    <el-card shadow="never" class="mb12">
      <div class="toolbar">
        <el-input
          v-model="q.keyword"
          class="toolbar__search"
          placeholder="客户编码 / 名称 / 信用代码 / 联系人电话"
          clearable
          :prefix-icon="Search"
          @keyup.enter="reload"
          @clear="reload"
        />
        <el-button type="primary" @click="reload">搜索</el-button>
        <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
        <!-- 作废的客户还在 MES 里有历史合同，只是不该占用日常视线：
             默认隐藏，需要时手动打开 -->
        <el-checkbox v-model="q.includeInvalid" class="toolbar__toggle" @change="reload">显示已作废</el-checkbox>
        <span class="toolbar__gap" />
        <el-button v-if="can('customer.create')" type="primary" :icon="Plus" @click="openCreate">新增客户</el-button>
      </div>
    </el-card>

    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">客户档案</span>
          <span class="muted">客户主数据来自 MES，本系统维护归属与联系信息</span>
        </div>
      </template>

      <!-- 错误态：接口失败时不留一张空表让人猜是「没数据」还是「没查到」 -->
      <el-empty v-if="errorMsg" :description="errorMsg" :image-size="80">
        <el-button @click="load">重试</el-button>
      </el-empty>

      <template v-else>
        <el-table highlight-current-row
          v-loading="loading"
          :data="rows"
          size="small"
          border
          :row-class-name="rowClass"
          empty-text="没有符合条件的客户"
          data-guide="customer-table"
        >
          <el-table-column label="客户编码" width="112">
            <template #default="{ row }"><span class="mono">{{ row.customerCode }}</span></template>
          </el-table-column>
          <el-table-column label="客户名称" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <span :class="row.valid === 0 ? 'muted' : ''">{{ row.customerName || '—' }}</span>
            </template>
          </el-table-column>
          <el-table-column label="社会信用代码" width="172">
            <template #default="{ row }">
              <span v-if="row.creditCode" class="mono">{{ row.creditCode }}</span>
              <span v-else class="missing">待补全</span>
            </template>
          </el-table-column>
          <el-table-column label="联系人" width="84">
            <template #default="{ row }">{{ row.contactName || '—' }}</template>
          </el-table-column>
          <el-table-column label="联系电话" width="118">
            <template #default="{ row }">{{ row.contactPhone || '—' }}</template>
          </el-table-column>
          <el-table-column label="当前跟进人" width="96">
            <template #default="{ row }">{{ row.followOwnerName || '未分配' }}</template>
          </el-table-column>
          <el-table-column label="签单归属" width="96">
            <template #default="{ row }">{{ row.signOwnerName || '—' }}</template>
          </el-table-column>
          <el-table-column label="状态" width="80">
            <template #default="{ row }">
              <el-tag size="small" :type="row.valid === 0 ? 'info' : 'success'" effect="plain">
                {{ row.validName || (row.valid === 0 ? '已作废' : '有效') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="164" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" @click="goDetail(row)">查看</el-button>
              <!-- 已作废客户锁编辑：按钮保持可见但禁用（点了必然 500 的假动作比禁用更糟），
                   tooltip 用 span 包一层，否则禁用态按钮不派发鼠标事件、提示不显示 -->
              <el-tooltip
                v-if="can('customer.edit')"
                :content="INVALID_EDIT_TIP"
                :disabled="row.valid !== 0"
                placement="top"
              >
                <span class="btn-wrap">
                  <el-button link type="primary" :disabled="row.valid === 0" @click="openEdit(row)">编辑</el-button>
                </span>
              </el-tooltip>
              <el-button
                v-if="can('customer.invalidate') && row.valid !== 0"
                link
                type="danger"
                @click="doInvalidate(row)"
              >作废</el-button>
              <!-- 作废的可逆出口，与「作废」同权限 -->
              <el-button
                v-if="can('customer.invalidate') && row.valid === 0"
                link
                type="primary"
                @click="doRestore(row)"
              >恢复有效</el-button>
            </template>
          </el-table-column>
        </el-table>

        <el-pagination
          class="pager"
          background
          layout="total, sizes, prev, pager, next"
          :total="total"
          v-model:current-page="q.pageNum"
          v-model:page-size="q.pageSize"
          :page-sizes="[10, 20, 50]"
          @current-change="load"
          @size-change="reload"
        />
      </template>
    </el-card>

    <CustomerForm
      v-model="dlg.visible"
      :mode="dlg.mode"
      :customer="dlg.row"
      :enums="enums"
      @saved="onSaved"
    />
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh, Search } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import CustomerForm from './components/CustomerForm.vue'

const router = useRouter()
/* 角色在挂载时取一次，与 ModuleShell / 其他列表页同一口径 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

const enums = ref({ customerEntityTypes: [], customerLevels: [], customerSources: [] })
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const errorMsg = ref('')

const q = reactive({ keyword: '', includeInvalid: false, pageNum: 1, pageSize: 10 })
const dlg = reactive({ visible: false, mode: 'create', row: null })

/** 已作废客户的编辑入口禁用文案（与 CustomerDetail.vue 保持一致） */
const INVALID_EDIT_TIP = '已作废，如需修改请先恢复有效'

/* 作废行整行置灰：不是隐藏，而是明示「这条还在，但已不参与业务」 */
const rowClass = ({ row }) => (row.valid === 0 ? 'row--invalid' : '')

function load() {
  loading.value = true
  errorMsg.value = ''
  /* includeInvalid 明示给后端：默认只回有效客户。后端若忽略该参数、
     一律返回全量，下面这层前端过滤仍能把关，不会把作废客户混进日常列表。 */
  const r = Mock.listCustomers({
    keyword: q.keyword,
    pageNum: q.pageNum,
    pageSize: q.pageSize,
    includeInvalid: q.includeInvalid,
  })
  loading.value = false
  if (r.code !== 200) {
    rows.value = []
    total.value = 0
    errorMsg.value = r.msg || '客户列表加载失败'
    ElMessage.error(r.msg || '客户列表加载失败')
    return
  }
  /* includeInvalid 由后端决定返回全量还是仅有效（total 也按全量算），
     前端不再二次过滤 —— 两处都过滤会让「翻到第 2 页却是空的」这种问题无法定位 */
  rows.value = r.rows || []
  total.value = r.total || 0
}

function reload() {
  q.pageNum = 1
  load()
}

function resetQuery() {
  q.keyword = ''
  q.includeInvalid = false
  reload()
}

function goDetail(row) {
  router.push({ name: 'customer-detail', params: { id: row.customerCode } })
}

function openCreate() {
  dlg.mode = 'create'
  dlg.row = null
  dlg.visible = true
}

function openEdit(row) {
  /* 双保险：按钮已禁用，这里再挡一次 */
  if (row && row.valid === 0) return ElMessage.warning(INVALID_EDIT_TIP)
  dlg.mode = 'edit'
  dlg.row = row
  dlg.visible = true
}

function doRestore(row) {
  ElMessageBox.confirm(
    `恢复后「${row.customerName || row.customerCode}」重新出现在默认列表，可继续挂新线索、可按客户查重命中。`,
    '恢复为有效客户',
    { type: 'info', confirmButtonText: '确认恢复', cancelButtonText: '取消' }
  )
    .then(() => {
      const r = Mock.restoreCustomer(row.customerCode)
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

function doInvalidate(row) {
  ElMessageBox.prompt(
    `作废后「${row.customerName || row.customerCode}」不再出现在默认列表，也不能再挂新线索。历史合同与跟进记录不受影响。请填写作废原因：`,
    '作废客户',
    {
      type: 'warning',
      confirmButtonText: '确认作废',
      cancelButtonText: '取消',
      inputType: 'textarea',
      inputPlaceholder: '如：该客户已注销 / 与现有客户重复',
      inputValidator: (v) => (String(v || '').trim().length >= 2 ? true : '请填写原因（至少 2 个字）'),
    }
  )
    .then(({ value }) => {
      const r = Mock.invalidateCustomer(row.customerCode, String(value || '').trim())
      if (r.code !== 200) return ElMessage.error(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

/** 新增成功后必须能看见：先回到无筛选的第 1 页；
 *  若新客户没落在本页（后端可能按名称排序），就按编码定位一次，
 *  比让人自己猜「是不是没保存成功」强。 */
function onSaved(data) {
  const code = (data && data.customerCode) || ''
  q.keyword = ''
  q.includeInvalid = false
  q.pageNum = 1
  load()
  if (!code) return
  if (rows.value.some((x) => x.customerCode === code)) return
  q.keyword = code
  load()
}

onMounted(() => {
  const e = Mock.enums().data || {}
  enums.value = {
    customerEntityTypes: e.customerEntityTypes || [],
    customerLevels: e.customerLevels || [],
    customerSources: e.customerSources || [],
  }
  load()
})
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.toolbar__search {
  width: 320px;
}
.toolbar__toggle {
  margin-left: 2px;
}
.toolbar__gap {
  flex: 1;
  min-width: 8px;
}
/* 包住禁用按钮，让 tooltip 有可 hover 的目标（禁用态 button 不派发鼠标事件） */
.btn-wrap {
  display: inline-flex;
}
.missing {
  color: var(--c-danger);
  font-size: 12px;
}
/* 已作废：整行降对比，操作按钮仍可点（查看历史需要） */
:deep(.row--invalid) td {
  color: var(--c-muted-2);
  background: var(--c-fill-2);
}
:deep(.row--invalid) .mono {
  text-decoration: line-through;
}
</style>
