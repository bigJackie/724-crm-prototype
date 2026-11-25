<template>
  <section v-if="margin" class="quote-margin">
    <div class="margin-metrics">
      <div><span>未税成本</span><b>{{ money(margin.totalCostFen) }}</b></div>
      <div><span>毛利额</span><b>{{ money(margin.grossProfitFen) }}</b></div>
      <div><span>整单毛利率</span><b :class="{loss:margin.grossMargin<0}">{{ margin.grossMargin == null ? '—' : percent.format(margin.grossMargin) }}</b></div>
    </div>
    <div v-if="margin.costOverflow" class="margin-warning">总成本超出可计算范围，请核对单位成本和数量</div>
    <div v-if="margin.missingLines.length" class="margin-warning">第 {{ margin.missingLines.join('、') }} 行缺少单位成本</div>
    <el-table v-if="details && margin.items.length" :data="margin.items" highlight-current-row row-key="lineNo" size="small" max-height="280" class="mt12">
      <el-table-column prop="lineNo" label="行" width="50"/>
      <el-table-column prop="repairCode" label="报价代码" min-width="145"/>
      <el-table-column prop="quantity" label="数量" width="70"/>
      <el-table-column label="未税收入" min-width="110"><template #default="{row}">{{ money(row.amountExclTaxFen) }}</template></el-table-column>
      <el-table-column label="税额" min-width="95"><template #default="{row}">{{ money(taxByLine.get(row.lineNo)) }}</template></el-table-column>
      <el-table-column label="单位成本" min-width="110"><template #default="{row}">{{ money(row.unitCostFen) }}</template></el-table-column>
      <el-table-column label="行成本" min-width="110"><template #default="{row}">{{ money(row.totalCostFen) }}</template></el-table-column>
    </el-table>
  </section>
</template>

<script setup>
import { computed } from 'vue'
import { fenToYuanText } from '@/quote-display'
const props = defineProps({ margin: Object, details: Boolean, quoteLines: { type: Array, default: () => [] } })
const taxByLine = computed(() => new Map(props.quoteLines.map((line,index) => [line.lineNo || index + 1,line.taxFen])))
const percent = new Intl.NumberFormat('zh-CN', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 })
const money = value => value == null ? '—' : fenToYuanText(value)
</script>

<style scoped>
.quote-margin{margin-top:16px;padding-top:14px;border-top:1px solid var(--c-line)}
.margin-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.margin-metrics span{display:block;color:var(--c-muted);font-size:12px;margin-bottom:6px}
.margin-metrics b{font-size:20px;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.loss,.margin-warning{color:var(--el-color-danger)}
.margin-warning{margin-top:8px;font-size:12px}
</style>
