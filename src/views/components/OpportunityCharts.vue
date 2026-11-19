<template>
 <el-empty v-if="!rows.some(row=>row.count>0)" :description="emptyText" :image-size="70"/>
 <div v-else class="dimension-charts">
  <section class="chart-panel"><h3>{{ countTitle }}</h3><div class="chart-scroll"><button v-for="row in rows" :key="row.value" class="chart-row" :disabled="row.value==='-'" @click="$emit('select',row)"><span class="chart-label" :title="row.label">{{ row.label }}</span><span class="bar-track"><span class="bar-fill count" :style="{width:width(row.count,countMax)}"/></span><b>{{ row.count }}</b></button></div></section>
  <section class="chart-panel"><div class="chart-heading"><h3>金额（万元）</h3><div class="legend"><span><i class="forecast"/>{{ firstAmountLabel }}</span><span v-if="secondAmountLabel"><i class="signed"/>{{ secondAmountLabel }}</span></div></div><div class="chart-scroll"><button v-for="row in rows" :key="row.value" class="chart-row" :disabled="row.value==='-'" @click="$emit('select',row)"><span class="chart-label" :title="row.label">{{ row.label }}</span><span class="amount-pair"><span class="amount-line" :title="firstAmountLabel+'：'+moneyPair(row.expectedAmount).yuan"><span class="bar-track"><span class="bar-fill forecast" :style="{width:width(row.expectedAmount,amountMax)}"/></span><span class="amount-value">{{ moneyPair(row.expectedAmount).wan }}</span></span><span v-if="secondAmountLabel" class="amount-line" :title="secondAmountLabel+'：'+moneyPair(row.actualAmount).yuan"><span class="bar-track"><span class="bar-fill signed" :style="{width:width(row.actualAmount,amountMax)}"/></span><span class="amount-value">{{ moneyPair(row.actualAmount).wan }}</span></span></span></button></div></section>
 </div>
</template>
<script setup>
import {computed} from 'vue'
import {moneyPair} from '@/lib/opportunity/pipeline'
const props=defineProps({
  rows:{type:Array,default:()=>[]},
  emptyText:{type:String,default:'暂无符合条件的商机'},
  countTitle:{type:String,default:'正式商机数'},
  firstAmountLabel:{type:String,default:'未签预计'},
  secondAmountLabel:{type:String,default:'实际签约'},
})
defineEmits(['select'])
const countMax=computed(()=>Math.max(1,...props.rows.map(row=>Number(row.count)||0))),amountMax=computed(()=>Math.max(1,...props.rows.flatMap(row=>[Number(row.expectedAmount)||0,Number(row.actualAmount)||0])))
const width=(value,max)=>(Number(value||0)/max*100)+'%'
</script>
<style scoped>
.dimension-charts{display:grid;grid-template-columns:minmax(0,0.85fr) minmax(0,1.15fr);gap:28px}.chart-panel{min-width:0}.chart-panel+ .chart-panel{border-left:1px solid var(--c-line);padding-left:28px}.chart-heading{display:flex;align-items:center;justify-content:space-between;gap:8px}.chart-panel h3{font-size:14px;font-weight:600;margin:0 0 16px}.legend{display:flex;gap:10px;font-size:11px;color:var(--c-muted);margin-bottom:16px}.legend span{display:flex;align-items:center;gap:5px;white-space:nowrap}.legend i{width:8px;height:8px;border-radius:2px;flex:none}.chart-scroll{max-height:410px;overflow:auto}.chart-row{display:flex;align-items:center;gap:12px;width:100%;min-height:66px;border:0;background:transparent;padding:10px 8px;cursor:pointer;color:var(--c-text);text-align:left;font:inherit;font-size:12px;border-radius:8px}.chart-row:not(:disabled):hover{background:var(--el-color-primary-light-9)}.chart-row:disabled{cursor:default}.chart-row:focus-visible{outline:2px solid var(--el-color-primary);outline-offset:-2px}.chart-label{width:135px;flex:none;line-height:1.5;overflow-wrap:anywhere}.chart-row b{min-width:22px;text-align:right;font-variant-numeric:tabular-nums}.bar-track{flex:1;display:flex;min-width:20px;background:var(--c-bg);height:11px;border-radius:6px;overflow:hidden}.bar-fill{display:block;height:100%;border-radius:6px}.count,.forecast{background:#4b91ed}.signed{background:#56af90}.amount-pair{display:flex;flex:1;min-width:0;flex-direction:column;gap:9px}.amount-line{display:flex;align-items:center;gap:10px}.amount-value{width:105px;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;flex:none}@media(max-width:1100px){.dimension-charts{grid-template-columns:1fr;gap:20px}.chart-panel+ .chart-panel{border-left:0;border-top:1px solid var(--c-line);padding-left:0;padding-top:20px}}@media(max-width:650px){.chart-label{width:96px}.chart-row{gap:8px}.amount-value{width:88px;font-size:11px}.chart-heading{flex-wrap:wrap}}
</style>
