<template>
  <el-card shadow="never" class="repair-orders-card" data-guide="oppd-repair-orders">
    <template #header>
      <div class="repair-orders-header">
        <span>维修工单</span>
        <el-button v-if="fulfillment.canManage && remaining.size" type="primary" size="small" @click="openBatch">批量关联工单</el-button>
      </div>
    </template>
    <div v-if="fulfillment.coverage.length" class="repair-orders-coverage">
      <el-tag v-for="item in fulfillment.coverage" :key="item.model" :type="item.missing && !fulfillment.exception ? 'warning' : 'info'" effect="plain">
        {{ item.model }} {{ item.linked }}/{{ item.quantity }} 台{{ item.missing ? ` · 缺少 ${item.missing} 台` : '' }}
      </el-tag>
    </div>
    <el-table v-if="fulfillment.orders.length" :data="pageRows" row-key="workOrderNo" highlight-current-row max-height="360" size="small">
      <el-table-column prop="workOrderNo" label="服务工单" min-width="146" show-overflow-tooltip/>
      <el-table-column prop="modelCode" label="型号" width="62"/>
      <el-table-column label="序列号（SN）" min-width="106" show-overflow-tooltip><template #default="{row}">{{ row.serialNo || '—' }}</template></el-table-column>
      <el-table-column label="来源" width="70"><template #default="{row}">{{ row.source==='QUOTE' ? '签约报价' : '交付补录' }}</template></el-table-column>
      <el-table-column v-if="fulfillment.canManage && hasSupplement" label="操作" width="55">
        <template #default="{row}"><el-button v-if="row.source==='FULFILLMENT'" link type="danger" size="small" @click="unlink(row)">解除</el-button></template>
      </el-table-column>
    </el-table>
    <p v-else class="repair-orders-empty">{{ opportunity.status==='OPEN' ? '签约后可关联工单' : '暂无关联工单' }}</p>
    <el-pagination v-if="fulfillment.orders.length>10" v-model:current-page="page" :page-size="10" :total="fulfillment.orders.length" layout="total, prev, pager, next" class="repair-orders-pager"/>
    <el-descriptions v-if="fulfillment.exception" :column="1" border size="small" class="repair-orders-exception">
      <el-descriptions-item label="未关联设备">{{ fulfillment.exception.uncovered.map(item=>`${item.model} × ${item.quantity}`).join('、') }}</el-descriptions-item>
      <el-descriptions-item label="未关联原因">{{ fulfillment.exception.reason }}</el-descriptions-item>
      <el-descriptions-item label="验收凭据">{{ fulfillment.exception.evidence }}</el-descriptions-item>
    </el-descriptions>
    <BatchRepairWorkOrders v-if="batchOrders" :orders="batchOrders" :capacity="remaining" @close="batchOrders=null" @apply="addOrders"/>
  </el-card>
</template>

<script setup>
import {computed, ref, watch} from 'vue'
import {ElMessage, ElMessageBox} from 'element-plus'
import Mock from '@/mock'
import BatchRepairWorkOrders from './BatchRepairWorkOrders.vue'

const props = defineProps({opportunity:Object,fulfillment:Object})
const emit = defineEmits(['saved'])
const batchOrders = ref(null)
const page = ref(1)
const remaining = computed(() => new Map(props.fulfillment.coverage.filter(item=>item.missing>0).map(item=>[item.model,item.missing])))
const pageRows = computed(() => props.fulfillment.orders.slice((page.value-1)*10,page.value*10))
const hasSupplement = computed(() => props.fulfillment.orders.some(row=>row.source==='FULFILLMENT'))
watch(() => props.fulfillment.orders.length, length=>{page.value=Math.min(page.value,Math.max(1,Math.ceil(length/10)))})

function openBatch() {
  const result = Mock.listOpportunityRepairWorkOrderOptions(props.opportunity.oppId)
  if (result.code!==200) return ElMessage.error(result.msg)
  batchOrders.value = result.rows
}
function save(payload) {
  const result = Mock.saveOpportunityRepairWorkOrders(props.opportunity.oppId,{rowVersion:props.opportunity.rowVersion,...payload})
  if (result.code!==200) {
    ElMessage.error(result.msg)
    return false
  }
  emit('saved')
  return true
}
function addOrders(orders) {
  if (save({workOrderNos:orders.map(order=>order.workOrderNo)})) {
    batchOrders.value = null
    ElMessage.success('工单已关联')
  }
}
async function unlink(row) {
  try {
    await ElMessageBox.confirm(`确认解除工单 ${row.workOrderNo} 的关联？`,'解除工单关联',
      {type:'warning',confirmButtonText:'解除关联',cancelButtonText:'取消',confirmButtonClass:'el-button--danger'})
  } catch { return }
  if (save({removeWorkOrderNo:row.workOrderNo})) ElMessage.success('已解除关联')
}
</script>

<style scoped>
.repair-orders-card { margin-bottom:12px; }
.repair-orders-header { display:flex; justify-content:space-between; align-items:center; gap:12px; }
.repair-orders-coverage { display:flex; flex-wrap:wrap; gap:6px; margin-bottom:12px; }
.repair-orders-empty { margin:8px 0; color:var(--c-muted); font-size:13px; }
.repair-orders-pager,.repair-orders-exception { margin-top:12px; }
</style>
