<template>
  <div>
    <el-row :gutter="12">
      <el-col :xs="24" :md="5">
        <el-card shadow="never" class="mb12" data-guide="assign-filters">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">三维筛选</span>

            </div>
          </template>
          <el-form label-position="top" size="default">
            <el-form-item label="区域（省）">
              <el-select v-model="filter.province_code" clearable placeholder="全部" style="width: 100%" @change="load">
                <el-option v-for="p in enums.regions" :key="p.value" :label="p.label" :value="p.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="所属行业">
              <el-select v-model="filter.industry" clearable placeholder="全部" style="width: 100%" @change="load">
                <el-option v-for="i in enums.industry" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="客户类型">
              <el-select
                v-model="filter.customer_type"
                clearable
                :placeholder="enums.customerTypes.length ? '全部' : '未配置'"
                style="width: 100%"
                @change="load"
              >
                <el-option v-for="c in enums.customerTypes" :key="c.value" :label="c.label" :value="c.value" />
              </el-select>
              <div v-if="!enums.customerTypes.length" class="muted">
                取值域未配置，<router-link to="/settings" class="cfg-link">去设置页添加</router-link>
              </div>
            </el-form-item>
            <el-form-item label="商机判断">
              <el-select v-model="filter.opportunity_flag" clearable placeholder="全部" style="width: 100%" @change="load">
                <el-option v-for="f in enums.oppFlag" :key="f.value" :label="f.label" :value="f.value" />
              </el-select>
            </el-form-item>
            <el-button :icon="Refresh" style="width: 100%" @click="reset">重置筛选</el-button>
          </el-form>
        </el-card>
      </el-col>

      <el-col :xs="24" :md="19">
        <el-card shadow="never" data-guide="assign-table">
          <template #header>
            <div class="card-head">
              <div>
                <span class="card-head__title">待分配线索</span>
                <span class="count">（{{ total }} 条）</span>
              </div>
              <div class="head-actions">

                <el-button type="primary" :icon="Share" :disabled="!selection.length || !can('lead.assign')" @click="openAssign">
                  批量分配{{ selection.length ? `（${selection.length}）` : '' }}
                </el-button>
              </div>
            </div>
          </template>

          <el-empty v-if="!rows.length" description="当前维度下没有待分配线索" :image-size="80" />
          <el-table highlight-current-row v-else :data="rows" size="small" border @selection-change="onSelect">
            <el-table-column type="selection" width="42" />
            <el-table-column prop="leadCode" label="线索编号" width="98" />
            <el-table-column label="客户/公司" min-width="170" show-overflow-tooltip>
              <template #default="{ row }"><LeadNameCell :row="row" /></template>
            </el-table-column>
            <el-table-column prop="contactMobile" label="电话" width="112" />
            <el-table-column label="来源" width="124">
              <template #default="{ row }">{{ row.sourceL1Name }}</template>
            </el-table-column>
            <el-table-column label="区域" width="104">
              <template #default="{ row }">{{ [row.provinceName, row.cityName].filter(Boolean).join(' ') || '—' }}</template>
            </el-table-column>
            <el-table-column label="客户类型" width="92">
              <template #default="{ row }">{{ row.customerTypeName || '—' }}</template>
            </el-table-column>
            <el-table-column label="等待时长" width="76" align="right">
              <template #default="{ row }">
                <span :class="waitHours(row) > 24 ? 'danger' : ''">{{ waitHours(row) }}h</span>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="68" fixed="right">
              <template #default="{ row }">
                <el-button link type="primary" :disabled="!can('lead.assign')" @click="assignOne(row)">分配</el-button>
              </template>
            </el-table-column>
          </el-table>
          <el-pagination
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
      </el-col>
    </el-row>

    <el-dialog append-to-body v-model="dlg.visible" :title="dlg.batch ? `批量分配 ${selection.length} 条` : '分配线索'" width="440px">
      <el-form label-width="90px">
        <el-form-item v-if="!dlg.batch" label="线索">
          <span>{{ dlg.target?.leadCode }} · {{ dlg.target?.customerName || dlg.target?.contactName || '未命名线索' }}</span>
        </el-form-item>
        <el-form-item label="接收人" required>
          <el-select v-model="dlg.owner_user_id" style="width: 100%" placeholder="选择销售或销售助理">
            <el-option v-for="s in salesStaff" :key="s.userId" :label="`${s.name}（${roleLabel(s.role)} · ${s.region}）`" :value="s.userId" />
          </el-select>
        </el-form-item>
        <el-form-item label="分配说明">
          <el-input v-model="dlg.remark" type="textarea" :rows="2" placeholder="会写入分配日志" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" @click="doAssign">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, Share } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'
