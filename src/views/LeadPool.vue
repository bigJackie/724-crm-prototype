<template>
  <div>
    <LeadCreate v-if="createOpen" @saved="load" @close="closeCreate" />
    <!-- 筛选 -->
    <el-card shadow="never" class="mb12" data-guide="pool-filter">
      <el-form :inline="true" size="small" class="filter">
        <el-form-item v-if="query.activity_id" label="关联活动">
          <el-tag closable @close="clearActivity">{{ activityName || ('#' + query.activity_id) }}</el-tag>
        </el-form-item>
        <el-form-item label="一级来源">
          <el-select v-model="query.source_l1" placeholder="全部" clearable style="width: 150px" @change="onL1Change">
            <el-option v-for="d in enums.sourceL1" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="query.status" placeholder="全部" clearable style="width: 130px">
            <el-option v-for="s in enums.leadStatus" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input v-model="query.keyword" placeholder="客户/联系人/电话/信用代码" clearable style="width: 210px" @keyup.enter="reload" />
        </el-form-item>
        <template v-if="advanced">
        <el-form-item label="二级来源">
          <el-select v-model="query.source_l2" placeholder="全部" clearable style="width: 150px">
            <el-option v-for="d in l2Options" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="省份">
          <el-select v-model="query.province_code" placeholder="全部" clearable style="width: 120px" @change="query.city_code = ''">
            <el-option v-for="p in enums.regions" :key="p.value" :label="p.label" :value="p.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="城市">
          <el-select v-model="query.city_code" placeholder="全部" clearable style="width: 120px">
            <el-option v-for="c in cityOptions" :key="c.value" :label="c.label" :value="c.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="所属行业">
          <el-select v-model="query.industry" placeholder="全部" clearable style="width: 140px">
            <el-option v-for="d in enums.industry" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="客户类型">
          <el-select
            v-model="query.customer_type"
            :placeholder="enums.customerTypes.length ? '全部' : '未配置'"
            clearable
            style="width: 140px"
          >
            <el-option v-for="d in enums.customerTypes" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
          <router-link v-if="!enums.customerTypes.length" to="/settings" class="cfg-link">去维护</router-link>
        </el-form-item>
        <el-form-item label="商机判断">
          <el-select v-model="query.opportunity_flag" placeholder="全部" clearable style="width: 130px">
            <el-option v-for="f in enums.oppFlag" :key="f.value" :label="f.label" :value="f.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="成交结果">
          <el-select v-model="query.dealResult" placeholder="全部" clearable style="width: 110px">
            <el-option label="赢单" value="WIN" />
            <el-option label="丢单" value="LOSE" />
          </el-select>
        </el-form-item>
        <el-form-item label="获取时间">
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            value-format="YYYY-MM-DD"
            start-placeholder="开始"
            end-placeholder="结束"
            style="width: 230px"
          />
        </el-form-item>
        <el-form-item>
          <el-checkbox v-model="query.firstFollowOverdue">仅看首跟超期</el-checkbox>
        </el-form-item>
        </template>
        <el-form-item label-width="0">
          <el-button type="primary" :icon="Search" @click="reload">搜索</el-button>
          <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
          <el-button link type="primary" @click="advanced = !advanced">
            {{ advanced ? '收起筛选' : '更多筛选' }}<span v-if="advancedCount" class="filter-count">{{ advancedCount }}</span>
          </el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <!-- 列表 -->
    <el-card shadow="never">
      <template #header>
        <div class="card-head card-head--end">
          <div class="head-actions" data-guide="pool-toolbar">
            <el-button :icon="Download" :loading="exporting" :disabled="!can('lead.export')" @click="doExport">导出</el-button>
            <el-button v-if="can('lead.assign')" :icon="Share" :disabled="!selection.length" @click="openBatchAssign">
              批量分配{{ selection.length ? `（${selection.length}）` : '' }}
            </el-button>
            <el-popover placement="bottom-end" :width="220" trigger="click">
              <template #reference><el-button :icon="Operation">列设置</el-button></template>
              <el-checkbox-group v-model="visibleCols" class="col-list">
                <el-checkbox v-for="c in optionalCols" :key="c.key" :value="c.key">{{ c.label }}</el-checkbox>
              </el-checkbox-group>
            </el-popover>
            <el-button v-if="can('lead.create')" type="primary" :icon="Plus" @click="goCreate">新增线索</el-button>
          </div>
        </div>
      </template>

      <el-table highlight-current-row :data="rows" size="small" border row-key="leadId" v-loading="loading" data-guide="pool-table" @selection-change="onSelectionChange">
        <el-table-column v-if="can('lead.assign')" type="selection" width="42" :selectable="(r) => r.status === 'PENDING_ASSIGN'" />
        <el-table-column label="客户 / 行业 / 区域" min-width="200" show-overflow-tooltip>
          <template #default="{ row }">
            <div class="lead-cell-main"><LeadNameCell :row="row" /></div>
            <div v-if="row.industryName" class="lead-cell-industry">{{ row.industryName }}</div>
            <div v-if="row.provinceName || row.cityName" class="lead-cell-sub">{{ [row.provinceName, row.cityName].filter(Boolean).join(' ') }}</div>
          </template>
        </el-table-column>
        <el-table-column label="线索编号" width="112" prop="leadCode" class-name="mono" show-overflow-tooltip />
        <el-table-column label="一级来源" width="104">
          <template #default="{ row }">{{ row.sourceL1Name || '—' }}</template>
        </el-table-column>
        <el-table-column label="联系人 / 电话" width="130" show-overflow-tooltip>
          <template #default="{ row }">
            <div>{{ row.contactName || '—' }}</div>
            <div v-if="row.contactMobile" class="lead-cell-sub">{{ row.contactMobile }}</div>
          </template>
        </el-table-column>
        <el-table-column v-if="show('sourceL2')" label="二级来源" width="112">
          <template #default="{ row }">{{ row.sourceL2Name || '—' }}</template>
        </el-table-column>
        <el-table-column v-if="show('activity')" label="关联活动" width="160" show-overflow-tooltip>
          <template #default="{ row }">{{ row.activityName || '—' }}</template>
        </el-table-column>
        <el-table-column v-if="show('customerType')" label="客户类型" width="100">
          <template #default="{ row }">{{ row.customerTypeName || '—' }}</template>
        </el-table-column>
        <el-table-column label="状态" width="98" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="row.statusTagType">{{ row.statusName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="成交结果" width="118" align="center">
          <template #default="{ row }">
            <template v-if="row.dealResult">
              <el-tag size="small" :type="row.dealResult === 'WIN' ? 'success' : 'info'">{{ row.dealResultName }}</el-tag>
              <div v-if="row.dealResult === 'WIN'" class="deal-amount">{{ money(row.signedAmount) }}</div>
            </template>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="商机判断" width="100" align="center">
          <template #default="{ row }">
            <span :class="row.opportunity_flag === 1 ? 'ok' : 'muted'">{{ row.oppFlagName || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="负责人" width="80">
          <template #default="{ row }">{{ row.ownerName || '未分配' }}</template>
        </el-table-column>
        <el-table-column v-if="show('lastFollow')" label="最近跟进" width="150">
          <template #default="{ row }">{{ row.lastFollowTime || '—' }}</template>
        </el-table-column>
        <el-table-column label="下次跟进" width="164">
          <template #default="{ row }">
            <span class="nowrap" :class="isOverdue(row.nextFollowTime) ? 'overdue' : ''">{{ row.nextFollowTime || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="show('firstFollow')" label="首跟时限" width="150">
          <template #default="{ row }">
            <span :class="row.firstFollowOverdue ? 'overdue' : ''">{{ row.first_follow_deadline || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column v-if="show('creator')" label="录入人" width="88">
          <template #default="{ row }">{{ row.create_by_name }}</template>
        </el-table-column>
        <el-table-column v-if="show('acq')" label="获取时间" width="150">
          <template #default="{ row }">{{ row.acquisition_time }}</template>
        </el-table-column>
        <el-table-column label="操作" width="172" fixed="right" class-name="op-col">
          <template #default="{ row }">
            <el-button link type="primary" @click="goDetail(row)">档案</el-button>
            <el-button v-if="row.actions.ASSIGN" link type="primary" @click="openAssign(row)">分配</el-button>
            <el-button v-if="row.actions.CLOSE" link type="danger" @click="openClose(row)">关闭</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        class="pager"
        background
        layout="total, sizes, prev, pager, next, jumper"
        :total="total"
        v-model:current-page="query.pageNum"
        v-model:page-size="query.pageSize"
        :page-sizes="[10, 20, 50]"
        @current-change="load"
        @size-change="reload"
      />
    </el-card>

    <!-- 分配弹窗 -->
    <el-dialog append-to-body v-model="assignVisible" :title="assignForm.batch ? `批量分配 ${assignForm.ids.length} 条` : '分配线索'" width="460px">
      <el-form label-width="90px">
        <el-form-item label="线索">
          <span>{{ assignTarget.customerName }}</span>
        </el-form-item>
        <el-form-item label="接收人" required>
          <el-select v-model="assignForm.owner_user_id" placeholder="选择销售" style="width: 100%">
            <el-option
              v-for="s in salesStaff"
              :key="s.userId"
              :label="`${s.name}（${s.dept} · ${s.region}）`"
              :value="s.userId"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="分配说明">
          <el-input v-model="assignForm.remark" type="textarea" :rows="2" placeholder="为什么派给他（会进分配日志）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="assignVisible = false">取消</el-button>
        <el-button type="primary" @click="doAssign">{{ assignForm.batch ? '确认分配' : '确定分配' }}</el-button>
      </template>
    </el-dialog>

    <!-- 关闭弹窗 -->
    <el-dialog append-to-body v-model="closeVisible" title="关闭线索" width="480px">

      <el-form label-width="90px">
        <el-form-item label="关闭原因" required>
          <el-select v-model="closeForm.close_reason" placeholder="请选择" style="width: 100%">
            <el-option v-for="r in enums.closeReason" :key="r.value" :label="r.label" :value="r.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="说明" required>
          <el-input v-model="closeForm.close_remark" type="textarea" :rows="3" placeholder="具体情况" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="closeVisible = false">取消</el-button>
        <el-button type="danger" @click="doClose">确定关闭</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { canCap } from '@/permissions'
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Refresh, Plus, Share, Operation, Download } from '@element-plus/icons-vue'
import Mock, { toExportAoa, EXPORT_FIELDS } from '@/mock'
import LeadNameCell from './components/LeadNameCell.vue'
import LeadCreate from './LeadCreate.vue'
import * as XLSX from 'xlsx'

const router = useRouter()
const route = useRoute()

/* 按钮能力：真正拦截在 mock 层，这里只决定「能不能点」 */
const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

const enums = ref({
  sourceL1: [], sourceL2: [], leadStatus: [], industry: [], customerTypes: [],
  oppFlag: [], regions: [], closeReason: [], staff: [],
})
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const selection = ref([])
const exporting = ref(false)
const createOpen = ref(false)

watch(() => route.query.create === '1', (requested, wasRequested) => {
  if (requested && can('lead.create')) createOpen.value = true
  else if (wasRequested) createOpen.value = false
}, { immediate: true })

/* 可选列：默认关闭，勾上才显示。18 列全开在 1330px 容器里会被压成一条缝 */
const optionalCols = [
  { key: 'sourceL2', label: '二级来源' },
  { key: 'activity', label: '关联活动' },
  { key: 'customerType', label: '客户类型' },
  { key: 'lastFollow', label: '最近跟进' },
  { key: 'firstFollow', label: '首跟时限' },
  { key: 'creator', label: '录入人' },
  { key: 'acq', label: '获取时间' },
]
const visibleCols = ref([])
const show = (k) => visibleCols.value.includes(k)
const dateRange = ref([])
const advanced = ref(false)
const advancedCount = computed(() => {
  let n = 0
  ;['source_l2', 'province_code', 'city_code', 'industry', 'customer_type', 'opportunity_flag', 'dealResult'].forEach((k) => { if (query[k]) n += 1 })
  if (dateRange.value && dateRange.value.length === 2) n += 1
  if (query.firstFollowOverdue) n += 1
  return n
})

const query = reactive({
  source_l1: '', source_l2: '', status: '', province_code: '', city_code: '',
  industry: '', customer_type: '', opportunity_flag: '', keyword: '', dealResult: '', activity_id: null,
  firstFollowOverdue: false, pageNum: 1, pageSize: 10,
})
const activityName = ref('')

const assignVisible = ref(false)
const assignTarget = ref({})
const assignForm = reactive({ owner_user_id: null, remark: '', batch: false, ids: [] })

const closeVisible = ref(false)
const closeTarget = ref({})
const closeForm = reactive({ close_reason: '', close_remark: '' })

const l2Options = computed(() => {
  if (!query.source_l1) return enums.value.sourceL2
  return enums.value.sourceL2.filter((x) => x.parent === query.source_l1)
})

const cityOptions = computed(() => {
  const p = enums.value.regions.find((x) => x.value === query.province_code)
  return p ? p.children : []
})

/** 只有销售角色能接线索；把市场/商务也列出来会让分配动作在业务上说不通 */
const salesStaff = computed(() => (enums.value.staff || []).filter((s) => ['SALES', 'SALES_DIRECTOR', 'ASSISTANT'].includes(s.role)))

function isOverdue(t) {
  if (!t) return false
  return String(t) < new Date().toISOString().slice(0, 19).replace('T', ' ')
}

const money = (v) => '¥' + (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })

function clearActivity() {
  query.activity_id = null
  activityName.value = ''
  const next = { ...route.query }
  delete next.activity_id
  delete next.activityName
  router.replace({ path: route.path, query: next, hash: route.hash })
  reload()
}

function buildQuery() {
  const q = { ...query }
  if (dateRange.value && dateRange.value.length === 2) {
    q.startDate = dateRange.value[0]
    q.endDate = dateRange.value[1]
  }
  if (!q.firstFollowOverdue) delete q.firstFollowOverdue
  return q
}

function load() {
  loading.value = true
  const r = Mock.listLeads(buildQuery())
  rows.value = r.rows || []
  total.value = r.total || 0
  loading.value = false
}

function reload() {
  query.pageNum = 1
  load()
}

function resetQuery() {
  Object.assign(query, {
    source_l1: '', source_l2: '', status: '', province_code: '', city_code: '',
    industry: '', customer_type: '', opportunity_flag: '', keyword: '', dealResult: '', activity_id: null,
    firstFollowOverdue: false, pageNum: 1, pageSize: 10,
  })
  dateRange.value = []
  activityName.value = ''
  const next = { ...route.query }
  delete next.dealResult
  delete next.activity_id
  delete next.activityName
  router.replace({ path: route.path, query: next, hash: route.hash })
  load()
}

function onL1Change() {
  query.source_l2 = ''
}

function onSelectionChange(v) {
  selection.value = v
}

function goCreate() {
  if (can('lead.create')) createOpen.value = true
}

function closeCreate() {
  createOpen.value = false
  if (route.query.create !== '1') return
  const queryWithoutCreate = { ...route.query }
  delete queryWithoutCreate.create
  router.replace({ path: route.path, query: queryWithoutCreate, hash: route.hash })
}
function goDetail(row) {
  router.push({ name: 'lead-detail', params: { id: row.leadId } })
}

function openAssign(row) {
  assignTarget.value = row
  assignForm.owner_user_id = null
  assignForm.remark = ''
  assignForm.batch = false
  assignForm.ids = []
  assignVisible.value = true
}

function doAssign() {
  if (!assignForm.owner_user_id) return ElMessage.warning('请选择接收人')

  /* 批量：逐条提交并汇总。一条失败不能整批回滚 ——
     业务上「9 条成功 1 条失败」比「全域失败」有用得多，失败原因也要能看见。 */
  if (assignForm.batch) {
    let ok = 0
    const fails = []
    assignForm.ids.forEach((id) => {
      const r = Mock.assignLead(id, { owner_user_id: assignForm.owner_user_id, remark: assignForm.remark })
      if (r.code === 200) ok += 1
      else fails.push(`LD${id}：${r.msg}`)
    })
    if (fails.length) {
      ElMessageBox.alert(
        `成功 ${ok} 条，失败 ${fails.length} 条\n${fails.join('\n')}`,
        '批量分配结果',
        { type: ok ? 'warning' : 'error' }
      )
    } else {
      ElMessage.success(`已分配 ${ok} 条`)
    }
    assignVisible.value = false
    selection.value = []
    load()
    return
  }

  const r = Mock.assignLead(assignTarget.value.leadId, {
    owner_user_id: assignForm.owner_user_id,
    remark: assignForm.remark,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  assignVisible.value = false
  load()
}

function openBatchAssign() {
  if (!selection.value.length) return ElMessage.warning('请先勾选线索')
  ElMessageBox.confirm(
    `将对已勾选的 ${selection.value.length} 条「待分配」线索执行分配，请选择接收人。`,
    '批量分配',
    { type: 'info' }
  )
    .then(() => {
      /* 只勾了「待分配」的行（表格的 selectable 已限制），这里存下真实 id 列表 */
      const ids = selection.value.map((x) => x.leadId)
      assignTarget.value = { customerName: `已勾选 ${ids.length} 条` }
      assignForm.owner_user_id = null
      assignForm.remark = ''
      assignForm.batch = true
      assignForm.ids = ids
      assignVisible.value = true
    })
    .catch(() => {})
}

function openClose(row) {
  closeTarget.value = row
  closeForm.close_reason = ''
  closeForm.close_remark = ''
  closeVisible.value = true
}

function doClose() {
  const r = Mock.closeLead(closeTarget.value.leadId, {
    from_status: closeTarget.value.status,
    close_reason: closeForm.close_reason,
    close_remark: closeForm.close_remark,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  closeVisible.value = false
  load()
}

/** 导出当前筛选结果的全部行（不是当前页）—— 用户点导出是想拿全量，不是拿 10 条 */
function doExport() {
  exporting.value = true
  try {
    const r = Mock.listLeads({ ...buildQuery(), pageNum: 1, pageSize: 100000 })
    const rows = r.rows || []
    if (!rows.length) {
      ElMessage.warning('当前筛选条件下没有数据')
      return
    }
    const ws = XLSX.utils.aoa_to_sheet(toExportAoa(rows))
    ws['!cols'] = EXPORT_FIELDS.map((f) => ({ wch: f.width || 16 }))
    const wb = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(wb, ws, '线索')
    const d = new Date()
    const p2 = (n) => String(n).padStart(2, '0')
    XLSX.writeFile(wb, `线索列表_${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.xlsx`)
    ElMessage.success(`已导出 ${rows.length} 条`)
  } finally {
    exporting.value = false
  }
}

/* 工作台点指标会带 ?status=xxx / ?firstFollowOverdue=true 跳进来，
   这里必须接住 —— 否则「点击可直接处理」只跳页不筛选，用户还得自己再选一遍 */
function applyRouteQuery() {
  const q = route.query || {}
  if (q.status) query.status = q.status
  if (q.opportunity_flag) query.opportunity_flag = q.opportunity_flag
  if (q.industry) query.industry = q.industry
  if (q.customer_type) query.customer_type = q.customer_type
  if (String(q.firstFollowOverdue) === 'true') query.firstFollowOverdue = true
  if (q.keyword) query.keyword = q.keyword
  /* 渠道贡献下钻：来源/活动/成交结果/时间范围必须接住，否则会落到无条件的全量列表 */
  if (q.source_l1) query.source_l1 = q.source_l1
  if (q.source_l2) query.source_l2 = q.source_l2
  if (q.province_code) query.province_code = q.province_code
  if (q.owner_user_id) query.owner_user_id = q.owner_user_id
  if (q.activity_id) {
    query.activity_id = q.activity_id
    activityName.value = String(q.activityName || '')
  }
  if (q.dealResult) {
    query.dealResult = String(q.dealResult).toUpperCase()
    advanced.value = true
  }
  if (q.startDate && q.endDate) {
    dateRange.value = [String(q.startDate), String(q.endDate)]
    advanced.value = true
  }
}

onMounted(() => {
  const e = Mock.enums()
  enums.value = e.data
  applyRouteQuery()
  // 打开列表时先结算超时流转（惰性方案：不引入定时任务）
  const a = Mock.autoSettle()
  if (a.data && a.data.settled) ElMessage.info(a.msg)
  load()
})
</script>

<style scoped>
.filter {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
}
.filter :deep(.el-form-item) {
  margin-bottom: 10px;
  margin-right: 0;
}
.head-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.head-actions > :deep(.el-button + .el-button) {
  margin-left: 0;
}
.lead-cell-main {
  font-weight: 600;
}
.lead-cell-industry {
  color: var(--el-text-color-regular);
  font-size: 13px;
  line-height: 1.4;
}
.lead-cell-sub {
  color: var(--c-muted);
  font-size: 12px;
  line-height: 1.4;
}
.ok {
  color: #67c23a;
}
.cfg-link {
  margin-left: 6px;
  font-size: 12px;
  color: var(--c-primary);
  text-decoration: none;
}
.filter-count {
  display: inline-block;
  min-width: 16px;
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 8px;
  background: var(--el-color-primary-light-9);
  color: var(--c-primary);
  font-size: 11px;
  line-height: 16px;
  text-align: center;
}
.nowrap {
  white-space: nowrap;
}
.deal-amount {
  margin-top: 2px;
  font-size: 12px;
  color: var(--c-muted);
  white-space: nowrap;
}
/* 操作列三个文字按钮要在一行里，换行会让行高抖动 */
:deep(.op-col .cell) {
  white-space: nowrap;
  padding-left: 4px;
  padding-right: 4px;
}
:deep(.op-col .el-button.is-link) {
  margin-left: 0;
  padding: 0 5px;
}
.card-head--end {
  justify-content: flex-end;
}
.col-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
