<template>
  <el-tag size="small" :type="meta.type" :class="{ 'tag--solid': meta.solid }">{{ label || '—' }}</el-tag>
</template>

<script setup>
/* 报价单状态标签 —— 列表页和商机详情都要显示状态，映射与配色只在这里做一份。
 *
 * 中文名不由本组件决定：调用方从 quoteEnums().statuses 反查后传进来（见 @/quote 的 enumLabel），
 * 这样字典改一次，两处一起变；组件只负责「值和颜色怎么对应」。
 */
import { computed } from 'vue'
import { quoteStatusTag } from '@/quote-display'

const props = defineProps({
  status: { type: String, default: '' },
  label: { type: String, default: '' },
})

const meta = computed(() => quoteStatusTag(props.status))
</script>

<style scoped>
/* 已签约：实心绿，与「已接受」的浅绿区分开。
   必须带 .el-tag 提高权重并 !important —— theme.css 里 .el-tag.el-tag--success 会把
   Element Plus 的 dark 变体底色覆盖掉，只写 class 的话两种绿会长得一模一样。 */
.el-tag.tag--solid {
  background: var(--c-success) !important;
  color: var(--c-card) !important;
}
</style>
