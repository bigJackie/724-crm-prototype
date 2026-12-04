<template>
  <div>
    <el-card shadow="never" class="mb12">
      <div class="report-filters">
        <el-date-picker v-if="isTrend" v-model="trendRange" type="monthrange" value-format="YYYY-MM"
          start-placeholder="开始月份" end-placeholder="结束月份" />
        <el-date-picker v-else v-model="range" type="daterange" value-format="YYYY-MM-DD" start-placeholder="创建开始日期" end-placeholder="结束日期" />
        <el-select v-model="filters.quoteType" clearable placeholder="报价类型" aria-label="报价类型">
          <el-option v-for="item in enums.quoteTypes" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
        <el-select v-model="filters.status" clearable placeholder="报价状态" aria-label="报价状态">
          <el-option v-for="item in enums.statuses" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
        <el-select v-model="filters.salesOwnerId" clearable filterable placeholder="报价负责人" aria-label="报价负责人">
          <el-option v-for="item in data.salesOwners" :key="item.value" :value="item.value" :label="item.label" />
        </el-select>
        <el-button @click="reset">重置</el-button>
      </div>
    </el-card>
    <el-alert v-if="error" :title="error" type="error" :closable="false" />
    <template v-else>
      <div v-if="!isTrend" class="report-kpis">
        <el-card v-for="card in cards" :key="card.label" shadow="never">
          <div class="muted" :title="card.title">{{ card.label }}</div>
          <OpportunityMoney v-if="card.money" :amount="card.value / 100" />
          <b v-else>{{ card.value }}</b>
        </el-card>
      </div>
      <el-card shadow="never" class="dimension-card" data-guide="quote-analysis">
        <template #header>
          <div class="dimension-header">
            <el-tabs v-model="dimension" class="dimension-tabs">
              <el-tab-pane v-for="item in dimensions" :key="item.value" :name="item.value" :label="item.label" />
            </el-tabs>
            <el-segmented v-model="displayMode" :options="['图表', '数据']" aria-label="报价分析展示方式" />
          </div>
        </template>
        <template v-if="isTrend">
          <MonthlyTrend v-if="displayMode === '图表'" :rows="data.trend || []" :series="trendSeries" />
          <el-table v-else highlight-current-row row-key="month" :data="data.trend" max-height="420">
            <el-table-column prop="month" label="月份" min-width="100" />
            <el-table-column prop="created" label="新增主单" min-width="110" align="right" />
            <el-table-column prop="firstIssued" label="首次发出主单" min-width="130" align="right" />
          </el-table>
        </template>
        <OpportunityCharts v-else-if="displayMode === '图表'" :rows="chartRows" count-title="报价主单数"
          empty-text="暂无符合条件的报价单" first-amount-label="在途含税报价"
          second-amount-label="已转合同含税报价" @select="selectGroup" />
        <el-table v-else highlight-current-row row-key="value" :data="groups" max-height="420" empty-text="暂无符合条件的报价单">
          <el-table-column prop="label" :label="dimensionLabel" min-width="145" show-overflow-tooltip />
          <el-table-column prop="count" label="报价主单数" width="120" align="right" />
          <el-table-column label="在途含税报价" min-width="155" align="right">
            <template #default="{row}"><OpportunityMoney :amount="row.inFlightFen / 100" /></template>
          </el-table-column>
          <el-table-column label="已转合同含税报价" min-width="170" align="right">
            <template #default="{row}"><OpportunityMoney :amount="row.contractedFen / 100" /></template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import Mock from '@/mock'
import { canModule } from '@/permissions'
import { addDays } from '@/date'
import OpportunityCharts from './components/OpportunityCharts.vue'
import OpportunityMoney from './components/OpportunityMoney.vue'
import MonthlyTrend from './components/MonthlyTrend.vue'

