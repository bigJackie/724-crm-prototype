<template>
  <div>
    <el-card shadow="never" class="mb12">
      <el-form :inline="true" class="filters">
        <el-form-item label="创建时间">
          <el-date-picker v-model="range" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" :shortcuts="shortcuts" style="width: 250px" />
        </el-form-item>
        <el-form-item label="负责人">
          <el-select v-model="ownerId" clearable placeholder="全部" style="width: 140px">
            <el-option v-for="s in enums.staff || []" :key="s.userId" :label="s.name" :value="s.userId" />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="load">查询</el-button>
          <el-button @click="reset">重置</el-button>
        </el-form-item>
      </el-form>
      <div class="muted">{{ data.caliberNote }}</div>
    </el-card>

    <el-row :gutter="12" class="mb12">
      <el-col v-for="c in cards" :key="c.label" :xs="12" :sm="8" :lg="4" class="mb12">
        <el-card shadow="never" class="metric">
          <div class="muted">{{ c.label }}</div>
          <div class="metric-value">{{ c.value }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-row :gutter="12">
      <el-col :xs="24" :lg="12" class="mb12">
        <el-card shadow="never">
          <template #header>阶段分布</template>
          <el-table highlight-current-row :data="data.byStage || []" size="small" border>
            <el-table-column prop="label" label="当前阶段" min-width="120" />
            <el-table-column prop="count" label="商机数" width="90" align="right" />
            <el-table-column label="预计金额" min-width="130" align="right">
              <template #default="{ row }">{{ money(row.amount) }}</template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
      <el-col :xs="24" :lg="12" class="mb12">
        <el-card shadow="never">
          <template #header>负责人业绩</template>
          <el-table highlight-current-row :data="data.byOwner || []" size="small" border empty-text="该周期暂无商机">
            <el-table-column prop="ownerName" label="负责人" min-width="100" />
            <el-table-column prop="total" label="商机" width="70" align="right" />
            <el-table-column prop="open" label="在谈" width="70" align="right" />
            <el-table-column prop="win" label="赢单" width="70" align="right" />
            <el-table-column prop="lose" label="丢单" width="70" align="right" />
            <el-table-column label="成单率" width="85" align="right">
              <template #default="{ row }">{{ row.winRate }}%</template>
            </el-table-column>
            <el-table-column label="合同金额" min-width="125" align="right">
              <template #default="{ row }">{{ money(row.contractAmount) }}</template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import Mock from '@/mock'

const range = ref([])
const ownerId = ref(null)
const enums = ref({ staff: [] })
const data = ref({ byStage: [], byOwner: [], caliberNote: '' })
const money = (v) => `¥${Number(v || 0).toLocaleString('zh-CN')}`
const date = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const today = () => new Date()
const shortcuts = [
  { text: '近 30 天', value: () => { const end = today(); const start = today(); start.setDate(start.getDate() - 29); return [start, end] } },
  { text: '本月', value: () => { const end = today(); return [new Date(end.getFullYear(), end.getMonth(), 1), end] } },
  { text: '本季度', value: () => { const end = today(); return [new Date(end.getFullYear(), Math.floor(end.getMonth() / 3) * 3, 1), end] } },
  { text: '本年', value: () => { const end = today(); return [new Date(end.getFullYear(), 0, 1), end] } },
]
const cards = computed(() => {
  const s = data.value
  return [
    { label: '商机总数', value: s.total ?? 0 },
    { label: '进行中', value: s.open ?? 0 },
    { label: '赢单', value: s.win ?? 0 },
    { label: '丢单', value: s.lose ?? 0 },
    { label: '成单率', value: `${s.winRate ?? 0}%` },
    { label: '在谈金额', value: money(s.openAmount) },
    { label: '赢单金额', value: money(s.winAmount) },
    { label: '合同金额', value: money(s.contractAmount) },
  ]
})
function load() {
  const q = {}
  if (range.value?.length === 2) {
    q.startDate = typeof range.value[0] === 'string' ? range.value[0] : date(range.value[0])
    q.endDate = typeof range.value[1] === 'string' ? range.value[1] : date(range.value[1])
  }
  if (ownerId.value) q.owner_user_id = ownerId.value
  data.value = Mock.reportOpportunity(q).data || {}
}
function reset() { range.value = []; ownerId.value = null; load() }
onMounted(() => { enums.value = Mock.enums().data || {}; load() })
</script>

<style scoped>
.filters { display: flex; flex-wrap: wrap; gap: 0 10px; }
.metric { text-align: center; min-height: 90px; }
.metric-value { margin-top: 8px; font-size: 22px; font-weight: 600; }
</style>
