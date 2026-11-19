<template>
  <div class="monthly-trend">
    <div class="trend-legend">
      <span v-for="(item, index) in series" :key="item.key">
        <i :style="{background: colors[index]}" />{{ item.label }}
      </span>
    </div>
    <div v-if="rows.length" class="trend-scroll">
      <svg :viewBox="`0 0 ${viewWidth} 245`" role="img" :aria-label="series.map(item => item.label).join('、')">
        <g v-for="tick in ticks" :key="tick.value">
          <line :x1="left" :x2="viewWidth - 22" :y1="tick.y" :y2="tick.y" class="grid-line" />
          <text :x="left - 9" :y="tick.y + 4" text-anchor="end">{{ formatAxis(tick.value) }}</text>
        </g>
        <template v-for="(item, index) in series" :key="item.key">
          <polyline :points="rows.map((row, i) => `${x(i)},${y(row[item.key])}`).join(' ')"
            :stroke="colors[index]" fill="none" stroke-width="2" stroke-linejoin="round" />
        </template>
        <g v-for="(row, index) in rows" :key="row.month">
          <circle v-for="(item, seriesIndex) in series" :key="item.key" :cx="x(index)" :cy="y(row[item.key])"
            :r="4 - seriesIndex" :fill="colors[seriesIndex]" />
          <text v-if="showLabel(index)" :x="x(index)" y="226" text-anchor="middle">{{ row.month }}</text>
          <rect :x="x(index) - hitWidth / 2" y="15" :width="hitWidth" height="191" class="hit-area">
            <title>{{ row.month }} · {{ series.map(item => item.label + ' ' + formatValue(row[item.key])).join(' · ') }}</title>
          </rect>
        </g>
      </svg>
    </div>
    <el-empty v-else description="暂无月度数据" :image-size="70" />
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  rows: { type: Array, required: true },
  series: { type: Array, required: true },
  formatAxis: { type: Function, default: value => value.toLocaleString('zh-CN') },
  formatValue: { type: Function, default: value => value.toLocaleString('zh-CN') },
})
const colors = ['#2874d0', '#24a287']
const left = 102
const viewWidth = computed(() => Math.max(720, props.rows.length * 54 + left + 22))
const hitWidth = computed(() => Math.min(44, (viewWidth.value - left - 22) / Math.max(1, props.rows.length)))
const maximum = computed(() => {
  const largest = props.rows.reduce((max, row) => props.series.reduce((value, item) => Math.max(value, row[item.key]), max), 4)
  const magnitude = 10 ** Math.floor(Math.log10(largest / 4))
  return Math.ceil(largest / 4 / magnitude) * magnitude * 4
})
const x = index => left + (viewWidth.value - left - 22) * (index + 0.5) / props.rows.length
const y = value => 205 - value / maximum.value * 184
const ticks = computed(() => Array.from({length:5}, (_, index) => {
  const value = maximum.value * index / 4
  return { value, y: y(value) }
}))
const showLabel = index => index % Math.max(1, Math.ceil(props.rows.length / 12)) === 0
</script>

<style scoped>
.trend-legend { display:flex; gap:18px; flex-wrap:wrap; margin-bottom:10px; font-size:12px; color:var(--c-muted); }
.trend-legend span { display:flex; align-items:center; gap:6px; }
.trend-legend i { width:13px; height:3px; border-radius:3px; }
.trend-scroll { overflow-x:auto; }
.trend-scroll svg { display:block; width:100%; min-width:680px; }
.trend-scroll text { fill:var(--c-muted); font-size:11px; }
.grid-line { stroke:var(--c-line); }
.hit-area { fill:transparent; }
.hit-area:hover { fill:var(--el-color-primary-light-9); fill-opacity:.45; }
</style>
