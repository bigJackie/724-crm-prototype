<template>
  <el-tag size="small" :type="meta.type" :class="['quote-status', 'quote-status--'+status]">{{ label || '—' }}</el-tag>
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
.quote-status.el-tag{border:1px solid transparent!important;border-radius:999px!important;font-weight:600;padding:0 10px;height:24px;letter-spacing:.02em}
.quote-status :deep(.el-tag__content){display:inline-flex;align-items:center;gap:6px}
.quote-status :deep(.el-tag__content)::before{content:'';width:5px;height:5px;border-radius:50%;background:currentColor;opacity:.8}
.quote-status--DRAFT{background:#eef2f6!important;color:#637287!important;border-color:#e0e6ee!important}
.quote-status--ISSUED{background:#eaf2ff!important;color:#2467c5!important;border-color:#cfe0fa!important}
.quote-status--ACCEPTED{background:#e3f6f2!important;color:#087f73!important;border-color:#bee8df!important}
.quote-status--CONTRACTED{background:#20844c!important;color:#fff!important;border-color:#20844c!important}
.quote-status--REJECTED{background:#fff0f1!important;color:#c33b51!important;border-color:#f2ced4!important}
.quote-status--EXPIRED{background:#fff5df!important;color:#a86d0b!important;border-color:#ecd5a8!important}
.quote-status--VOID{background:#f1f1f3!important;color:#85858f!important;border:1px dashed #c6c6ce!important}
</style>
