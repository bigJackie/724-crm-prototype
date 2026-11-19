<template><span class="op-money"><b>{{ value.yuan }}</b><small v-if="value.wan">{{ value.wan }}</small></span></template>
<script setup>import {computed} from 'vue';import {moneyPair} from '@/lib/opportunity/pipeline';const props=defineProps({amount:[Number,String]});const value=computed(()=>moneyPair(props.amount))</script>
<style scoped>.op-money{display:inline-flex;flex-direction:column;gap:3px;font-variant-numeric:tabular-nums;max-width:100%;overflow-wrap:anywhere}.op-money b{font-weight:600}.op-money small{color:var(--c-muted);font-size:11px}</style>
