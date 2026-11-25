<template>
  <div>
    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <div class="card-head__title">市场活动</div>
          <el-button type="primary" :icon="Plus" :disabled="!can('activity.write')" @click="openCreate">新增活动</el-button>
        </div>
      </template>

      <div class="toolbar">
        <el-input v-model="q.keyword" class="toolbar__search" placeholder="搜索活动名称" clearable @keyup.enter="reload" @clear="reload" />
        <el-select v-model="q.status" clearable placeholder="全部状态" style="width: 130px" @change="reload">
          <el-option label="计划中" value="PLANNED" />
          <el-option label="进行中" value="ONGOING" />
          <el-option label="已结束" value="FINISHED" />
        </el-select>
        <el-button type="primary" :icon="Search" @click="reload">搜索</el-button>
        <el-button :icon="Refresh" @click="resetQuery">重置</el-button>
      </div>

      <el-table highlight-current-row :data="rows" size="small" border v-loading="loading">
        <el-table-column prop="activity_name" label="活动名称" min-width="220" show-overflow-tooltip />
        <el-table-column label="归属二级来源" width="140">
          <template #default="{ row }">{{ row.sourceL2Name || '—' }}</template>
        </el-table-column>
        <el-table-column label="时间" width="200">
          <template #default="{ row }">{{ row.start_date }} ~ {{ row.end_date }}</template>
        </el-table-column>
        <el-table-column prop="location" label="地点" width="160" show-overflow-tooltip />
        <el-table-column label="预算" width="110" align="right">
          <template #default="{ row }">¥{{ (row.cost || 0).toLocaleString() }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="statusType(row.status)">{{ row.statusName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="关联线索" width="90" align="right">
          <template #default="{ row }">
            <span :class="row.leadCount ? 'ok' : 'muted'">{{ row.leadCount }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="120" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="!can('activity.write')" @click="openEdit(row)">编辑</el-button>
            <el-button link type="danger" :disabled="!can('activity.write')" @click="doDelete(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>
      <el-pagination
        v-if="rows.length"
        class="pager"
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        v-model:current-page="page.pageNum"
        v-model:page-size="page.pageSize"
        :page-sizes="[10, 20, 50]"
        @current-change="load"
        @size-change="load"
      />
    </el-card>

    <el-dialog append-to-body v-model="dlg.visible" :title="form.activity_id ? '编辑活动' : '新增活动'" width="520px">
      <el-form label-width="110px">
        <el-form-item label="活动名称" required>
          <el-input v-model="form.activity_name" placeholder="如：2026 秋季 AI 算力产业峰会" />
        </el-form-item>
        <el-form-item label="归属二级来源" required>
          <el-select v-model="form.source_l2" style="width: 100%">
            <el-option v-for="s in activitySources" :key="s.value" :label="`${s.label}（${l1Name(s.parent)}）`" :value="s.value" />
          </el-select>

        </el-form-item>
        <el-form-item label="开始日期" required>
          <el-date-picker v-model="form.start_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item label="结束日期" required>
          <el-date-picker v-model="form.end_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
        </el-form-item>
        <el-form-item label="地点">
          <el-input v-model="form.location" />
        </el-form-item>
        <el-form-item label="预算">
          <el-input-number v-model="form.cost" :min="0" :step="1000" style="width: 100%" />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="form.status" style="width: 100%">
            <el-option label="计划中" value="PLANNED" />
            <el-option label="进行中" value="ONGOING" />
            <el-option label="已结束" value="FINISHED" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" @click="doSave">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Search, Refresh } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'

const enums = ref({ sourceL1: [], sourceL2: [] })
const rows = ref([])
const total = ref(0)
const loading = ref(false)
const q = reactive({ keyword: '', status: '' })
const page = reactive({ pageNum: 1, pageSize: 10 })
const dlg = reactive({ visible: false })

const form = reactive({
  activity_id: null, activity_name: '', source_l2: '', start_date: '', end_date: '',
  location: '', cost: 0, status: 'PLANNED',
})

/** 只有线下活动与合作伙伴类二级来源能挂活动 */
const activitySources = computed(() =>
  (enums.value.sourceL2 || []).filter((s) => s.parent === 'OFFLINE_EVENT' || s.parent === 'PARTNER')
)

const l1Name = (v) => {
  const hit = (enums.value.sourceL1 || []).find((x) => x.value === v)
  return hit ? hit.label : v
}
const statusType = (s) => ({ PLANNED: 'info', ONGOING: 'primary', FINISHED: 'success' }[s] || 'info')

function load() {
  loading.value = true
  const r = Mock.listActivities({ ...q, pageNum: page.pageNum, pageSize: page.pageSize })
  rows.value = r.rows || []
  total.value = r.total || 0
  loading.value = false
}

function reload() {
  page.pageNum = 1
  load()
}

function resetQuery() {
  q.keyword = ''
  q.status = ''
  page.pageNum = 1
  load()
}

function openCreate() {
  Object.assign(form, {
    activity_id: null, activity_name: '', source_l2: '', start_date: '', end_date: '',
    location: '', cost: 0, status: 'PLANNED',
  })
  dlg.visible = true
}

function openEdit(row) {
  Object.assign(form, {
    activity_id: row.activity_id,
    activity_name: row.activity_name,
    source_l2: row.source_l2,
    start_date: row.start_date,
    end_date: row.end_date,
    location: row.location,
    cost: row.cost,
    status: row.status,
  })
  dlg.visible = true
}

function doSave() {
  const r = Mock.saveActivity({ ...form })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  dlg.visible = false
  load()
}

function doDelete(row) {
  ElMessageBox.confirm(
    `删除活动「${row.activity_name}」？已有 ${row.leadCount} 条线索关联它。删除后历史线索仍保留关联，但渠道报表的活动贡献会少这一项。`,
    '删除活动',
    { type: 'warning' }
  )
    .then(() => {
      const r = Mock.delActivity([row.activity_id])
      if (r.code !== 200) return ElMessage.warning(r.msg)
      ElMessage.success(r.msg)
      load()
    })
    .catch(() => {})
}

const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

onMounted(() => {
  enums.value = Mock.enums().data
  load()
})
</script>

<style scoped>
.ok {
  color: #67c23a;
  font-weight: 600;
}
.toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}
.toolbar__search {
  width: 240px;
}
</style>
