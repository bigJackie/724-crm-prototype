<template><div class="money-input"><el-segmented v-model="unit" :options="['元','万元']" aria-label="金额单位"/><el-input-number v-model="input" :controls="false" :min="0" :precision="unit==='元'?2:6" :disabled="disabled" aria-label="金额"/></div></template>
<script setup>
import {computed,ref} from 'vue'
const props=defineProps({modelValue:[Number,String],disabled:Boolean}),emit=defineEmits(['update:modelValue']),unit=ref('元')
const input=computed({get:()=>props.modelValue==null||props.modelValue===''?null:Number(props.modelValue)/(unit.value==='万元'?10000:1),set:value=>emit('update:modelValue',value==null?null:Math.round(Number(value)*(unit.value==='万元'?10000:1)*100)/100)})
</script>
<style scoped>.money-input{display:flex;align-items:center;gap:8px;width:100%}.money-input .el-input-number{flex:1;min-width:0}.money-input :deep(.el-segmented){flex:none;height:32px;--el-segmented-item-selected-bg-color:var(--el-color-primary-light-9);--el-segmented-item-selected-color:var(--el-color-primary)}</style>
