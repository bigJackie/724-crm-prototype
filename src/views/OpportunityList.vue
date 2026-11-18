<template>
  <div>
    <el-card shadow="never" class="mb12">
      <el-form :inline="true" size="default">
        <el-form-item label="阶段">
          <el-select v-model="q.stage" clearable placeholder="全部" style="width: 130px">
            <el-option v-for="s in enums.oppStage" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="q.status" clearable placeholder="全部" style="width: 120px">
            <el-option v-for="s in enums.oppStatus" :key="s.value" :label="s.label" :value="s.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="统计时段">
          <el-date-picker v-model="dateRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始" end-placeholder="结束" style="width: 230px" />
        </el-form-item>
        <el-form-item label="负责人">
          <el-select v-model="q.owner_user_id" clearable placeholder="全部" style="width: 140px">
            <el-option v-for="st in enums.staff" :key="st.userId" :label="st.name" :value="st.userId" />
          </el-select>
        </el-form-item>
        <el-form-item label="关键词">
          <el-input v-model="q.keyword" placeholder="商机名称/编号" clearable style="width: 180px" @keyup.enter="reload" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="reload">查询</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-row :gutter="12" class="mb12" data-guide="opp-stats">
      <el-col v-for="c in cards" :key="c.key" :xs="12" :sm="8" :md="3">
        <el-card shadow="never" class="stat">
          <div class="stat__label">{{ c.label }}</div>
          <div class="stat__value">{{ c.value }}</div>
        </el-card>
      </el-col>
    </el-row>
    <div class="muted mb12">统计时段按商机创建时间筛选；汇总与列表使用相同的阶段、状态、负责人和关键词条件。成单率＝赢单 ÷（赢单＋丢单）。</div>

    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">商机列表</span>
          
        </div>
      </template>

      <el-table highlight-current-row :data="rows" size="small" border v-loading="loading" data-guide="opp-table">
        <!-- 空态要分清「本来就没有」和「不归你看」：商机列表已按角色裁范围，
             助理/工程师看到 0 条时，写「暂无商机」会让人以为系统里真没有 -->
        <template #empty>
          <div v-if="!loading" class="opp-empty" data-guide="opp-empty">{{ emptyText }}</div>
        </template>
        <el-table-column prop="opp_no" label="商机编号" width="150" />
        <el-table-column prop="opp_name" label="商机名称" min-width="220" show-overflow-tooltip />
        <el-table-column label="来源线索" width="100">
          <template #default="{ row }">
            <el-button v-if="row.lead_id" link type="primary" @click="goLead(row)">{{ row.leadCode }}</el-button>
            <span v-else>—</span>
          </template>
        </el-table-column>
        <el-table-column label="阶段" width="100">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ row.stageName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.statusTagType">{{ row.statusName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="金额" width="130" align="right">
          <template #default="{ row }">¥{{ (row.amount || 0).toLocaleString() }}</template>
        </el-table-column>
        <el-table-column label="合同金额" width="126" align="right">
          <template #default="{ row }">
            <span v-if="row.hasContract">¥{{ (row.contract_amount || 0).toLocaleString() }}</span>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="订单号" width="132">
          <template #default="{ row }"><span class="mono">{{ row.order_no || '—' }}</span></template>
        </el-table-column>
        <el-table-column prop="expect_sign_date" label="预计签约" width="106" />
        <el-table-column prop="ownerName" label="负责人" width="86" />
        <el-table-column label="操作" width="90" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" @click="goDetail(row)">详情</el-button>
          </template>
        </el-table-column>
      </el-table>

      <el-pagination
        v-if="total"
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
    </el-card>

  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Search } from '@element-plus/icons-vue'
import Mock from '@/mock'

const router = useRouter()
const enums = ref({ oppStage: [], oppStatus: [] })
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const summary = ref({})
const q = reactive({ stage: '', status: '', keyword: '', owner_user_id: null, pageNum: 1, pageSize: 10 })
const dateRange = ref([])
/* 后端只在「范围内一条都没有」时给 emptyReason；有数据或筛选筛空时该字段不出现。
   以前这里还有一段「按角色猜」，字段上线后删掉了 —— 猜出来的是第二套判断，
   角色一变（比如助理改成能看全部）就会说反话。 */
const emptyReason = ref('')

const hasFilter = computed(() =>
  !!(q.stage || q.status || q.keyword || q.owner_user_id || (dateRange.value && dateRange.value.length))
)
/* 「暂无商机」= 系统里真的没有；「暂无可查看的商机」= 有，但不在你名下。
   这两句不能混用：说成前者，用户会以为数据没了，转头找管理员报障。
   来源只有一个 —— 后端的 emptyReason；页面不再按角色推断。 */
const EMPTY_OUT_OF_SCOPE = '暂无可查看的商机。商机按负责人分配，如需查看请联系销售负责人。'
const emptyText = computed(() => {
  if (hasFilter.value) return '没有符合条件的商机，换个筛选条件试试。'
  if (emptyReason.value === 'NO_DATA') return '暂无商机。系统里还没有商机记录。'
  if (emptyReason.value === 'OUT_OF_SCOPE') return EMPTY_OUT_OF_SCOPE
  /* 无字段 = 有数据或筛选筛空（筛选已在上面处理），只剩「确实没有」这一种 */
  return '暂无商机。系统里还没有商机记录。'
})

const rangeQuery = () => {
  const [s, e] = dateRange.value || []
  return s ? { startDate: s, endDate: e } : {}
}

const cards = computed(() => {
  const s = summary.value || {}
  return [
    { key: 'total', label: '商机总数', value: s.total ?? 0 },
    { key: 'open', label: '进行中', value: s.open ?? 0 },
    { key: 'win', label: '赢单', value: s.win ?? 0 },
    { key: 'lose', label: '丢单', value: s.lose ?? 0 },
    { key: 'winRate', label: '成单率', value: (s.winRate ?? 0) + '%' },
    { key: 'openAmount', label: '在谈金额', value: '¥' + (s.openAmount ?? 0).toLocaleString() },
    { key: 'contractAmount', label: '合同金额', value: '¥' + (s.contractAmount ?? 0).toLocaleString() },
  ]
})

function load() {
  loading.value = true
  const filters = { ...q, ...rangeQuery() }
  const r = Mock.listOpportunities(filters)
  rows.value = r.rows || []
  total.value = r.total || 0
  emptyReason.value = r.emptyReason || ''
  summary.value = Mock.reportOpportunity(filters).data || {}
  loading.value = false
}

function reload() {
  q.pageNum = 1
  load()
}

function goDetail(row) {
  router.push({ name: 'opp-detail', params: { id: row.oppId } })
}
function goLead(row) {
  router.push({ name: 'lead-detail', params: { id: row.lead_id } })
}

onMounted(() => {
  enums.value = Mock.enums().data
  load()
})
</script>

<style scoped>
.stat {
  text-align: center;
}
.stat :deep(.el-card__body) {
  padding: 12px 6px;
}
.stat__label {
  font-size: 12px;
  color: #909399;
}
.stat__value {
  font-size: 20px;
  font-weight: 600;
}
.mt12 {
  margin-top: 12px;
}
/* 空态一行字，上下留白与报价单列表对齐 */
.opp-empty {
  padding: 16px 0;
  color: var(--c-muted-2);
  font-size: 13px;
  line-height: 1.5;
}
</style>
