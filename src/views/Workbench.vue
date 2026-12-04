<template>
  <div v-if="data">
    <!-- 页头：按部门角色进入不同面板，问候语里带上数据范围 -->
    <div class="page-head">
      <div>
        <div class="page-title">{{ greeting }}，{{ data.me.name }}</div>
        <div class="page-sub">
          {{ data.me.dept }} · {{ roleName }}
          <span class="scope-pill">{{ data.scopeText }}</span>
        </div>
      </div>
      <div class="page-actions">
        <el-button v-if="data.panel === 'lead'" type="primary" :icon="Plus" @click="go('/lead', { tab: 'pool', create: '1' })">
          登记新线索
        </el-button>
        <el-button v-if="data.panel === 'report'" :icon="DataLine" @click="go('/report', { tab: 'overview' })">
          打开完整报表
        </el-button>
        <el-button v-if="data.panel === 'biz-placeholder'" type="primary" @click="go('/quotes')">
          打开报价单
        </el-button>
      </div>
    </div>

    <el-card v-if="data.panel==='quote-review'" shadow="never" class="mb12 review-card">
      <div class="review-card__row">
        <div><b>待我审批</b><div class="muted">报价经管首审</div></div>
        <div class="review-stats">
          <div><b>{{ approvalCount }}</b><span>待审批</span></div>
          <div><b>{{ overdueCount }}</b><span>超 24 小时</span></div>
          <div><b>{{ handledCount }}</b><span>已处理</span></div>
        </div>
        <el-button type="primary" @click="go('/workbench',{tab:'approvals',scope:'pending'})">进入审批进度</el-button>
      </div>
    </el-card>
    <el-card v-if="data.panel==='quote-review'" shadow="never">
      <template #header>
        <div class="card-head"><span class="card-head__title">待我审批</span><el-button link type="primary" @click="go('/workbench',{tab:'approvals',scope:'pending'})">查看全部</el-button></div>
      </template>
      <el-empty v-if="!pendingRows.length" description="当前没有待审批的报价" :image-size="70" />
      <el-table v-else :key="pendingRows.map(row=>row.revisionRef).join('|')" highlight-current-row row-key="revisionRef" :data="pendingRows" size="small" @row-click="openApproval">
        <el-table-column prop="revisionRef" label="报价单号 / 修订" min-width="150"/>
        <el-table-column label="项目 / 客户" min-width="220" show-overflow-tooltip>
          <template #default="{row}"><b>{{ row.projectName || '—' }}</b><div class="table-sub">{{ row.customerName }}</div></template>
        </el-table-column>
        <el-table-column label="等待" width="90"><template #default="{row}">{{ waitTime(row) }}</template></el-table-column>
        <el-table-column label="操作" width="70"><template #default="{row}"><el-button link type="primary" @click.stop="openApproval(row)">处理</el-button></template></el-table-column>
      </el-table>
    </el-card>
    <el-card v-else-if="approvalCount && data.panel!=='lead'" shadow="never" class="mb12">
      <el-button link type="primary" @click="go('/workbench',{tab:'approvals',scope:'pending'})">待我审批 · {{ approvalCount }}</el-button>
    </el-card>

    <!-- ============ 线索跟进面板 / 经营报表页 ============ -->
    <template v-if="['lead','report'].includes(data.panel)">
      <!-- 4 个指标：原文口径，点击直达对应列表 -->
      <div class="kpis">
        <div
          v-for="m in data.metrics"
          :key="m.key"
          class="kpi"
          :class="'kpi--' + m.tone"
          :data-guide="'kpi-' + m.key"
          @click="go(m.to, m.query)"
        >
          <div class="kpi__icon">
            <el-icon><component :is="ICONS[m.icon]" /></el-icon>
          </div>
          <div class="kpi__main">
            <div class="kpi__val">{{ m.value }}</div>
            <div class="kpi__label" :title="m.hint">{{ m.label }}</div>

          </div>
          <el-icon class="kpi__arrow"><ArrowRight /></el-icon>
        </div>
      </div>

      <el-row :gutter="18">
        <!-- 待办 -->
        <el-col v-if="data.panel !== 'report'" :xs="24" :lg="10">
          <el-card shadow="never" class="mb12">
            <template #header>
              <div class="card-head">
                <span class="card-head__title">待我处理</span>
                <span class="muted">{{ todos.length ? '按紧急程度排序' : '' }}</span>
              </div>
            </template>
            <el-empty v-if="!todos.length" description="当前没有待办，可以安心跟进客户" :image-size="70" />
            <div v-else class="todos" data-guide="todos">
              <div v-for="t in todos" :key="t.key" class="todo" @click="go(t.to, t.query)">
                <span class="todo__dot" :class="'todo__dot--' + toneOf(t.count)"></span>
                <div class="todo__main">
                  <div class="todo__label">
                    {{ t.label }}
                    <b class="todo__count">{{ t.count }}</b>
                  </div>
                  <div class="todo__hint">{{ t.hint }}</div>
                </div>
                <el-icon class="todo__arrow"><ArrowRight /></el-icon>
              </div>
            </div>
          </el-card>
        </el-col>

        <!-- 最近 / 快捷入口 -->
        <el-col :xs="24" :lg="data.panel === 'report' ? 24 : 14">
          <el-card v-if="data.panel === 'lead'" shadow="never" class="mb12">
            <template #header>
              <div class="card-head">
                <span class="card-head__title">在跟的线索</span>
                <el-button link type="primary" @click="go('/assign', { tab: 'my' })">查看全部</el-button>
              </div>
            </template>
            <el-empty v-if="!data.recent.length" description="还没有在跟的线索" :image-size="70" />
            <el-table highlight-current-row v-else :data="data.recent" size="small" @row-click="(r) => openLead(r)">
              <el-table-column label="编号" width="92">
                <template #default="{ row }"><span class="mono">{{ row.leadCode }}</span></template>
              </el-table-column>
              <el-table-column prop="customerName" label="客户" min-width="180" show-overflow-tooltip />
              <el-table-column label="状态" width="96">
                <template #default="{ row }">{{ statusName(row.status) }}</template>
              </el-table-column>
              <el-table-column label="下次跟进" width="150">
                <template #default="{ row }">
                  <span :class="row.overdue ? 'danger' : ''">{{ row.nextFollowTime || '未安排' }}</span>
                </template>
              </el-table-column>
              <el-table-column label="操作" width="72">
                <template #default="{ row }">
                  <el-button link type="primary" @click.stop="openLead(row)">档案</el-button>
                </template>
              </el-table-column>
            </el-table>
          </el-card>

          <el-card v-if="data.panel === 'report'" shadow="never" class="mb12">
            <template #header><span class="card-head__title">常用报表</span></template>
            <div class="quick">
              <div v-for="q in data.quickLinks" :key="q.label" class="quick__item" @click="go(q.to, q.query)">
                <el-icon><DataLine /></el-icon>
                <span>{{ q.label }}</span>
              </div>
            </div>
            <el-divider />
            <div class="winrate" title="赢单数 ÷（赢单数＋丢单数）">
              成单率
              <b>{{ data.winRate }}%</b>

            </div>
          </el-card>
        </el-col>
      </el-row>

    </template>

    <template v-else-if="data.panel==='biz-placeholder'">
      <div class="biz-kpis">
        <div class="biz-kpi"><span>我的报价</span><b>{{ bizStats.currentTotal || 0 }}</b></div>
        <div class="biz-kpi"><span>待审批</span><b>{{ bizApproval.pending }}</b></div>
        <div class="biz-kpi"><span>已退回</span><b>{{ bizApproval.returned }}</b></div>
        <div class="biz-kpi biz-kpi--link" @click="go('/opportunity',{project_stage:'ACCEPTED',status:'WIN'})"><span>待回款闭环</span><b>{{ bizAgingCount }}</b></div>
      </div>
      <el-card shadow="never">
        <template #header>
          <div class="card-head"><span class="card-head__title">最近报价</span><span class="muted">合同、回款、续约数据尚未接入</span></div>
        </template>
        <el-empty v-if="!bizQuotes.length" description="当前没有报价" :image-size="70">
          <el-button class="mt12" type="primary" @click="go('/quotes')">去报价单</el-button>
        </el-empty>
        <el-table v-else highlight-current-row row-key="quoteNo" :data="bizQuotes" size="small" @row-click="openQuote">
          <el-table-column label="报价单号" min-width="130">
            <template #default="{row}"><span class="mono">{{ row.quoteNo }}</span><div class="table-sub">v{{ row.revisionNo }}</div></template>
          </el-table-column>
          <el-table-column label="项目 / 客户" min-width="200" show-overflow-tooltip>
            <template #default="{row}"><b>{{ row.projectName || '—' }}</b><div class="table-sub">{{ row.customerName }}</div></template>
          </el-table-column>
          <el-table-column label="状态" width="100">
            <template #default="{row}"><QuoteStatusTag :status="row.status" :label="quoteStatuses.find(x=>x.value===row.status)?.label"/><div v-if="row.approval && row.approval.status!=='UNSUBMITTED'" class="table-sub">{{ quoteApprovalLabels[row.approval.status] }}</div></template>
          </el-table-column>
          <el-table-column label="含税合计" min-width="120" align="right">
            <template #default="{row}">{{ fenToYuanText(row.amountInclTaxFen) }}</template>
          </el-table-column>
          <el-table-column label="操作" width="70">
            <template #default="{row}"><el-button link type="primary" @click.stop="openQuote(row)">查看</el-button></template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>

    <!-- ============ 工程师：本期不做内容 ============ -->
    <el-card v-else-if="data.placeholder" shadow="never">
      <el-result icon="info" :title="data.placeholder.title + '（本期未接入）'" :sub-title="data.placeholder.need + ' 不在本系统内'">
        <template #extra>

          <el-button type="primary" plain @click="go(data.placeholder.fallback.to, data.placeholder.fallback.query)">
            {{ data.placeholder.fallback.label }}
          </el-button>
        </template>
      </el-result>
    </el-card>
  </div>

  <el-skeleton v-else :rows="6" animated />