import LeadNameCell from './components/LeadNameCell.vue'

const enums = ref({ regions: [], industry: [], customerTypes: [], oppFlag: [], staff: [] })
const rows = ref([])
const total = ref(0)
const selection = ref([])
const page = reactive({ pageNum: 1, pageSize: 10 })

const filter = reactive({ province_code: '', industry: '', customer_type: '', opportunity_flag: '' })
const dlg = reactive({ visible: false, batch: false, owner_user_id: null, remark: '', target: null })

const salesStaff = computed(() => (enums.value.staff || []).filter((s) => ['SALES', 'SALES_DIRECTOR', 'ASSISTANT'].includes(s.role)))
const roleLabel = (role) => ({ SALES: '销售', SALES_DIRECTOR: '销售负责人', ASSISTANT: '销售助理' }[role] || role)

/** 待分配线索的「已等待」只能按录入时间算 —— 还没有 assign_time */
function waitHours(row) {
  const t = new Date(String(row.createTime).replace(/-/g, '/')).getTime()
  if (Number.isNaN(t)) return 0
  return Math.max(0, Math.round((Date.now() - t) / 3600000))
}

function load() {
  const q = { pageNum: page.pageNum, pageSize: page.pageSize, status: 'PENDING_ASSIGN' }
  Object.keys(filter).forEach((k) => {
    if (filter[k] !== '' && filter[k] !== null && filter[k] !== undefined) q[k] = filter[k]
  })
  const r = Mock.listLeads(q)
  rows.value = r.rows || []
  total.value = r.total || 0
  selection.value = []
}

function reset() {
  filter.province_code = ''
  filter.industry = ''
  filter.customer_type = ''
  filter.opportunity_flag = ''
  page.pageNum = 1
  load()
}

function onSelect(v) {
  selection.value = v
}

function assignOne(row) {
  dlg.batch = false
  dlg.target = row
  dlg.owner_user_id = null
  dlg.remark = ''
  dlg.visible = true
}

function openAssign() {
  dlg.batch = true
  dlg.target = null
  dlg.owner_user_id = null
  dlg.remark = ''
  dlg.visible = true
}

function doAssign() {
  if (!dlg.owner_user_id) return ElMessage.warning('请选择接收人')
  const list = dlg.batch ? selection.value : [dlg.target]
  let ok = 0
  const errs = []
  list.forEach((row) => {
    const r = Mock.assignLead(row.leadId, { from_status: row.status, owner_user_id: dlg.owner_user_id, remark: dlg.remark })
    if (r.code === 200) ok += 1
    else errs.push(r.msg)
  })
  if (ok) ElMessage.success(`已分配 ${ok} 条`)
  if (errs.length) ElMessage.warning(`${errs.length} 条失败：${errs[0]}`)
  dlg.visible = false
  load()
}

const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

onMounted(() => {
  enums.value = Mock.enums().data
  Mock.autoSettle()
  load()
})
</script>

<style scoped>
.count {
  font-size: 13px;
  color: #409eff;
  font-weight: 600;
}
.head-actions {
  display: flex;
  align-items: center;
  gap: 10px;
}
.danger {
  color: #f56c6c;
}
.cfg-link {
  color: #409eff;
  text-decoration: none;
}
</style>
