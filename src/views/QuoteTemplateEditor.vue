<template>
  <div class="template-editor">
    <el-form label-width="84px" label-position="left">
      <el-form-item label="标题" required :error="!String(template.title || '').trim() ? '请输入标题' : ''"><el-input v-model="template.title" :disabled="disabled" /></el-form-item>
      <el-form-item v-if="kind === 'service'" label="服务定位"><el-input v-model="template.positioning" type="textarea" :autosize="{minRows:2,maxRows:5}" :disabled="disabled" /></el-form-item>
    </el-form>
    <div class="column-editor">
      <div class="column-heading"><b>列（表头）</b><span class="muted">宽度 {{ minWidth }}–{{ maxWidth }}，按占宽比例分；改列名会同时改表头</span></div>
      <div v-for="(column,index) in template.columns" :key="column.key" class="column-row">
        <span class="muted">{{ index + 1 }}</span><el-input v-model="column.label" :disabled="disabled" aria-label="表头名称" />
        <el-input-number v-model="column.width" :min="minWidth" :max="maxWidth" :controls="false" :disabled="disabled" aria-label="列宽比例" />
        <span class="muted">宽度</span><el-button link type="danger" :disabled="disabled || template.columns.length <= 1" @click="removeColumn(index)">删除列</el-button>
      </div>
      <el-button :disabled="disabled" @click="addColumn">+ 添加列</el-button>
    </div>
    <div class="template-scroll">
      <table class="template-grid">
        <colgroup><col style="width:48px"/><col v-for="column in template.columns" :key="column.key" :style="{width: column.width / totalWidth * 100 + '%'}"/><col style="width:64px"/></colgroup>
        <thead><tr><th>序号</th><th v-for="column in template.columns" :key="column.key">{{ column.label }}</th><th>操作</th></tr></thead>
        <tbody><tr v-for="(row,index) in template.items" :key="rowKey(row)"><th>{{ index + 1 }}</th><td v-for="column in template.columns" :key="column.key"><el-input v-model="row[column.key]" type="textarea" :autosize="{minRows:2,maxRows:8}" :disabled="disabled" :aria-label="`第${index+1}行${column.label}`" /></td><td><el-button link type="danger" :disabled="disabled" @click="removeRow(index)">删除</el-button></td></tr></tbody>
      </table>
      <el-empty v-if="!template.items.length" description="暂无内容，请添加行" :image-size="50" />
    </div>
    <div class="editor-foot"><el-button type="primary" plain :disabled="disabled" @click="addRow">+ 添加行</el-button><slot /></div>
  </div>
</template>
<script setup>
import { computed } from 'vue'
import { ElMessageBox } from 'element-plus'
const props = defineProps({ template:{type:Object,required:true}, kind:{type:String,default:'service'}, disabled:Boolean })
const minWidth = computed(() => props.kind === 'inspection' ? 5 : 10)
const maxWidth = computed(() => props.kind === 'inspection' ? 100 : 60)
const totalWidth = computed(() => props.template.columns.reduce((sum,col) => sum + Number(col.width || minWidth.value),0))
const keys = new WeakMap(); let rowSequence = 0
const rowKey = row => { if (!keys.has(row)) keys.set(row,++rowSequence); return keys.get(row) }
async function confirmRemove(message) {
  try { await ElMessageBox.confirm(message,'确认删除',{type:'warning',confirmButtonText:'确认删除',confirmButtonClass:'el-button--danger',cancelButtonText:'取消'}); return true }
  catch { return false }
}
function addColumn() { props.template.columns.push({ key:'custom_' + crypto.randomUUID().replaceAll('-',''), label:'新列', width:20 }) }
async function removeColumn(index) { if (await confirmRemove('确认删除此列？保存后附页将不再显示这一列。')) props.template.columns.splice(index,1) }
function addRow() { props.template.items.push(Object.fromEntries(props.template.columns.map(col => [col.key,'']))) }
async function removeRow(index) { if (await confirmRemove('确认删除这一行内容？')) props.template.items.splice(index,1) }
</script>
<style scoped>
.template-editor :deep(.el-form-item__label) { justify-content:flex-start; text-align:left; }
.column-editor { padding:14px; background:var(--c-fill-2); border:1px solid var(--c-line); border-radius:var(--c-radius); margin:16px 0; }
.column-heading { display:flex; gap:12px; flex-wrap:wrap; font-size:12px; margin-bottom:12px; }
.column-row { display:grid; grid-template-columns:20px minmax(100px,1fr) 92px 28px 60px; gap:10px; align-items:center; margin-bottom:8px; }
.column-row :deep(.el-input-number) { width:92px; }
.template-scroll { overflow:auto; }
.template-grid { width:100%; table-layout:fixed; border-collapse:collapse; }
.template-grid th,.template-grid td { border:1px solid var(--c-line); text-align:left; padding:8px; vertical-align:top; }
.template-grid thead th { background:#202124; color:white; font-size:13px; font-weight:500; }
.template-grid tbody th { color:var(--c-muted); font-weight:400; }
.template-grid :deep(.el-textarea__inner) { background:transparent; box-shadow:none; padding:0; min-width:0; border-radius:0; }
.editor-foot { display:flex; justify-content:space-between; gap:10px; margin-top:14px; }
@media(max-width:640px) { .column-row { grid-template-columns:16px minmax(70px,1fr) 64px 52px; gap:6px; } .column-row > span:nth-last-child(2){display:none;} .column-row :deep(.el-input-number){width:64px;} .template-grid {min-width:560px;} }
</style>
