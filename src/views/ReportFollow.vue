<template>
  <div>
    <ReportFilter :q="q" v-model:range="dateRange" :enums="enums" @search="load" @reset="load" />

    <el-row :gutter="12" class="mb12">
      <el-col v-for="c in cards" :key="c.key" :xs="12" :sm="8" :md="4">
        <el-card shadow="never" class="stat">
          <div class="stat__label">{{ c.label }}</div>
          <div class="stat__value" :class="c.cls">{{ c.value }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="mb12">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">按人对比</span>
          <span class="muted">首跟及时率按设置页的首跟时限判定</span>
        </div>
      </template>
      <el-table highlight-current-row :data="data.rows" size="small" border>
        <el-table-column prop="ownerName" label="负责人" width="110" />
        <el-table-column prop="assigned" label="分配数" width="90" align="right" />
        <el-table-column prop="accepted" label="接收数" width="90" align="right" />
        <el-table-column label="接收率" width="140">
          <template #default="{ row }">
            <el-progress :percentage="row.acceptRate" :stroke-width="12" :format="() => row.acceptRate + '%'" />
          </template>
        </el-table-column>
        <el-table-column prop="followed" label="已跟进" width="90" align="right" />
        <el-table-column label="未跟进" width="90" align="right">
          <template #default="{ row }">
            <span :class="row.notFollowed > 0 ? 'warn' : ''">{{ row.notFollowed }}</span>
          </template>
        </el-table-column>
        <el-table-column label="首跟及时率" width="150">
          <template #default="{ row }">
            <el-progress :percentage="row.onTimeRate" :stroke-width="12" status="success" :format="() => row.onTimeRate + '%'" />
          </template>
        </el-table-column>
        <el-table-column label="首跟超期" width="100" align="right">
          <template #default="{ row }">
            <span :class="row.overdue > 0 ? 'danger' : ''">{{ row.overdue }}</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import Mock from '@/mock'
import ReportFilter from './components/ReportFilter.vue'

const data = ref({ rows: [], totals: {}, caliberNote: '' })
const dateRange = ref([])
/* 六维筛选：时间 / 来源 / 活动 / 行业 / 区域 / 责任人 */
const q = reactive({
  source_l1: '',
  activity_id: null,
  industry: '',
  province_code: '',
  owner_user_id: null,
})

const cards = computed(() => {
  const t = data.value.totals || {}
  return [
    { key: 'assigned', label: '分配总数', value: t.assigned ?? 0 },
    { key: 'accepted', label: '已接收', value: t.accepted ?? 0 },
    { key: 'acceptRate', label: '接收率', value: (t.acceptRate ?? 0) + '%' },
    { key: 'followed', label: '已跟进', value: t.followed ?? 0 },
    { key: 'notFollowed', label: '未跟进', value: t.notFollowed ?? 0, cls: 'warn' },
    { key: 'overdue', label: '首跟超期', value: t.overdue ?? 0, cls: 'danger' },
  ]
})

function load() {
  const query = { ...q }
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  data.value = Mock.reportFollow(query).data
}

onMounted(load)
</script>

<style scoped>
.stat {
  text-align: center;
}
.stat :deep(.el-card__body) {
  padding: 14px 8px;
}
.stat__label {
  font-size: 12px;
  color: #909399;
}
.stat__value {
  font-size: 24px;
  font-weight: 600;
}
.warn {
  color: #e6a23c;
}
.danger {
  color: #f56c6c;
}
</style>
