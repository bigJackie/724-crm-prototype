<template>
  <div>
    <ReportFilter :q="q" v-model:range="dateRange" :enums="enums" @search="load" @reset="load" />

    <!-- 6 指标 -->
    <el-row :gutter="12" class="mb12">
      <el-col v-for="m in metricCards" :key="m.key" :xs="12" :sm="8" :md="4">
        <el-card shadow="never" class="metric">
          <div class="metric__label">{{ m.label }}</div>
          <div class="metric__value">{{ m.value }}</div>
          <div class="metric__sub muted">{{ m.sub }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-row :gutter="12">
      <el-col :xs="24" :lg="10">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">来源 TOP</span>
              <span class="muted">按一级来源</span>
            </div>
          </template>
          <el-empty v-if="!data.sourceTop || !data.sourceTop.length" description="区间内暂无数据" :image-size="70" />
          <div v-else class="bars">
            <div v-for="s in data.sourceTop" :key="s.value" class="bar-row">
              <span class="bar-row__label">{{ s.label }}</span>
              <el-progress
                :percentage="pct(s.count, data.metrics.total)"
                :stroke-width="14"
                :format="() => s.count"
                class="bar-row__bar"
              />
            </div>
          </div>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="14">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">9 态分布</span>
              
            </div>
          </template>
          <el-table highlight-current-row :data="data.statusDist" size="small" border>
            <el-table-column label="阶段组" width="90">
              <template #default="{ row }">
                <span class="pill" :class="'pill--' + groupTone(row.group)">{{ groupName(row.group) }}</span>
              </template>
            </el-table-column>
            <el-table-column label="状态" width="110">
              <template #default="{ row }">
                <span class="pill" :class="'pill--' + (row.tagType || 'info')">{{ row.label }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="count" label="数量" width="70" align="right" />
            <el-table-column label="占比" min-width="160">
              <template #default="{ row }">
                <el-progress :percentage="row.ratio" :stroke-width="12" :format="() => row.ratio + '%'" />
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>

  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Search, Refresh } from '@element-plus/icons-vue'
import Mock from '@/mock'
import ReportFilter from './components/ReportFilter.vue'

const enums = ref({ sourceL1: [], industry: [], regions: [] })
const data = ref({ metrics: {}, groupDist: [], statusDist: [], sourceTop: [], caliberNote: '' })
const dateRange = ref([])
const q = reactive({
  source_l1: '',
  activity_id: null,
  industry: '',
  province_code: '',
  owner_user_id: null,
})

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0)

const metricCards = computed(() => {
  const m = data.value.metrics || {}
  return [
    { key: 'total', label: '线索总量', value: m.total ?? 0, sub: '按获取时间' },
    { key: 'new', label: '新增线索', value: m.newCount ?? 0, sub: '按录入时间' },
    { key: 'pending', label: '待处理', value: m.pending ?? 0, sub: '待补全/待分配' },
    { key: 'assigned', label: '已分配', value: m.assigned ?? 0, sub: '待接收/跟进/暂缓' },
    { key: 'done', label: '已完成处理', value: m.done ?? 0, sub: '已转商机/成交/关闭' },
    { key: 'validOpp', label: '有效商机', value: m.validOpp ?? 0, sub: '有意向 / 已报价 / 已签约意向' },
  ]
})

const groupName = (g) => ({ PENDING: '待处理', ASSIGNED: '已分配', DONE: '已完成' }[g] || g)
const groupTone = (g) => ({ PENDING: 'warning', ASSIGNED: 'primary', DONE: 'success' }[g] || 'info')

function load() {
  const query = { ...q }
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  data.value = Mock.reportOverview(query).data
}

function reset() {
  q.source_l1 = ''
  q.industry = ''
  q.province_code = ''
  dateRange.value = []
  load()
}

onMounted(() => {
  load()
})
</script>

<style scoped>
/* 表格里的状态徽标用原生 span：el-tag 在 el-table 的列插槽里会被渲染进隐藏列容器，
   表格里看不到（实测 computed opacity=0、width=0）。原生元素不受这套机制影响。 */
.pill {
  display: inline-block;
  padding: 1px 9px;
  border-radius: 980px;
  font-size: 11.5px;
  line-height: 1.6;
  white-space: nowrap;
}
.pill--warning {
  background: var(--c-warn-50);
  color: var(--c-warn-text);
}
.pill--primary {
  background: var(--c-primary-50);
  color: var(--c-primary);
}
.pill--success {
  background: var(--c-success-50);
  color: var(--c-success-text);
}
.pill--danger {
  background: var(--c-danger-50);
  color: var(--c-danger-text);
}
.pill--info {
  background: rgba(0, 0, 0, 0.05);
  color: var(--c-muted);
}
.filter :deep(.el-form-item) {
  margin-bottom: 6px;
  margin-right: 12px;
}
.metric {
  text-align: center;
}
.metric :deep(.el-card__body) {
  padding: 12px 8px;
}
.metric__label {
  font-size: 12px;
  color: #909399;
}
.metric__value {
  font-size: 26px;
  font-weight: 600;
  color: #303133;
  line-height: 1.3;
}
.metric__sub {
  font-size: 11px;
}
.bars {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.bar-row {
  display: flex;
  align-items: center;
  gap: 10px;
}
.bar-row__label {
  width: 96px;
  font-size: 12px;
  color: #606266;
  flex: none;
  text-align: right;
}
.bar-row__bar {
  flex: 1;
}
</style>
