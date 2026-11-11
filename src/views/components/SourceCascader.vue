<!-- 来源渠道：一级 → 二级 → 关联活动 三级级联
 *
 * 为什么是一棵树而不是三个并排下拉：
 *   二级来源必须挂在某个一级下面（字典里就有 parent 字段），活动又挂在某个二级下面。
 *   三个独立下拉在界面上是「三选三」，用户能选出「线上流量 + 搜索引擎」这种
 *   字典里根本不存在的组合；级联把父子关系直接做进交互，选完一级二级才有意义。
 *
 * 允许停在任意一级（checkStrictly）：
 *   文档 5.1 只要求「来源渠道」必填，精确到二级是建议不是硬要求，强制选到底会挡住
 *   只记得「是展会来的」的登记场景。活动是可选的第 3 级。
 *
 * 值为字符串数组：[一级, 二级, "ACT:活动ID"]，活动项加前缀避免和字典码撞车。
 -->
<template>
  <div class="src-cascader">
    <el-cascader
      :model-value="modelValue"
      :options="options"
      :props="cascaderProps"
      :placeholder="placeholder || '请选择来源渠道'"
      clearable
      filterable
      style="width: 100%"
      @update:model-value="onChange"
    />
    <div v-if="tip" class="src-cascader__tip">{{ tip }}</div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: Array, default: () => [] },
  l1: { type: Array, default: () => [] },
  l2: { type: Array, default: () => [] },
  activities: { type: Array, default: () => [] },
  placeholder: { type: String, default: '' },
})
const emit = defineEmits(['update:modelValue', 'change'])

const ACT = 'ACT:'

/* 活动只挂到自己的二级来源下；没有活动的二级来源就不展开第三级，
   否则会出现「点开一个空文件夹」的体验 */
const options = computed(() =>
  (props.l1 || []).map((a) => ({
    value: a.value,
    label: a.label,
    children: (props.l2 || [])
      .filter((b) => b.parent === a.value)
      .map((b) => {
        const acts = (props.activities || []).filter((x) => !x.deleted && x.source_l2 === b.value)
        const node = { value: b.value, label: b.label }
        if (acts.length) {
          node.children = acts.map((x) => ({ value: ACT + x.activity_id, label: x.activity_name }))
        }
        return node
      }),
  }))
)

/* checkStrictly 只是「允许选非叶子」，真正让它可点还得 checkOnClickNode：
   默认点击父节点只展开不选中，用户会觉得「点了没反应」。 */
const cascaderProps = { expandTrigger: 'hover', checkStrictly: true, checkOnClickNode: true }

/** 已选完整路径的说明文字：让「我到底选了哪一层」可见，而不是只看最后一级 */
const tip = computed(() => {
  const v = props.modelValue || []
  if (!v.length) return ''
  const l1 = (props.l1 || []).find((x) => x.value === v[0])
  const l2 = (props.l2 || []).find((x) => x.value === v[1])
  const actVal = v[2]
  const act = actVal ? (props.activities || []).find((x) => ACT + x.activity_id === actVal) : null
  if (!l1) return ''
  const parts = [l1.label]
  if (l2) parts.push(l2.label)
  if (act) parts.push(act.activity_name)
  const depth = parts.length === 1 ? '仅选到一级，建议补到二级来源' : '已定位到' + (parts.length === 2 ? '二级来源' : '具体活动')
  return parts.join(' / ') + ' · ' + depth
})

function onChange(val) {
  const arr = Array.isArray(val) ? val.slice() : []
  /* 只保留到二级，活动单独带出去：存储层是三个字段，不是数组 */
  const cut = arr.findIndex((x) => String(x).indexOf(ACT) === 0)
  const clean = cut >= 0 ? arr.slice(0, cut) : arr
  const actVal = cut >= 0 ? String(arr[cut]).slice(ACT.length) : ''
  const next = clean.concat(actVal ? [ACT + actVal] : [])
  emit('update:modelValue', next)
  emit('change', {
    source_l1: next[0] || '',
    source_l2: next[1] && String(next[1]).indexOf(ACT) !== 0 ? next[1] : '',
    activity_id: actVal ? Number(actVal) : null,
  })
}
</script>

<style scoped>
.src-cascader__tip {
  margin-top: 4px;
  font-size: 12px;
  line-height: 16px;
  color: #909399;
}
</style>
