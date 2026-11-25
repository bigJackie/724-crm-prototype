<template>
  <el-card shadow="never">
    <el-tabs :model-value="scope" class="approval-scopes" aria-label="审批范围" @update:model-value="changeScope">
      <el-tab-pane v-for="item in scopes" :key="item.value" :name="item.value">
        <template #label>
          <span class="scope-label">{{ item.label }}
            <span v-if="item.value==='pending' && pendingCount" class="pending-dot" role="img" :aria-label="`${pendingCount} 条待办`" :title="`${pendingCount} 条待办`" />
          </span>
        </template>
      </el-tab-pane>
    </el-tabs>
    <div class="approval-filters">
      <el-input v-model="keyword" clearable placeholder="报价单号 / 客户 / 项目"/>
      <el-select v-model="status" clearable placeholder="全部节点" aria-label="审批节点">
        <el-option v-for="(label,key) in quoteApprovalLabels" :key="key" :value="key" :label="label"/>
      </el-select>
      <el-button @click="load">刷新</el-button>
    </div>
    <el-alert v-if="error" :title="error" type="error" :closable="false"/>
    <el-table v-else :data="filtered.slice((page-1)*10,page*10)" row-key="revisionRef" highlight-current-row empty-text="暂无符合条件的报价审批">
      <el-table-column type="expand">
        <template #default="{row}"><div class="approval-events">
          <el-timeline>
            <el-timeline-item v-for="(event,index) in row.events" :key="index" :timestamp="event.at">
              <b>{{ quoteApprovalLabels[event.status] }} · {{ event.by }}</b><div v-if="event.reason">{{ event.reason }}</div>
            </el-timeline-item>
          </el-timeline>
        </div></template>
      </el-table-column>
      <el-table-column prop="revisionRef" label="报价单号 / 修订" min-width="138"/>
      <el-table-column label="项目 / 客户" min-width="166" show-overflow-tooltip>
        <template #default="{row}"><b>{{ row.projectName || '—' }}</b><div class="muted">{{ row.customerName }}</div></template>
      </el-table-column>
      <el-table-column label="当前节点" min-width="102">
        <template #default="{row}"><el-tag :type="quoteApprovalTone(row.approvalStatus)" size="small">{{ quoteApprovalLabels[row.approvalStatus] }}</el-tag></template>
      </el-table-column>
      <el-table-column label="报价状态" min-width="84">
        <template #default="{row}"><QuoteStatusTag :status="row.quoteStatus" :label="quoteStatuses.find(x=>x.value===row.quoteStatus)?.label"/></template>
      </el-table-column>
      <el-table-column label="当前处理人" min-width="96"><template #default="{row}">{{ row.assigneeName || '—' }}</template></el-table-column>
      <el-table-column label="等待时长" width="80"><template #default="{row}">{{ row.assigneeName ? waitTime(row) : '—' }}</template></el-table-column>
      <el-table-column label="最近处理" min-width="136"><template #default="{row}">{{ shortTime(row.updatedAt) }}</template></el-table-column>
      <el-table-column v-if="filtered.some(row=>row.canOpen)" label="操作" width="68">
        <template #default="{row}">
          <el-button v-if="row.canOpen" link type="primary" @click="router.push({name:'quote-preview',params:{id:row.revisionRef},query:{section:'approval'}})">查看</el-button>
        </template>
      </el-table-column>
    </el-table>
    <el-pagination v-if="!error && filtered.length>10" v-model:current-page="page" :total="filtered.length" :page-size="10" layout="total,prev,pager,next" class="mt12"/>
  </el-card>
</template>

<script setup>
import {computed, inject, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'
import Mock from '@/mock'
import {canCap} from '@/permissions'
import {quoteApprovalLabels,quoteApprovalTone} from '@/lib/quote/approval-display'
import QuoteStatusTag from './components/QuoteStatusTag.vue'

const route=useRoute(), router=useRouter()
const role=Mock.crmMe().data.role
const canReview=canCap(role,'quote.approval.review'), canSubmitApproval=canCap(role,'quote.issue')
const scopes=[
  ...(canReview ? [{value:'pending',label:'待我审批'}] : []),
  ...(canSubmitApproval ? [{value:'submitted',label:'我提交的'}] : []),
  ...(canReview ? [{value:'handled',label:'我已处理'}] : []),
  ...(canCap(role,'quote.approval.all') ? [{value:'all',label:'全部审批'}] : []),
]
const defaultScope=canReview?'pending':'submitted'
const scope=computed(()=>scopes.some(item=>item.value===route.query.scope) ? route.query.scope : defaultScope)
const rows=ref([]), keyword=ref(String(route.query.quote || '')), status=ref(''), error=ref(''), page=ref(1), checkedAt=ref(Date.now())
const pendingCount=ref(0)
const quoteStatuses=Mock.quoteEnums().data?.statuses || []
const filtered=computed(()=>{
  const query=keyword.value.trim().toLowerCase()
  return rows.value.filter(row=>(!status.value || row.approvalStatus===status.value) &&
    [row.revisionRef,row.customerName,row.projectName].some(value=>String(value || '').toLowerCase().includes(query)))
})
function changeScope(value) {
  if (value===scope.value) return
  router.replace({query:{...route.query,tab:'approvals',scope:value,quote:undefined}})
}
function load() {
  const result=Mock.listQuoteApprovals({scope:scope.value})
  const pending=scope.value==='pending' ? result : Mock.listQuoteApprovals({scope:'pending'})
  pendingCount.value=pending.total || 0
  error.value=result.code===200 ? '' : result.msg
  rows.value=result.rows || []
  checkedAt.value=Date.now()
  page.value=1
}
function waitTime(row) {
  const started=row.updatedAtMs ?? Date.parse(String(row.updatedAt || '').replace(' ','T'))
  if (!Number.isFinite(started)) return '—'
  const minutes=Math.max(0,Math.floor((checkedAt.value-started)/60000))
  if (minutes>=1440) return Math.floor(minutes/1440)+' 天'
  if (minutes>=60) return Math.floor(minutes/60)+' 小时'
  return minutes ? minutes+' 分钟' : '刚刚'
}
const shortTime = value => String(value || '').slice(0,16)
watch([scope,inject('approvalInboxEpoch',ref(0))],load,{immediate:true})
watch(()=>route.query.quote,value=>{keyword.value=String(value || '')})
watch([keyword,status],()=>{page.value=1})
</script>

<style scoped>
.scope-label{display:inline-flex;align-items:center;gap:6px}
.pending-dot{width:7px;height:7px;border-radius:50%;background:var(--el-color-danger)}
.approval-scopes :deep(.el-tabs__header){margin-bottom:12px}
.approval-filters{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:14px}
.approval-filters .el-select{width:148px}
.approval-filters .el-input{width:225px}
.approval-events{padding:14px 20px}
</style>
