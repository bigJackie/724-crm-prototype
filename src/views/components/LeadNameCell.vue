<!-- 客户名称单元格
 *
 * 背景：登记时允许不填「客户/公司名称」（现场常有只知道联系人、公司名回头再问的场景），
 * 所以列表里这一列可能为空。空值直接留白会让整行看起来像「数据丢了」，
 * 只剩线索编号可认；因此：
 *   名称有值 → 原样显示，不挂 title（有值就够认了，多余的 title 只会在 hover 时挡住内容）
 *   名称为空 → 显示「-」，并把「联系人 · 电话」挂到 title 上，鼠标悬停仍能认出是哪一条
 *   名称与联系人都没有 → 只显示「-」，不加 title（避免弹出空的 tooltip）
 *
 * 三张列表（线索池 / 分配台 / 我的线索）共用这一处，口径只维护一次。
 -->
<template>
  <span :title="titleAttr">{{ display }}</span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  row: { type: Object, default: () => ({}) },
})

/** 空值占位：与「—」区分开，这里表达的是「字段确实没填」而不是「不适用」 */
const EMPTY = '-'

const pick = (v) => String(v == null ? '' : v).trim()

const name = computed(() => pick(props.row && props.row.customerName))

/** 兜底识别信息：联系人或电话，有一项就够，都没有则为空串 */
const contactTip = computed(() => {
  const r = props.row || {}
  return [r.contactName, r.contactMobile].map(pick).filter(Boolean).join(' · ')
})

const display = computed(() => name.value || EMPTY)
const titleAttr = computed(() => (name.value ? undefined : contactTip.value || undefined))
</script>
