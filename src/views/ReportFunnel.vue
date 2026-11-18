<template>
  <div>
    <ReportFilter :q="q" v-model:range="dateRange" :enums="enums" @search="load" @reset="load" />

    <el-row :gutter="12">
      <el-col :xs="24" :lg="15">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">转化漏斗（5 阶段）</span>
              
            </div>
          </template>

          <el-empty v-if="!data.stages || !data.stages.length" description="区间内暂无数据" :image-size="70" />
          <div v-else class="funnel">
            <div v-for="(s, i) in data.stages" :key="s.key" class="fn-row">
              <div class="fn-idx">{{ i + 1 }}</div>
              <div class="fn-main">
                <div class="fn-head">
                  <span class="fn-label">{{ s.label }}</span>
                  <span class="fn-count">{{ s.count }} 条</span>
                  <span v-if="i > 0" class="fn-rate">较上阶段 {{ data.conversions[i - 1].ratePct }}%</span>
                </div>
                <el-progress
                  :percentage="pct(s.count, maxCount)"
                  :stroke-width="18"
                  :show-text="false"
                  :color="colors[i]"
                />
                <div class="fn-note muted">{{ s.note }}</div>
              </div>
            </div>
          </div>

          <div v-if="data.stages && data.stages.length" class="total-rate">
            登记 → 正式商机 总转化率
            <b>{{ data.totalRatePct }}%</b>
          </div>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="9">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">阶段转化率</span>
            </div>
          </template>
          <el-table highlight-current-row :data="data.conversions" size="small" border>
            <el-table-column label="转化" min-width="180">
              <template #default="{ row }">{{ row.from }} → {{ row.to }}</template>
            </el-table-column>
            <el-table-column label="比率" width="120" align="right">
              <template #default="{ row }">
                <span :class="row.ratePct >= 60 ? 'ok' : 'warn'">{{ row.ratePct }}%</span>
              </template>
            </el-table-column>
          </el-table>
        </el-card>

        <el-card shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">流失原因</span>
              <span class="muted">共 {{ data.lossTotal || 0 }} 条无效关闭</span>
            </div>
          </template>
          <el-empty v-if="!data.lossReasons || !data.lossReasons.length" description="区间内无流失" :image-size="60" />
          <div v-else class="bars">
            <div v-for="r in data.lossReasons" :key="r.value" class="bar-row">
              <span class="bar-row__label">{{ r.label }}</span>
              <el-progress
                :percentage="pct(r.count, data.lossTotal)"
                :stroke-width="14"
                :format="() => r.count"
                status="exception"
                class="bar-row__bar"
              />
            </div>
          </div>
        </el-card>
      </el-col>
    </el-row>

  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import Mock from '@/mock'
import ReportFilter from './components/ReportFilter.vue'

const data = ref({ stages: [], conversions: [], lossReasons: [], totalRatePct: 0, lossTotal: 0, caliberNote: '' })
const dateRange = ref([])
/* 六维筛选：时间 / 来源 / 活动 / 行业 / 区域 / 责任人 */
const q = reactive({
  source_l1: '',
  activity_id: null,
  industry: '',
  province_code: '',
  owner_user_id: null,
})
const colors = ['#909399', '#409eff', '#67c23a', '#e6a23c', '#f56c6c']

const maxCount = computed(() => {
  const arr = (data.value.stages || []).map((s) => s.count)
  return arr.length ? Math.max(...arr) : 1
})

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0)

function load() {
  const query = { ...q }
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  data.value = Mock.reportFunnel(query).data
}

onMounted(load)
</script>

<style scoped>
.funnel {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.fn-row {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.fn-idx {
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background: #f0f2f5;
  color: #606266;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
  margin-top: 2px;
}
.fn-main {
  flex: 1;
}
.fn-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 4px;
}
.fn-label {
  font-weight: 600;
  font-size: 13px;
}
.fn-count {
  font-size: 16px;
  font-weight: 600;
  color: #409eff;
}
.fn-rate {
  font-size: 12px;
  color: #909399;
}
.fn-note {
  font-size: 11px;
  margin-top: 2px;
}
.total-rate {
  margin-top: 16px;
  padding-top: 12px;
  border-top: 1px dashed #ebeef5;
  font-size: 13px;
  color: #606266;
}
.total-rate b {
  font-size: 20px;
  color: #67c23a;
  margin-left: 6px;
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
  width: 84px;
  font-size: 12px;
  color: #606266;
  flex: none;
  text-align: right;
}
.bar-row__bar {
  flex: 1;
}
.ok {
  color: #67c23a;
}
.warn {
  color: #e6a23c;
}
.mt12 {
  margin-top: 12px;
}
</style>
