<template>
  <el-card shadow="never">
    <el-result icon="info" :title="title" :sub-title="subTitle">
      <template #extra>
        <el-button type="primary" plain @click="back">返回</el-button>
      </template>
    </el-result>
  </el-card>
</template>

<script setup>
/* 占位页 —— 菜单/tab 里有、但本轮没排期的功能落到这里。
 * 明确写出「为什么没做」，而不是留白让人猜。
 */
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { MODULE_MAP } from '@/menu'

const props = defineProps({
  moduleKey: { type: String, default: '' },
  tab: { type: String, default: '' },
})

const router = useRouter()

const title = computed(() => {
  const m = MODULE_MAP[props.moduleKey]
  const t = m && m.tabs.find((x) => x.key === props.tab)
  return t ? `${t.label}（${t.phase || 'P2'}）` : '该功能尚未实现'
})

const subTitle = computed(() => '页面正在加载，或该功能尚未开放。')

function back() {
  const m = MODULE_MAP[props.moduleKey]
  const first = m && (m.tabs.find((x) => x.phase !== 'P2') || m.tabs[0])
  router.push({ path: `/${props.moduleKey}`, query: first ? { tab: first.key } : {} })
}
</script>

<style scoped>
.ml12 {
  margin-left: 12px;
}
</style>
