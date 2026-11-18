<template>
  <div>
    <el-card shadow="never" class="mb12" data-guide="oplog-filter">
      <el-form :inline="true" class="filter">
        <el-form-item label="类型">
          <el-select v-model="q.type" clearable placeholder="全部" style="width: 130px">
            <el-option label="状态流转" value="status" />
            <el-option label="分配流转" value="assign" />
            <el-option label="字段修改" value="field" />
            <el-option label="批量导入" value="import" />
          </el-select>
        </el-form-item>
        <el-form-item label="操作人">
          <el-select v-model="q.operator_id" clearable placeholder="全部" style="width: 140px">
            <el-option v-for="s in staff" :key="s.userId" :label="s.name" :value="s.userId" />
          </el-select>
        </el-form-item>
        <el-form-item label="时间">
          <el-date-picker v-model="dateRange" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始" end-placeholder="结束" style="width: 230px" />
        </el-form-item>
        <el-form-item label="关键词">
          <el-input v-model="q.keyword" placeholder="线索编号 / 客户 / 动作" clearable style="width: 200px" @keyup.enter="reload" />
        </el-form-item>
        <el-form-item>
          <el-button type="primary" :icon="Search" @click="reload">查询</el-button>
          <el-button :icon="Refresh" @click="reset">重置</el-button>
        </el-form-item>
      </el-form>
    </el-card>

    <el-card shadow="never">
      <el-table highlight-current-row :data="rows" data-guide="oplog-table" size="small" border v-loading="loading">
        <el-table-column prop="op_time" label="时间" width="160" />
        <el-table-column label="类型" width="100">
          <template #default="{ row }">
            <el-tag size="small" :type="typeTag(row.type)" effect="plain">{{ row.typeLabel }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="线索 / 批次" width="120">
          <template #default="{ row }">
            <el-button v-if="row.lead_id" link type="primary" @click="goLead(row)">{{ row.leadCode }}</el-button>
            <span v-else class="mono">{{ row.leadCode }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="customerName" label="客户 / 文件" min-width="180" show-overflow-tooltip />
        <el-table-column prop="action" label="动作" width="110" />
        <el-table-column prop="detail" label="详情" min-width="260" show-overflow-tooltip />
        <el-table-column prop="operatorName" label="操作人" width="90" />
      </el-table>

      <el-pagination
        class="pager"
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        v-model:current-page="q.pageNum"
        v-model:page-size="q.pageSize"
        :page-sizes="[20, 50, 100]"
        @current-change="load"
        @size-change="reload"
      />
    </el-card>
  </div>
</template>

<script setup>
/* 操作日志 —— 状态、分配、字段修改、批量导入四类合并成一条时间线。
 *
 * 为什么合并：需求六-6 要的是「历史可查」，运营排查问题时不会先想「这是状态日志还是字段日志」，
 * 而是「这条线索上周到底被谁动过」。按线索维度串起来才查得动。
 */
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Search, Refresh } from '@element-plus/icons-vue'
import Mock from '@/mock'

const router = useRouter()
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const staff = ref([])
const dateRange = ref([])
const q = reactive({ type: '', operator_id: null, keyword: '', pageNum: 1, pageSize: 20 })

const typeTag = (t) => ({ status: 'primary', assign: 'warning', field: 'info', import: 'success' }[t] || 'info')

function buildQuery() {
  const query = { ...q }
  if (!query.operator_id) delete query.operator_id
  if (dateRange.value && dateRange.value.length === 2) {
    query.startDate = dateRange.value[0]
    query.endDate = dateRange.value[1]
  }
  return query
}

function load() {
  loading.value = true
  const r = Mock.listOpLogs(buildQuery())
  rows.value = r.rows || []
  total.value = r.total || 0
  loading.value = false
}

function reload() {
  q.pageNum = 1
  load()
}

function reset() {
  q.type = ''
  q.operator_id = null
  q.keyword = ''
  dateRange.value = []
  reload()
}

function goLead(row) {
  router.push({ name: 'lead-detail', params: { id: row.lead_id } })
}

onMounted(() => {
  staff.value = Mock.listStaff()
  load()
})
</script>

<style scoped>
.filter :deep(.el-form-item) {
  margin-bottom: 10px;
  margin-right: 12px;
}
</style>
