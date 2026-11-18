<template>
 <el-card shadow="never"><template #header><div class="repair-settings-head"><b>故障现象</b><el-button v-if="canConfig" type="primary" @click="open()">新增故障现象</el-button></div></template>
  <el-input v-model="keyword" clearable placeholder="搜索故障现象" class="fault-search"/>
  <el-table highlight-current-row row-key="id" :data="filtered.slice((page-1)*10,page*10)" max-height="max(160px, calc(100dvh - 490px))">
   <el-table-column prop="name" label="故障现象" min-width="180" show-overflow-tooltip/><el-table-column prop="references" label="引用代码数" width="110"/>
   <el-table-column label="启用" width="90"><template #default="{row}"><el-switch :model-value="row.status==='ENABLED'" :disabled="!canConfig" :aria-label="`切换故障现象 ${row.name} 启用状态`" @change="toggle(row,$event)"/></template></el-table-column>
   <el-table-column v-if="canConfig" label="操作" width="140"><template #default="{row}"><el-button link type="primary" :disabled="row.status==='ENABLED'" @click="open(row)">编辑</el-button><el-button link type="danger" :disabled="row.status==='ENABLED'||row.references>0" @click="remove(row)">删除</el-button></template></el-table-column>
  </el-table>
  <el-pagination v-model:current-page="page" :page-size="10" :total="filtered.length" layout="total, prev, pager, next" class="mt12"/>
  <el-dialog append-to-body v-model="dialog.visible" :title="dialog.id?'编辑故障现象':'新增故障现象'" width="440px"><el-form label-position="top"><el-form-item label="故障现象" required :error="dialog.error"><el-input v-model="dialog.name" maxlength="100"/></el-form-item></el-form><template #footer><el-button @click="dialog.visible=false">取消</el-button><el-button type="primary" @click="save">确定</el-button></template></el-dialog>
 </el-card>
</template>
<script setup>
import {computed,onMounted,reactive,ref,watch} from 'vue'
import {ElMessage,ElMessageBox} from 'element-plus'
import Mock from '@/mock'
import {canCap} from '@/permissions'
const canConfig=canCap(Mock.crmMe().data?.role,'quote.config'),rows=ref([]),keyword=ref(''),page=ref(1),dialog=reactive({visible:false,id:null,name:'',error:''})
const filtered=computed(()=>rows.value.filter(row=>row.name.toLowerCase().includes(keyword.value.trim().toLowerCase())))
watch(keyword,()=>page.value=1)
function load(){const result=Mock.listQuoteRepairFaults();if(result.code!==200)return ElMessage.error(result.msg);rows.value=result.rows;page.value=Math.min(page.value,Math.max(1,Math.ceil(filtered.value.length/10)))}
function open(row){Object.assign(dialog,{visible:true,id:row?.id||null,name:row?.name||'',error:''})}
function save(){const result=Mock.saveQuoteRepairFault({id:dialog.id,name:dialog.name});if(result.code!==200){dialog.error=result.msg;return}dialog.visible=false;ElMessage.success(result.msg);load()}
async function toggle(row,enabled){if(!enabled){try{await ElMessageBox.confirm(`确认停用“${row.name}”？`,'停用故障现象',{type:'warning',confirmButtonClass:'el-button--danger',confirmButtonText:'确认停用',cancelButtonText:'取消'})}catch{return}}const result=Mock.setQuoteRepairFaultStatus({id:row.id,enabled});if(result.code!==200)return ElMessage.error(result.msg);ElMessage.success(result.msg);load()}
async function remove(row){try{await ElMessageBox.confirm(`确认删除“${row.name}”？`,'删除故障现象',{type:'warning',confirmButtonClass:'el-button--danger',confirmButtonText:'确认删除',cancelButtonText:'取消'})}catch{return}const result=Mock.deleteQuoteRepairFault({id:row.id});if(result.code!==200)return ElMessage.error(result.msg);ElMessage.success(result.msg);load()}
onMounted(load)
</script>
<style scoped>.repair-settings-head{display:flex;align-items:center;justify-content:space-between;gap:12px}.fault-search{width:min(320px,100%);margin-bottom:14px}</style>
