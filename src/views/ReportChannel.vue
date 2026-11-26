<template>
  <div>
    <ReportFilter :q="q" v-model:range="dateRange" :enums="enums" @search="load" @reset="load" />

    <el-row :gutter="12" class="mb12">
      <el-col :xs="12" :md="6">
        <el-card shadow="never" class="stat">
          <div class="stat__label">线索总量</div>
          <div class="stat__value">{{ data.total || 0 }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :md="6">
        <el-card shadow="never" class="stat">
          <div class="stat__label">有效线索</div>
          <div class="stat__value">{{ data.validTotal || 0 }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :md="6">
        <el-card shadow="never" class="stat">
          <div class="stat__label">已转商机</div>
          <div class="stat__value">{{ data.oppTotal || 0 }}</div>
        </el-card>
      </el-col>
      <el-col :xs="12" :md="6">
        <el-card shadow="never" class="stat stat--click" @click="openDeals()">
          <div class="stat__label" title="关联商机状态为赢单的线索，不等于「已完成」">已成交</div>
          <div class="stat__value">{{ data.wonTotal || 0 }}</div>
          <div class="stat__sub">签约 {{ money(data.wonAmountTotal) }}</div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="mb12">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">一级来源贡献</span>
          
        </div>
      </template>
      <el-table highlight-current-row :data="data.rows" size="small" border show-summary :summary-method="sumL1">
        <el-table-column prop="label" label="一级来源" min-width="140" />
        <el-table-column prop="leadCount" label="线索量" width="90" align="right" />
        <el-table-column prop="validCount" label="有效线索" width="90" align="right" />
        <el-table-column label="有效率" width="150">
          <template #default="{ row }">
            <el-progress :percentage="row.validRate" :stroke-width="12" :format="() => row.validRate + '%'" />
          </template>
        </el-table-column>
        <el-table-column prop="oppCount" label="商机数" width="80" align="right" />
        <el-table-column prop="wonCount" label="成交数" width="80" align="right">
          <template #default="{ row }">
            <el-link v-if="row.wonCount" type="primary" :underline="false" class="deal-link" @click="openDeals({ source_l1: row.value })">{{ row.wonCount }}</el-link>
            <span v-else class="muted">0</span>
          </template>
        </el-table-column>
        <el-table-column prop="wonAmount" label="签约金额" width="130" align="right">
          <template #default="{ row }">
            <el-link v-if="row.wonCount" type="primary" :underline="false" class="deal-link" @click="openDeals({ source_l1: row.value })">{{ money(row.wonAmount) }}</el-link>
            <span v-else class="muted">—</span>
          </template>
        </el-table-column>
        <el-table-column label="转化率" width="140">
          <template #default="{ row }">
            <el-progress :percentage="row.convRate" :stroke-width="12" status="success" :format="() => row.convRate + '%'" />
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-row :gutter="12">
      <el-col :xs="24" :lg="12">
        <el-card shadow="never" class="mb12">
          <template #header><span class="card-head__title">二级来源明细</span></template>
          <el-table highlight-current-row :data="data.byL2" size="small" border>
            <el-table-column prop="label" label="二级来源" min-width="120" />
            <el-table-column label="所属一级" width="130">
              <template #default="{ row }">{{ l1Name(row.parent) }}</template>
            </el-table-column>
            <el-table-column prop="leadCount" label="线索量" width="80" align="right" />
            <el-table-column prop="validCount" label="有效" width="70" align="right" />
            <el-table-column prop="oppCount" label="商机" width="70" align="right" />
            <el-table-column label="成交" width="70" align="right">
              <template #default="{ row }">
                <el-link v-if="row.wonCount" type="primary" :underline="false" class="deal-link" @click="openDeals({ source_l2: row.value })">{{ row.wonCount }}</el-link>
                <span v-else class="muted">0</span>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="12">
        <el-card shadow="never" class="mb12">
          <template #header><span class="card-head__title">活动贡献</span></template>
          <el-empty v-if="!data.byActivity || !data.byActivity.length" description="区间内没有带活动的线索" :image-size="70" />
          <el-table highlight-current-row v-else :data="data.byActivity" size="small" border>
            <el-table-column prop="activityName" label="活动" min-width="180" show-overflow-tooltip />
            <el-table-column prop="startDate" label="开始" width="105" />
            <el-table-column prop="leadCount" label="线索量" width="80" align="right" />
            <el-table-column prop="validCount" label="有效" width="70" align="right" />
            <el-table-column prop="oppCount" label="商机" width="70" align="right" />
            <el-table-column label="成交" width="70" align="right">
              <template #default="{ row }">
                <el-link v-if="row.wonCount" type="primary" :underline="false" class="deal-link" @click="openDeals({ activity_id: row.activityId, activityName: row.activityName })">{{ row.wonCount }}</el-link>
                <span v-else class="muted">0</span>
              </template>
            </el-table-column>
            <el-table-column label="签约金额" width="120" align="right">
              <template #default="{ row }">
                <el-link v-if="row.wonCount" type="primary" :underline="false" class="deal-link" @click="openDeals({ activity_id: row.activityId, activityName: row.activityName })">{{ money(row.wonAmount) }}</el-link>
                <span v-else class="muted">—</span>
              </template>
            </el-table-column>
          </el-table>
        </el-card>
      </el-col>
    </el-row>

  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Search } from '@element-plus/icons-vue'
import Mock from '@/mock'
import ReportFilter from './components/ReportFilter.vue'

const router = useRouter()
const enums = ref({ sourceL1: [] })
const data = ref({ rows: [], byL2: [], byActivity: [], total: 0, validTotal: 0, oppTotal: 0, wonTotal: 0, wonAmountTotal: 0, caliberNote: '' })
const dateRange = ref([])
/* 六维筛选：时间 / 来源 / 活动 / 行业 / 区域 / 责任人 */
const q = reactive({
  source_l1: '',
  activity_id: null,
  industry: '',
  province_code: '',
  owner_user_id: null,
})

const l1Name = (v) => {
  const hit = (enums.value.sourceL1 || []).find((x) => x.value === v)
  return hit ? hit.label : v
}

/** 合计行：线索量/有效/商机/成交 求和，金额求和后格式化；比率列不求和（求和无意义） */
function sumL1({ columns, data: rows }) {
  return columns.map((col, i) => {
    if (i === 0) return '合计'
    if (['leadCount', 'validCount', 'oppCount', 'wonCount'].includes(col.property)) {
      return rows.reduce((a, r) => a + (Number(r[col.property]) || 0), 0)
    }
    if (col.property === 'wonAmount') {
      return money(rows.reduce((a, r) => a + (Number(r[col.property]) || 0), 0))
    }
    return '—'
  })
}

const money = (v) => '¥' + (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 2 })

/** 点击成交数/金额：带着当前报表筛选下钻到线索池，只列赢单线索 */
function openDeals(extra = {}) {
  const query = { tab: 'pool', dealResult: 'WIN' }
  if (q.source_l1) query.source_l1 = q.source_l1
  if (q.industry) query.industry = q.industry
  if (q.province_code) query.province_code = q.province_code
  if (q.owner_user_id) query.owner_user_id = q.owner_user_id
  if (q.activity_id) query.activity_id = q.activity_id
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  Object.assign(query, extra)
  router.push({ path: '/lead', query })
}

function load() {
  const query = { ...q }
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  data.value = Mock.reportChannel(query).data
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
.stat__sub {
  margin-top: 2px;
  font-size: 12px;
  color: #606266;
}
.stat--click {
  cursor: pointer;
}
.stat--click:hover {
  border-color: var(--el-color-primary);
}
.deal-link {
  font-weight: 600;
}
</style>