</template>

<script setup>
/* 角色化首页 —— 登录后按部门角色进入不同面板（飞书需求 5.10）。
 *
 * 这里不写任何统计逻辑：所有数字来自 mock/workbench.js，
 * 那个文件又复用 report.js 的判定函数，保证工作台与报表口径一致。
 */
import { computed, inject, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  ArrowRight, Plus, Bell, Phone, Trophy, Document, Star, TrendCharts, DataLine,
} from '@element-plus/icons-vue'
import Mock from '@/mock'
import { ROLE_LABEL, STATUS_MAP } from '@/mock/constants.js'
import { fenToYuanText } from '@/quote-display'
import { quoteApprovalLabels } from '@/lib/quote/approval-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const router = useRouter()
const data = ref(null)
const approvalCount = ref(0)
const handledCount = ref(0)
const overdueCount = ref(0)
const bizQuotes = ref([])
const bizStats = ref({})
const bizApproval = ref({ pending: 0, returned: 0 })
const bizAgingCount = ref(0)
const pendingRows = ref([])
const quoteStatuses = ref([])
const todos = computed(()=>[
  ...(approvalCount.value ? [{key:'quote-approval',label:'待我审批',count:approvalCount.value,to:'/workbench',query:{tab:'approvals',scope:'pending'}}] : []),
  ...(data.value?.todos || []),
])
const reloadApprovals=()=>{
  const pending=Mock.listQuoteApprovals({scope:'pending'})
  const handled=Mock.listQuoteApprovals({scope:'handled'})
  approvalCount.value=pending.total || 0
  handledCount.value=handled.total || 0
  pendingRows.value=(pending.rows||[]).slice(0,5)
  const now=Date.now()
  overdueCount.value=(pending.rows||[]).filter(row=>row.updatedAtMs && now-row.updatedAtMs>24*3600*1000).length
}
watch(inject('approvalInboxEpoch',ref(0)),reloadApprovals)

