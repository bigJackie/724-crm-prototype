<template>
  <el-dialog :model-value="true" append-to-body title="批量关联工单" width="min(860px, 94vw)" @close="emit('close')">
    <div class="batch-order-filters">
      <el-input v-model="keyword" clearable placeholder="搜索工单号 / 型号 / 序列号 / 故障" aria-label="搜索服务工单"/>
      <el-button :disabled="!filtered.some(order=>!selected.has(order.workOrderNo))" @click="selectFiltered">全选筛选结果</el-button>
    </div>
    <el-table :data="pageRows" row-key="workOrderNo" highlight-current-row max-height="380" empty-text="没有可关联的工单">
      <el-table-column width="52" align="center">
        <template #default="{row}">
          <el-checkbox :model-value="selected.has(row.workOrderNo)" :disabled="!selected.has(row.workOrderNo) && !canSelect(row)"
            :aria-label="`选择工单 ${row.workOrderNo}`" @change="toggle(row,$event)"/>
        </template>
      </el-table-column>
      <el-table-column prop="workOrderNo" label="服务工单" min-width="170" show-overflow-tooltip/>
      <el-table-column prop="modelCode" label="型号" width="82"/>
      <el-table-column prop="repairCode" label="报价代码" min-width="155" show-overflow-tooltip/>
      <el-table-column prop="serialNo" label="序列号（SN）" min-width="145" show-overflow-tooltip/>
    </el-table>
    <el-pagination v-if="filtered.length>10" v-model:current-page="page" :page-size="10" :total="filtered.length" layout="total, prev, pager, next" class="batch-order-pages"/>
    <template #footer>
      <div class="batch-order-footer">
        <span>已选 {{ chosen.length }} 台</span>
        <div><el-button @click="emit('close')">取消</el-button><el-button type="primary" :disabled="!chosen.length" @click="emit('apply',chosen)">关联工单</el-button></div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import {computed, ref, watch} from 'vue'
import {ElMessage} from 'element-plus'
import {modelTotals} from '@/lib/quote/opportunity-basis'

const props = defineProps({ orders:Array, capacity:Map })
const emit = defineEmits(['close','apply'])
const keyword = ref('')
const page = ref(1)
const selected = ref(new Set())
const chosen = computed(() => props.orders.filter(order=>selected.value.has(order.workOrderNo)))
const countModels = orders => modelTotals(orders.map(order=>({...order,quantity:1})), 'modelCode')
const counts = computed(() => countModels(chosen.value))
const filtered = computed(() => {
  const search = keyword.value.trim().toLowerCase()
  return props.orders.filter(order=>[order.workOrderNo,order.modelCode,order.serialNo,order.repairCode,order.faultSymptom,order.projectName]
    .some(value=>String(value || '').toLowerCase().includes(search)))
})
const pageRows = computed(() => filtered.value.slice((page.value-1)*10,page.value*10))
watch(keyword,()=>{page.value=1})

function canSelect(order) {
  return (counts.value.get(order.modelCode) || 0) < (props.capacity.get(order.modelCode) || 0)
}
function toggle(order, enabled) {
  if (enabled && canSelect(order)) selected.value.add(order.workOrderNo)
  else if (!enabled) selected.value.delete(order.workOrderNo)
}
function selectFiltered() {
  const combined = new Set([...selected.value,...filtered.value.map(order=>order.workOrderNo)])
  const total = countModels(props.orders.filter(order=>combined.has(order.workOrderNo)))
  const overflow = [...total].filter(([model,qty])=>qty > (props.capacity.get(model) || 0)).map(([model])=>model)
  if (overflow.length) return ElMessage.warning(`${overflow.join('、')} 的工单已超过可关联数量，请缩小筛选范围或取消部分勾选`)
  selected.value = combined
}
</script>

<style scoped>
.batch-order-filters,.batch-order-footer { display:flex; align-items:center; gap:10px; justify-content:space-between; }
.batch-order-filters { margin-bottom:12px; }
.batch-order-filters .el-input { max-width:420px; }
.batch-order-pages { margin-top:12px; }
</style>
