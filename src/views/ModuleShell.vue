<template>
  <div>
    <!-- 模块页头：标题 + 一句话说明 + 右侧操作位 -->
    <div v-if="!mod.ownHead" class="page-head">
      <div>
        <template v-if="quoteHeader"><h2 class="rate-title">{{ quoteHeader.title }}</h2><p class="rate-sub">{{ quoteHeader.description }}</p></template>
        <template v-else><div class="page-title">{{ mod.title }}</div><div class="page-sub">{{ mod.desc }}</div></template>
      </div>
      <div class="page-actions">
        <slot name="actions" />
      </div>
    </div>

    <!-- 只有一个 tab 的模块不显示标签栏（商机 / 活动），避免「一个按钮的工具栏」 -->
    <div :class="{ 'quote-toolbar': modKey === 'quoteConfig' }">
    <el-tabs v-if="tabs.length > 1" :model-value="activeTab" class="mod-tabs" :before-leave="beforeTabLeave">
      <el-tab-pane v-for="t in tabs" :key="t.key" :name="t.key" :data-guide="'tab-' + t.key">
        <template #label>
          <!-- 标签头上也打锚点：引导要指向「点这个页签」，而不是整个内容区 -->
          <span :data-guide="'tabbtn-' + t.key">{{ t.label }}</span>
        </template>
      </el-tab-pane>
    </el-tabs>
    <div v-if="modKey === 'quoteConfig'" id="quote-config-actions" class="quote-toolbar__actions" />
    </div>

    <!-- 不用 keep-alive：切换 tab 就重建组件，保证取到最新数据。
         原型的数据量下重建是毫秒级，而缓存旧列表会让「刚登记完切回池子看不到新记录」成为最常见的困惑。 -->
    <component :is="currentComp" :key="`${modKey}-${activeTab}`" :module-key="modKey" :tab="activeTab" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { MODULE_MAP } from '@/menu'
import { filterTabs } from '@/permissions'
import Mock from '@/mock'
import registry from '@/views/registry'
import Placeholder from '@/views/Placeholder.vue'

const props = defineProps({
  moduleKey: { type: String, required: true },
})

const route = useRoute()
const router = useRouter()

const modKey = props.moduleKey
/* 角色在页面挂载时取一次：切身份会统一跳回工作台，本组件随之重建 */
const role = ref((Mock.crmMe().data || {}).role)
const mod = computed(() => MODULE_MAP[modKey] || { title: '', desc: '', tabs: [] })
/* 页签也按角色裁剪：分配台不给销售，我的线索不给市场部。
   未配置的角色限制继承模块权限，所以大多数模块这里是原样返回。 */
const tabs = computed(() => filterTabs(modKey, mod.value.tabs || [], role.value))

/** 默认落在第一个「非 P2」的 tab —— 打开模块不应该先看到「本轮未实现」 */
function defaultTab() {
  const first = tabs.value.find((t) => t.phase !== 'P2')
  return (first || tabs.value[0] || {}).key || ''
}

const activeTab = ref('')
const quoteHeaders = {
  rate: { title: '配置中心 · 维保费率矩阵', description: '按型号维护费率' },
  repair: { title: '配置中心 · 维修报价代码', description: '维护代码、故障现象、维修时限与标准报价' },
  settings: { title: '配置中心 · 基础设置', description: '维护型号、维保矩阵结构与报价附页内容' },
  policy: { title: '配置中心 · 倍率与折扣策略', description: '设置新明细行默认系数，以及报价页的上浮快捷档' },
}
const quoteHeader = computed(() => modKey === 'quoteConfig' ? quoteHeaders[activeTab.value] : null)

function syncFromRoute() {
  const q = route.query.tab
  const valid = tabs.value.some((t) => t.key === q)
  activeTab.value = valid ? q : defaultTab()
}

/* 监听 fullPath 而不是 query.tab：从 /lead 切到 /assign 时两者都没 tab 参数，
   只监听 query.tab 的话新旧值都是 undefined，watch 不触发，activeTab 就停在上一个模块。 */
watch(() => route.fullPath, syncFromRoute, { immediate: true })

const currentTab = computed(() => tabs.value.find((t) => t.key === activeTab.value) || {})
const currentComp = computed(() => {
  if (currentTab.value.phase === 'P2') return Placeholder
  return registry[currentTab.value.view] || Placeholder
})

/** 切换 tab 写进 URL，刷新和分享都能停在同一个 tab */
async function beforeTabLeave(key) {
  // 等路由守卫确认后再换组件，避免先卸载费率页面而丢掉未保存修改。
  const failure = await router.replace({ path: route.path, query: { ...route.query, tab: key } })
  return !failure
}
</script>

<style scoped>
.quote-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; margin-bottom: 18px; }
.quote-toolbar .mod-tabs { flex: 0 1 auto; min-width: 0; }
.quote-toolbar .mod-tabs :deep(.el-tabs__header) { margin-bottom: 0; }
.quote-toolbar .mod-tabs :deep(.el-tabs__content) { display: none; }
.quote-toolbar__actions { margin-left: auto; display: flex; gap: 8px; align-items: center; }
.quote-toolbar__actions:empty { display: none; }

.rate-title { margin: 0; color: var(--c-ink); font-size: 24px; font-weight: 650; }
.rate-sub { margin: 7px 0 0; color: var(--c-muted); font-size: 14px; }
.mod-tabs :deep(.el-tabs__header) {
  margin-bottom: 18px;
}
.soon {
  margin-left: 5px;
  font-size: 10px;
  color: var(--c-muted-2);
  border: 1px solid var(--c-line);
  border-radius: 3px;
  padding: 0 3px;
  line-height: 13px;
  display: inline-block;
  transform: scale(0.92);
}
</style>