const ICONS = { Bell, Phone, Plus, Trophy, Document, Star, TrendCharts, DataLine }

const roleName = computed(() => (data.value ? ROLE_LABEL[data.value.me.role] || data.value.me.role : ''))

const greeting = computed(() => {
  const h = new Date().getHours()
  if (h < 6) return '凌晨好'
  if (h < 12) return '上午好'
  if (h < 14) return '中午好'
  if (h < 18) return '下午好'
  return '晚上好'
})

const toneOf = (n) => (n >= 5 ? 'danger' : n >= 2 ? 'warn' : 'info')
const statusName = (s) => (STATUS_MAP[s] ? STATUS_MAP[s].label : s)

function go(path, query) {
  router.push({ path, query: query || {} })
}

function openLead(row) {
  router.push({ name: 'lead-detail', params: { id: row.leadId } })
}

function loadBizQuotes() {
  const result = Mock.listQuotes({ pageSize: 5 })
  bizQuotes.value = result.rows || []
  bizStats.value = result.stats || {}
  bizAgingCount.value = Mock.reportPipeline({}).data?.pendingPaymentClosure || 0
  const approvals = Mock.listQuoteApprovals({ scope: 'submitted' }).rows || []
  bizApproval.value = {
    pending: approvals.filter(row => ['REVIEW', 'ESCALATED'].includes(row.approvalStatus)).length,
    returned: approvals.filter(row => row.approvalStatus === 'RETURNED').length,
  }
}

