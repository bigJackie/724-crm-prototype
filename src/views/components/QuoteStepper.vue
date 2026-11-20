<template>
  <output v-if="readonly" class="step-value" :aria-label="label">{{ value ?? '—' }}</output>
  <div v-else class="quote-stepper" role="group" :aria-label="label">
    <div class="step-group">
      <el-button size="small" :disabled="!canAdjust(-decreaseBy)" :aria-label="`${label}减少 ${decreaseBy}${unit}`" @click="emit('step',-decreaseBy)">−{{ decreaseBy }}</el-button>
      <output class="step-value" :aria-label="label">{{ value ?? '—' }}</output>
      <el-button size="small" :disabled="!canAdjust(increaseBy)" :aria-label="`${label}增加 ${increaseBy}${unit}`" @click="emit('step',increaseBy)">+{{ increaseBy }}</el-button>
    </div>
  </div>
</template>

<script setup>
defineProps({
  value:Number, label:String, unit:String, readonly:Boolean, canAdjust:Function,
  decreaseBy:{type:Number,default:1}, increaseBy:{type:Number,default:1},
})
const emit=defineEmits(['step'])
</script>

<style scoped>
.quote-stepper { display:grid; gap:5px; justify-items:start; }
.step-group {
  display:inline-flex;
  max-width:100%;
  align-items:stretch;
  border:1px solid var(--el-border-color);
  border-radius:7px;
  background:var(--el-fill-color-blank);
}
.step-value {
  display:inline-grid;
  place-items:center;
  min-width:30px;
  min-height:24px;
  padding:0 4px;
  font-weight:600;
  font-variant-numeric:tabular-nums;
  overflow-wrap:anywhere;
}
.step-group .el-button {
  flex:none;
  min-width:28px;
  margin:0;
  padding:0 4px;
  border:0;
  border-radius:6px;
  background:transparent;
}
.step-group .el-button:not(.is-disabled):hover { background:var(--el-color-primary-light-9); }
.step-group .step-value { border-inline:1px solid var(--el-border-color); }
</style>
