<template>
  <div class="policy-page">
    <el-alert v-if="!canConfig" type="info" :closable="false" show-icon class="mb12" title="当前角色只读：请联系销售负责人或系统管理员维护报价策略。" />
    <div class="policy-grid">
      <el-card shadow="never">
        <template #header><div class="section-head"><b>默认折扣系数</b><span class="muted">只影响新建明细行</span></div></template>
        <div class="field"><label>默认系数（%）</label><div class="input-row"><el-input-number v-model="defaultCoef" :min="10" :max="200" :step="5" :controls="false" :disabled="!canConfig" /><el-button type="primary" :disabled="!canConfig" @click="save">保存</el-button></div><div class="tip">高于 100% 表示上浮；低于 100% 的明细需要填写议价理由；低于 50% 的报价不能直接发出，需走特批。</div></div>
      </el-card>
      <el-card shadow="never">
        <template #header><div class="section-head"><b>对外上浮档</b><span class="muted">快捷按钮会出现在报价明细上</span></div></template>
        <div class="tiers"><el-tag v-for="(tier,index) in tiers" :key="tier" effect="plain" type="primary">+{{ tier - 100 }}% <el-button link type="danger" :disabled="!canConfig" :aria-label="`删除上浮档 ${tier}`" @click="removeTier(index)">×</el-button></el-tag></div>
        <div class="input-row add-tier"><el-input-number v-model="newTier" :min="1" :max="100" :controls="false" :disabled="!canConfig" placeholder="上浮幅度，如 10" /><span class="muted">%</span><el-button type="primary" :disabled="!canConfig" @click="addTier">添加上浮档</el-button></div>
      </el-card>
    </div>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import Mock from '@/mock'
import { canCap } from '@/permissions'
const canConfig = canCap((Mock.crmMe().data || {}).role, 'quote.config')
const defaultCoef = ref(100)
const tiers = ref([110,115,120])
const newTier = ref(null)
function load() {
  const r = Mock.quoteEnums()
  if (r.code !== 200) return ElMessage.error(r.msg)
  defaultCoef.value = Number(r.data?.policy?.default_coef || 100)
  tiers.value = (r.data?.policy?.markup_tiers || []).slice()
}
async function removeTier(index) {
  const coefficient = tiers.value[index]
  try {
    await ElMessageBox.confirm('确认删除此上浮档？删除后立即保存并影响新报价的快捷选项。', '删除上浮档', { type: 'warning', confirmButtonText: '确认删除', confirmButtonClass: 'el-button--danger', cancelButtonText: '取消' })
    const r = Mock.deleteQuoteMarkupTier({ coefficient })
    if (r.code !== 200) return ElMessage.error(r.msg)
    tiers.value = r.data.markup_tiers
    ElMessage.success(r.msg)
  } catch {}
}
function addTier() {
  const value = 100 + Number(newTier.value || 0)
  if (value <= 100 || value > 200) return ElMessage.error('上浮幅度须在 1%–100% 之间')
  if (tiers.value.includes(value)) return ElMessage.warning(`+${value - 100}% 已存在`)
  const r = Mock.addQuoteMarkupTier({ coefficient:value })
  if (r.code !== 200) return ElMessage.error(r.msg)
  tiers.value = r.data.markup_tiers
  newTier.value = null
  ElMessage.success(r.msg)
}
function save() {
  const r = Mock.saveQuotePolicy({ defaultCoef: Number(defaultCoef.value) })
  if (r.code !== 200) return ElMessage.error(r.msg)
  ElMessage.success(r.msg)
  load()
}
onMounted(load)
</script>

<style scoped>
.policy-page { display: flex; flex-direction: column; gap: 12px; }
.page-head { padding: 4px 0 8px; }
.page-head h2 { margin: 0; color: var(--c-ink); font-size: 24px; font-weight: 650; }
.page-head p { margin: 7px 0 0; color: var(--c-muted); font-size: 14px; }
.policy-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
.section-head { display: flex; justify-content: space-between; gap: 12px; align-items: center; }
.field label { display: block; margin-bottom: 10px; color: var(--c-ink-2); font-size: 13px; }
.input-row { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.input-row :deep(.el-input-number) { width: 130px; }
.tip { margin-top: 12px; color: var(--c-muted); font-size: 12px; line-height: 1.7; }
.tiers { display: flex; flex-wrap: wrap; gap: 8px; min-height: 34px; }
.add-tier { margin-top: 10px; }
.mb12 { margin-bottom: 12px; }
@media (max-width: 760px) { .policy-grid { grid-template-columns: 1fr; } }
</style>