function openQuote(row) {
  router.push(`/quote/${row.revisionRef || row.quoteNo}/preview`)
}

function openApproval(row) {
  router.push(`/quote/${row.revisionRef}/preview?section=approval`)
}

function waitTime(row) {
  const started = row.updatedAtMs ?? Date.parse(String(row.updatedAt || '').replace(' ', 'T'))
  if (!Number.isFinite(started)) return '—'
  const minutes = Math.max(0, Math.floor((Date.now() - started) / 60000))
  if (minutes >= 1440) return Math.floor(minutes / 1440) + ' 天'
  if (minutes >= 60) return Math.floor(minutes / 60) + ' 小时'
  return minutes ? minutes + ' 分钟' : '刚刚'
}

onMounted(() => {
  const r = Mock.workbench()
  data.value = r.data
  quoteStatuses.value = Mock.quoteEnums().data?.statuses || []
  if (data.value?.panel === 'biz-placeholder') loadBizQuotes()
  reloadApprovals()
})
</script>

<style scoped>
.biz-kpis{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px;margin-bottom:20px}
.biz-kpi{padding:16px 18px;background:var(--c-card);border-radius:var(--c-radius);box-shadow:var(--c-shadow-xs)}
.biz-kpi--link{cursor:pointer}
.biz-kpi span{display:block;font-size:12px;color:var(--c-muted)}
.biz-kpi b{display:block;margin-top:6px;font-size:24px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.table-sub{font-size:12px;color:var(--c-muted);margin-top:5px}
@media(max-width:900px){.biz-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}}
.review-card__row{display:flex;align-items:center;gap:18px}
.review-card__row b{font-size:16px}
.review-stats{display:flex;gap:32px;margin-left:auto}
.review-stats div{text-align:right}
.review-stats b{display:block;font-size:26px;line-height:1.1;font-weight:650;font-variant-numeric:tabular-nums}
.review-stats span{display:block;margin-top:4px;font-size:12px;color:var(--c-muted)}
@media(max-width:760px){.review-card__row{flex-wrap:wrap}.review-stats{width:100%;margin-left:0;justify-content:space-between}.review-card__row .el-button{width:100%}}
.scope-pill {
  display: inline-block;
  margin-left: 8px;
  font-size: 11.5px;
  color: var(--c-primary);
  background: var(--c-primary-50);
  border-radius: var(--c-pill);
  padding: 2px 10px;
}