const dimensions = [
  { value: 'byStatus', label: '报价状态', filter: 'status' },
  { value: 'byType', label: '报价类型', filter: 'quoteType' },
  { value: 'byOwner', label: '报价负责人', filter: 'salesOwnerId' },
  { value: 'byMonth', label: '创建月份' },
  { value: 'trend', label: '月度趋势' },
]
const trendSeries = [
  { key: 'created', label: '新增主单' },
  { key: 'firstIssued', label: '首次发出主单' },
]
const router = useRouter()
const canOpenQuotes = canModule(Mock.crmMe().data?.role, 'quotes')
const range = ref([])
const trendRange = ref([])
const filters = reactive({ quoteType: '', status: '', salesOwnerId: '' })
const enums = ref({ quoteTypes: [], statuses: [] })
const data = ref({})
const error = ref('')
const dimension = ref('byStatus')
const displayMode = ref('图表')
const selectedDimension = computed(() => dimensions.find(item => item.value === dimension.value))
const isTrend = computed(() => dimension.value === 'trend')
const dimensionLabel = computed(() => selectedDimension.value.label)
const groups = computed(() => data.value[dimension.value] || [])
const chartRows = computed(() => groups.value.map(row => ({
  ...row, expectedAmount: row.inFlightFen / 100, actualAmount: row.contractedFen / 100,
})))
const cards = computed(() => [
  { label: '报价主单数', value: data.value.count ?? 0, title: '按主单创建时间筛选，每张主单取当前修订' },
  { label: '已发出待反馈', value: data.value.issued ?? 0 },
  { label: '客户接受待转合同', value: data.value.accepted ?? 0 },
  { label: '在途含税报价', value: data.value.inFlightFen ?? 0, money: true, title: '草稿、已发出、客户接受的当前含税报价' },
  { label: '已转合同含税报价', value: data.value.contractedFen ?? 0, money: true, title: '报价单中已转合同状态的含税报价金额' },
])

function load() {
  const [createdFrom, createdTo] = range.value || []
  const [monthFrom, monthTo] = trendRange.value || []
  const result = Mock.reportQuotes(isTrend.value
    ? { ...filters, trend: true, monthFrom, monthTo }
    : { ...filters, createdFrom, createdTo })
  error.value = result.code === 200 ? '' : result.msg
  data.value = result.data || {}
}

function reset() {
  if (isTrend.value) trendRange.value = []
  else range.value = []
  Object.assign(filters, { quoteType: '', status: '', salesOwnerId: '' })
}

function selectGroup(row) {
  if (!canOpenQuotes || !row || row.value === '-') return
  const next = {
    quoteType: filters.quoteType,
    status: filters.status,
    salesOwner: data.value.salesOwners?.find(item => String(item.value) === String(filters.salesOwnerId))?.label || '',
    createdFrom: range.value?.[0] || '',
    createdTo: range.value?.[1] || '',
  }
  const field = selectedDimension.value.filter
  if (field === 'salesOwnerId') {
    next.salesOwner = row.label && row.label !== '—' ? row.label : ''
  } else if (field) {
    next[field] = row.value
  } else if (/^\d{4}-\d{2}$/.test(row.value)) {
    const [year, month] = row.value.split('-').map(Number)
    const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, '0')}-01`
    const firstDay = `${row.value}-01`
    const lastDay = addDays(nextMonth, -1)
    const [from = firstDay, to = lastDay] = range.value || []
    next.createdFrom = from > firstDay ? from : firstDay
    next.createdTo = to < lastDay ? to : lastDay
  } else {
    return
  }
  router.push({
    path: '/quotes',
    query: Object.fromEntries(Object.entries(next).filter(([, value]) => value)),
  })
}

watch([filters, range, trendRange, isTrend], load)
onMounted(() => {
  enums.value = Mock.quoteEnums().data || {}
  load()
})
</script>

<style scoped>
.report-filters { display:flex; flex-wrap:wrap; gap:10px; }
.report-filters > .el-select { width:145px; }
.report-filters :deep(.el-date-editor) { width:260px; flex-grow:0; max-width:100%; }
.report-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:12px; margin-bottom:12px; }
.report-kpis .muted { font-size:12px; margin-bottom:10px; }
.report-kpis .el-card__body > b { font-size:24px; }
.dimension-header { display:flex; align-items:center; gap:20px; flex-wrap:wrap; }
.dimension-tabs { flex:1; min-width:0; }
.dimension-tabs :deep(.el-tabs__header) { margin:0; }
.dimension-tabs :deep(.el-tabs__content) { display:none; }
.dimension-header > .el-segmented { flex:none; }
.dimension-card :deep(.el-card__header) { padding-bottom:12px; }
@media (max-width:1000px) { .report-kpis { grid-template-columns:repeat(3,minmax(0,1fr)); } }
@media (max-width:650px) {
  .report-kpis { grid-template-columns:1fr 1fr; }
  .dimension-tabs { flex-basis:100%; }
}
</style>
