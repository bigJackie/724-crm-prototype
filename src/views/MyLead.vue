<template>
  <div>
    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">我的线索</span>

        </div>
      </template>

      <el-tabs v-model="tab" class="sub-tabs" data-guide="my-tabs" @tab-change="page.pageNum = 1; load()">
        <el-tab-pane name="PENDING_ACCEPT">
          <template #label>待接收<span class="tab-badge" v-if="counts.PENDING_ACCEPT">{{ counts.PENDING_ACCEPT }}</span></template>
        </el-tab-pane>
        <el-tab-pane name="FOLLOWING">
          <template #label>跟进中<span class="tab-badge" v-if="counts.FOLLOWING">{{ counts.FOLLOWING }}</span></template>
        </el-tab-pane>
        <el-tab-pane name="ON_HOLD">
          <template #label>暂缓<span class="tab-badge" v-if="counts.ON_HOLD">{{ counts.ON_HOLD }}</span></template>
        </el-tab-pane>
      </el-tabs>

      <el-empty v-if="!rows.length" :description="emptyText" :image-size="80" />
      <el-table highlight-current-row v-else :data="rows" size="small" border data-guide="my-list">
        <el-table-column prop="leadCode" label="线索编号" width="90" />
        <el-table-column label="客户 / 联系人" min-width="180" show-overflow-tooltip>
          <template #default="{ row }">
            <div><LeadNameCell :row="row" /></div>
            <div class="cell-sub">{{ [row.contactName, row.contactMobile].filter(Boolean).join(' · ') || '—' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="状态 / 首跟" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="row.statusTagType">{{ row.statusName }}</el-tag>
            <div class="cell-sub" :class="{ danger: row.firstFollowOverdue }">{{ row.first_follow_deadline || '未设首跟时限' }}</div>
          </template>
        </el-table-column>
        <el-table-column label="商机判断" width="88">
          <template #default="{ row }">{{ row.oppFlagName || '—' }}</template>
        </el-table-column>
        <el-table-column label="最近跟进" width="130">
          <template #default="{ row }">{{ row.lastFollowTime || '—' }}</template>
        </el-table-column>
        <el-table-column label="下次跟进" width="130">
          <template #default="{ row }">
            <span :class="{ danger: row.nextFollowTime && row.nextFollowTime < now }">{{ row.nextFollowTime || '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="210" fixed="right">
          <template #default="{ row }">
            <el-button v-if="row.actions.ACCEPT" link type="primary" @click="doAccept(row)">接收</el-button>
            <el-button v-if="row.actions.RETURN" link type="danger" @click="openReturn(row)">退回</el-button>
            <el-button v-if="row.actions.FOLLOW" link type="primary" @click="openFollow(row)">写跟进</el-button>
            <el-button v-if="row.actions.RESTART" link type="warning" @click="openRestart(row)">重启</el-button>
            <el-button link type="primary" @click="goDetail(row)">档案</el-button>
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

    <!-- 退回 -->
    <el-dialog append-to-body v-model="ret.visible" title="退回线索" width="440px">
      <el-form label-width="80px">
        <el-form-item label="退回原因" required>
          <el-input v-model="ret.reason" type="textarea" :rows="3" placeholder="如：非本区域客户 / 已有专人跟进" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="ret.visible = false">取消</el-button>
        <el-button type="danger" @click="doReturn">确定退回</el-button>
      </template>
    </el-dialog>

    <!-- 写跟进 -->
    <el-dialog append-to-body v-model="fol.visible" title="写跟进" width="560px">
      <el-form label-width="96px">
        <el-form-item label="跟进时间" required>
          <el-date-picker v-model="fol.followTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
        </el-form-item>
        <div class="two">
          <el-form-item label="跟进方式" required>
            <el-select v-model="fol.followMode" style="width: 100%">
              <el-option v-for="m in enums.followModes" :key="m.value" :label="m.label" :value="m.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="跟进结果" required>
            <el-select v-model="fol.followResult" style="width: 100%">
              <el-option v-for="m in enums.followResults" :key="m.value" :label="m.label" :value="m.value" />
            </el-select>
          </el-form-item>
        </div>
        <el-form-item label="沟通摘要" required>
          <el-input v-model="fol.content" type="textarea" :rows="3" />
        </el-form-item>
        <el-form-item label="客户需求">
          <el-input v-model="fol.customer_demand" type="textarea" :rows="2" placeholder="客户具体要什么（设备、服务、规模、区域）" />
        </el-form-item>
        <div class="two">
          <el-form-item label="意向度">
            <el-select v-model="fol.intentLevel" clearable style="width: 100%">
              <el-option v-for="i in enums.intentLevels" :key="i.value" :label="i.label" :value="i.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="下次跟进">
            <el-date-picker v-model="fol.nextFollowTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
          </el-form-item>
        </div>
        <el-form-item label="下一步计划">
          <el-input v-model="fol.nextPlan" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="fol.visible = false">取消</el-button>
        <el-button type="primary" @click="doFollow">保存跟进</el-button>
      </template>
    </el-dialog>

    <!-- 重启（含跟进） -->
    <el-dialog append-to-body v-model="rst.visible" title="重启跟进" width="480px">
      <el-form label-width="96px">
        <el-form-item label="重启原因" required>
          <el-input v-model="rst.reason" type="textarea" :rows="2" placeholder="如：客户预算恢复，要求重新推进" />
        </el-form-item>
        <el-divider content-position="left">顺便记一条跟进（可选）</el-divider>
        <el-form-item label="跟进时间">
          <el-date-picker v-model="rst.follow.followTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
        </el-form-item>
        <el-form-item label="跟进方式">
          <el-select v-model="rst.follow.followMode" style="width: 100%">
            <el-option v-for="m in enums.followModes" :key="m.value" :label="m.label" :value="m.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="跟进结果">
          <el-select v-model="rst.follow.followResult" style="width: 100%">
            <el-option v-for="m in enums.followResults" :key="m.value" :label="m.label" :value="m.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="跟进内容">
          <el-input v-model="rst.follow.content" type="textarea" :rows="3" placeholder="如：客户预算恢复，重新推进" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="rst.visible = false">取消</el-button>
        <el-button type="primary" @click="doRestart">确定重启</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { onMounted, reactive, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import Mock from '@/mock'
import LeadNameCell from './components/LeadNameCell.vue'

const router = useRouter()
const enums = ref({ followModes: [], followResults: [], intentLevels: [], leadStatus: [] })
const me = ref({})
const tab = ref('PENDING_ACCEPT')
const rows = ref([])
const total = ref(0)
const counts = ref({})
const page = reactive({ pageNum: 1, pageSize: 10 })

const ret = reactive({ visible: false, reason: '', row: null })
/* 写跟进不再采集「商机判断」：商机与否由转化动作决定，跟进只记录沟通事实。
   历史跟进里已有的商机判断标签仍会在档案时间线上展示，不删数据。 */
const fol = reactive({ visible: false, row: null, followTime: '', followMode: '电话', followResult: '有效沟通', content: '', customer_demand: '', intentLevel: null, nextFollowTime: '', nextPlan: '' })
const rst = reactive({ visible: false, row: null, reason: '', follow: {} })

const emptyText = ref('暂无待接收线索')
const now = new Date().toISOString().slice(0, 19).replace('T', ' ')

function nowStr() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`
}

function load() {
  const r = Mock.listLeads({ status: tab.value, pageNum: page.pageNum, pageSize: page.pageSize })
  rows.value = r.rows || []
  total.value = r.total || 0
  emptyText.value = { PENDING_ACCEPT: '暂无待接收线索', FOLLOWING: '暂无跟进中的线索', ON_HOLD: '暂无暂缓的线索' }[tab.value] || '暂无数据'
  // 三个 Tab 的角标数量：各查一次，量小无性能问题
  const c = {}
  ;['PENDING_ACCEPT', 'FOLLOWING', 'ON_HOLD'].forEach((s) => {
    c[s] = Mock.listLeads({ status: s, pageNum: 1, pageSize: 1 }).total
  })
  counts.value = c
}

function doAccept(row) {
  const r = Mock.acceptLead(row.leadId, { from_status: row.status })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  load()
}

function openReturn(row) {
  ret.row = row
  ret.reason = ''
  ret.visible = true
}

function doReturn() {
  const r = Mock.returnLead(ret.row.leadId, { from_status: ret.row.status, reason: ret.reason })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  ret.visible = false
  load()
}

function openFollow(row) {
  fol.row = row
  fol.followTime = nowStr()
  fol.followMode = '电话'
  fol.followResult = '有效沟通'
  fol.content = ''
  fol.customer_demand = ''
  fol.intentLevel = null
  fol.nextFollowTime = ''
  fol.nextPlan = ''
  fol.visible = true
}

function doFollow() {
  const r = Mock.saveFollow({
    subjectType: 1,
    subjectId: fol.row.leadId,
    followTime: fol.followTime,
    followMode: fol.followMode,
    followResult: fol.followResult,
    content: fol.content,
    customer_demand: fol.customer_demand,
    intentLevel: fol.intentLevel,
    nextFollowTime: fol.nextFollowTime,
    nextPlan: fol.nextPlan,
    contactName: fol.row.contactName,
    contactMobile: fol.row.contactMobile,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  fol.visible = false
  load()
}

function openRestart(row) {
  rst.row = row
  rst.reason = ''
  /* 跟进默认留空：不填就只改状态，避免「默认带了时间但内容空」导致保存失败 */
  rst.follow = { followTime: '', followMode: '电话', followResult: '有效沟通', content: '' }
  rst.visible = true
}

function doRestart() {
  const r = Mock.restartLead(rst.row.leadId, {
    from_status: rst.row.status,
    reason: rst.reason,
    follow: rst.follow && rst.follow.followTime && String(rst.follow.content || '').trim() ? rst.follow : null,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  rst.visible = false
  load()
}

function goDetail(row) {
  router.push({ name: 'lead-detail', params: { id: row.leadId } })
}

onMounted(() => {
  enums.value = Mock.enums().data
  me.value = Mock.crmMe().data
  Mock.autoSettle()
  load()
})
</script>

<style scoped>
/* 这层的三个状态是「筛选」不是「功能切换」，用下划线而非胶囊，
   与外层模块 tab（胶囊）区分层次 —— 两级胶囊叠在一起分不清主次 */
.sub-tabs :deep(.el-tabs__nav) {
  background: transparent;
  padding: 0;
  gap: 4px;
  border-bottom: 1px solid var(--c-line);
  border-radius: 0;
  width: 100%;
}
.sub-tabs :deep(.el-tabs__nav-scroll) {
  width: 100%;
}
.sub-tabs :deep(.el-tabs__item) {
  border-radius: 0;
  padding: 0 4px !important;
  margin-right: 22px;
  height: 34px;
  line-height: 34px;
}
.sub-tabs :deep(.el-tabs__item.is-active) {
  background: transparent;
  box-shadow: none;
  color: var(--c-ink);
  font-weight: 600;
  position: relative;
}
.sub-tabs :deep(.el-tabs__item.is-active::after) {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  border-radius: 2px;
  background: var(--c-primary);
}
.sub-tabs :deep(.el-tabs__header) {
  margin-bottom: 14px;
}
.tab-badge {
  display: inline-block;
  margin-left: 4px;
  padding: 0 6px;
  height: 16px;
  line-height: 16px;
  border-radius: 8px;
  background: #f56c6c;
  color: #fff;
  font-size: 11px;
}
.danger {
  color: #f56c6c;
}
.cell-sub {
  margin-top: 2px;
  color: var(--c-muted);
  font-size: 12px;
  line-height: 1.4;
}
.cell-sub.danger {
  color: #f56c6c;
}
.two {
  display: flex;
  gap: 12px;
}
.two :deep(.el-form-item) {
  flex: 1;
}
</style>