/* ---------- 指标卡 ---------- */
.kpis {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 18px;
  margin-bottom: 18px;
}
@media (max-width: 1100px) {
  .kpis {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 640px) {
  .kpis {
    gap: 10px;
  }
  .kpi {
    padding: 14px 12px;
    gap: 10px;
  }
  .kpi__icon {
    width: 32px;
    height: 32px;
  }
}
.kpi {
  background: var(--c-card);
  border-radius: var(--c-radius);
  padding: 20px 20px 18px;
  display: flex;
  align-items: flex-start;
  gap: 14px;
  box-shadow: var(--c-shadow);
  border: 1px solid rgba(0, 0, 0, 0.04);
  cursor: pointer;
  position: relative;
  transition: transform 0.28s var(--c-ease), box-shadow 0.28s var(--c-ease);
}
.kpi:hover {
  transform: translateY(-2px);
  box-shadow: var(--c-shadow-md);
}
.kpi__icon {
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  font-size: 18px;
}
.kpi--primary .kpi__icon {
  background: var(--c-primary-50);
  color: var(--c-primary);
}
.kpi--warning .kpi__icon {
  background: var(--c-warn-50);
  color: var(--c-warn-text);
}
.kpi--success .kpi__icon {
  background: var(--c-success-50);
  color: var(--c-success-text);
}
.kpi--danger .kpi__icon {
  background: var(--c-danger-50);
  color: var(--c-danger-text);
}
.kpi__main {
  flex: 1;
  min-width: 0;
}
.kpi__val {
  font-size: 30px;
  font-weight: 600;
  letter-spacing: -0.028em;
  line-height: 1.1;
  color: var(--c-ink);
  font-variant-numeric: tabular-nums;
}
.kpi__label {
  font-size: 13px;
  color: var(--c-ink-2);
  margin-top: 2px;
}
.kpi__hint {
  font-size: 11.5px;
  color: var(--c-muted-2);
  margin-top: 3px;
}
.kpi__arrow {
  position: absolute;
  right: 14px;
  bottom: 14px;
  font-size: 13px;
  color: var(--c-muted-2);
  opacity: 0;
  transition: opacity 0.24s var(--c-ease);
}
.kpi:hover .kpi__arrow {
  opacity: 1;
}

/* ---------- 待办 ---------- */
.todos {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.todo {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 10px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.2s var(--c-ease);
}
.todo:hover {
  background: var(--c-fill-2);
}
.todo__dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  flex: 0 0 7px;
}
.todo__dot--danger {
  background: var(--c-danger);
}
.todo__dot--warn {
  background: var(--c-warn);
}
.todo__dot--info {
  background: var(--c-primary);
}
.todo__main {
  flex: 1;
  min-width: 0;
}
.todo__label {
  font-size: 13.5px;
  color: var(--c-ink);
  font-weight: 500;
}
.todo__count {
  margin-left: 7px;
  font-size: 13px;
  color: var(--c-primary);
}
.todo__hint {
  font-size: 11.5px;
  color: var(--c-muted-2);
  margin-top: 1px;
}
.todo__arrow {
  font-size: 13px;
  color: var(--c-muted-2);
}

/* ---------- 快捷入口 ---------- */
.quick {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
.quick__item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 14px;
  border-radius: 12px;
  background: var(--c-fill);
  font-size: 13px;
  color: var(--c-ink-2);
  cursor: pointer;
  transition: all 0.22s var(--c-ease);
}
.quick__item:hover {
  background: var(--c-primary-50);
  color: var(--c-primary);
}
.winrate {
  font-size: 13px;
  color: var(--c-ink-2);
}
.winrate b {
  font-size: 22px;
  color: var(--c-success-text);
  margin: 0 8px;
}
.note {
  margin-top: 2px;
}
.ph-body {
  text-align: left;
  max-width: 620px;
  margin: 0 auto 16px;
  font-size: 13px;
  color: var(--c-ink-2);
  line-height: 1.9;
}
.ph-body b {
  color: var(--c-ink);
}
</style>
