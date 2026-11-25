<template>
  <div class="app">
    <!-- ============ 侧边栏 ============ -->
    <div v-if="navOpen" class="nav-mask" @click="navOpen = false" />
    <aside class="sidebar" :class="{ open: navOpen }">
      <div class="brand">
        <div class="brand-logo">CRM</div>
        <div class="brand-text">
          <div class="brand-title">724安芯 · CRM</div>
          <div class="brand-sub">线索与销售跟进平台</div>
        </div>
      </div>

      <nav class="nav">
        <!-- 工作台单独置顶、不归组：它是「我今天该干什么」，采购/市场/销售进来都先落这，
             归到任何一组都会显得是那一组的专属。 -->
        <div
          v-for="m in navPlain"
          :key="m.key"
          class="nav-item nav-item--plain"
          :class="{ active: activeModule === m.key }"
          :data-guide="'nav-' + m.key"
          @click="go(m.key)"
        >
          <el-icon class="ni-icon"><component :is="ICONS[m.icon]" /></el-icon>
          <span class="ni-label">{{ m.title }}</span>
        </div>

        <!-- 分组按「谁在用」切：市场线 / 销售线 / 分析 / 系统。
             原先线索、客户、分配、商机、市场活动全塞在「业务」一组，
             市场和销售的活混在一起，按部门找入口的人要逐行读。 -->
        <template v-for="g in navGroups" :key="g.key">
          <div class="nav-group">{{ g.label }}</div>
          <div
            v-for="m in g.items"
            :key="m.key"
            class="nav-item"
            :class="{ active: activeModule === m.key }"
            :data-guide="'nav-' + m.key"
            @click="go(m.key)"
          >
            <el-icon class="ni-icon"><component :is="ICONS[m.icon]" /></el-icon>
            <span class="ni-label">{{ m.title }}</span>
          </div>
        </template>
      </nav>

      <div class="sidebar-foot">
        <el-dropdown trigger="click" placement="top-start" @command="onRoleChange">
          <div class="user-chip" data-guide="sidebar-user">
            <div class="user-avatar">{{ (me.name || '?').slice(0, 1) }}</div>
            <div class="user-meta">
              <div class="user-name">{{ me.name || '—' }}</div>
              <div class="user-role">{{ me.dept || '—' }} · {{ roleLabel }}</div>
            </div>
            <span class="user-switch" title="切换身份（原型模拟）">⇄</span>
          </div>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item
                v-for="s in staff"
                :key="s.userId"
                :command="s.userId"
                :disabled="s.userId === me.userId"
              >
                <span class="dd-name">{{ s.name }}</span>
                <span class="dd-role">{{ s.dept }} · {{ Mock.roleName(s.role) }}</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </aside>

    <!-- ============ 主区 ============ -->
    <main class="main">
      <header class="topbar">
        <el-button class="nav-toggle" text :icon="Expand" @click="navOpen = !navOpen" />
        <div class="crumb">
          <b>{{ currentModuleTitle }}</b>
          <span v-if="currentTabLabel"> / {{ currentTabLabel }}</span>
        </div>
        <div class="topbar-right">
          <button class="sync-pill" :class="'sync-pill--' + syncStatus" :title="syncDescription" @click="openConflictDialog">
            <el-skeleton v-if="syncStatus === 'connecting'" animated class="sync-skeleton">
              <template #template><el-skeleton-item variant="text" /></template>
            </el-skeleton>
            <span v-else>{{ syncLabel }}</span>
          </button>
          <el-button text size="small" :icon="Document" title="查看本版本的变更说明" @click="changelogOpen = true">
            更新日志
          </el-button>
          <span class="scope-tag">{{ me.scopeText || '—' }}</span>
          <el-badge :value="unread" :hidden="!unread" :max="99" class="msg-badge" data-guide="topbar-bell">
            <el-button circle size="small" :icon="Bell" @click="openMsg" />
          </el-badge>
          <el-button text size="small" :icon="RefreshLeft" title="重置所有共享演示数据" @click="resetData">
            重置数据
          </el-button>
        </div>
      </header>

      <el-dialog append-to-body v-model="conflictDialogOpen" title="共享数据有冲突" width="480px">
        <p>其他人已修改同一类数据。本机改动仍保存在本地，系统已暂停自动覆盖。</p>
        <template #footer>
          <el-button @click="conflictDialogOpen = false">稍后处理</el-button>
          <el-button @click="resolveConflict('cloud')">载入云端版本</el-button>
          <el-button type="danger" @click="resolveConflict('local')">保留本地并覆盖云端</el-button>
        </template>
      </el-dialog>

      <div class="content">
        <!-- key 用 path + 身份版本号：
             1) path —— 切模块必须重建 ModuleShell。不加这行，vue-router 会复用同一个
                ModuleShell 实例，内部 activeTab 还停在旧模块的 tab 上，看起来「点了没反应」。
             2) roleEpoch —— 换身份时 URL 往往不变，组件照样被复用，页签与页面权限
                还留着旧角色的（引导自动切身份时最明显：身份变了页面没变）。
                拼上版本号，换人即重建。 -->
        <router-view :key="route.path + '-' + roleEpoch" />
      </div>
    </main>

    <GuideOverlay />

    <!-- 更新日志：顶栏入口打开，说明性内容不占菜单位 -->
    <ChangelogDialog v-model="changelogOpen" />

    <el-drawer v-model="msgVisible" title="消息中心" size="440px">
      <template #header>
        <div class="msg-head">
          <span>消息中心</span>
          <el-button v-if="unread" link type="primary" @click="doReadAll">全部已读</el-button>
        </div>
      </template>
      <el-empty v-if="!msgList.length" description="暂无消息" :image-size="70" />
      <div v-else class="msg-list">
        <div v-for="m in msgList" :key="m.msg_id" class="msg-item" :class="{ unread: !m.read }" @click="openMsgItem(m)">
          <div class="msg-item__top">
            <el-tag size="small" :type="toneTag(m.tone)" effect="plain">{{ m.typeLabel }}</el-tag>
            <span class="msg-item__time">{{ m.createTime.slice(5, 16) }}</span>
          </div>
          <div class="msg-item__title">{{ m.title }}</div>
          <div class="msg-item__content">{{ m.content }}</div>
        </div>
      </div>
    </el-drawer>
  </div>
</template>

<script setup>
/* 外壳：近黑侧边栏 + 毛玻璃顶栏 + 大留白内容区。
 *
 * 菜单只有一层 —— 6 个模块，模块内部的子功能由 ModuleShell 用 tab 承载。
 * 身份切换放侧栏底部（与参考原型一致），切换后模块页重建，数据按新角色重新裁剪。
 */
import { computed, onBeforeUnmount, onMounted, provide, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { watch } from 'vue'
import { RefreshLeft, HomeFilled, Document, Share, TrendCharts, DataLine, Flag, Setting, Bell, Expand, User, PriceTag } from '@element-plus/icons-vue'
import { MODULES } from '@/menu'
import { filterModules } from '@/permissions'
import Mock, { resetOnlineStore, resolveOnlineConflict } from '@/mock'
import GuideOverlay from '@/views/GuideOverlay.vue'
import ChangelogDialog from '@/views/components/ChangelogDialog.vue'
import { LATEST_ID } from '@/changelog.js'

const route = useRoute()
const router = useRouter()

/* 图标传组件引用，不用 <component :is="'Document'"> 的运行时名字解析 ——
 * 后者配合全局注册能用，但大小写与 tree-shaking 都容易踩坑，显式映射最稳。 */
const ICONS = { HomeFilled, Document, Share, TrendCharts, DataLine, Flag, Setting, User, PriceTag }

const staff = ref([])
const me = ref({})
const unread = ref(0)
const navOpen = ref(false)
const msgVisible = ref(false)
const msgList = ref([])
const changelogOpen = ref(false)
/* 「我看过哪一版日志」的本地标记。
 * 刻意不带 crm-mock: 前缀 —— 它不属于演示数据：
 * 「重置数据」把业务数据清回种子是可预期的，但顺手把「日志读过没」也清掉就说不通，
 * 用户会平白无故被同一个版本再弹一次。独立 key 也意味着 Mock.resetAll() 不会碰它。 */
const CHANGELOG_SEEN_KEY = 'crm-changelog-seen'
/* 身份版本号：Mock 层的当前身份不是响应式数据，换人不改 URL 时组件不会重建。
   把它拼进 router-view 的 key（见模板）并暴露给子组件当响应式依赖。 */
const roleEpoch = ref(0)
const approvalInboxEpoch = ref(0)
provide('approvalInboxEpoch',approvalInboxEpoch)
const conflictDialogOpen = ref(false)
const syncStatus = ref(typeof window !== 'undefined' ? (window.__crmSyncStatus || 'connecting') : 'connecting')
const syncLabel = computed(() => ({ connecting: '云端连接中', online: '已同步', saving: '正在同步', offline: '离线 · 本地可用', conflict: '同步冲突 · 点击处理', local: '本地模式' }[syncStatus.value] || '本地可用'))
const syncDescription = computed(() => syncStatus.value === 'offline'
  ? '网络恢复后会自动同步；当前页面继续使用本地数据。'
  : syncStatus.value === 'conflict' ? '本机和云端同时修改了同一类数据；自动同步已暂停，点击选择保留哪一份。'
    : syncStatus.value === 'local' ? '未配置在线存储，正在使用本地演示数据。' : '演示数据会在多个浏览器间共享。')

const toneTag = (t) => ({ danger: 'danger', warning: 'warning', primary: 'primary', success: 'success' }[t] || 'info')

function refreshUnread() {
  unread.value = Mock.unreadCount().data || 0
}

function openMsg() {
  msgVisible.value = true
  // 原型没有后台定时任务：用户打开消息中心时执行一次模拟发送，结果落入站内消息。
  const scan = Mock.scanAlerts()
  ElMessage.info(scan.msg || '已完成提醒扫描')
  const r = Mock.listMessages({ pageSize: 50 })
  msgList.value = r.rows || []
  refreshUnread()
}

function openMsgItem(m) {
  if (!m.read) {
    Mock.readMessage(m.msg_id)
    m.read = 1
    refreshUnread()
  }
  if (m.quoteRef) {
    msgVisible.value = false
    const quote = Mock.getQuote(m.quoteRef)
    return router.push(quote.code===200 ? {name:'quote-preview',params:{id:m.quoteRef},query:{section:'approval'}}
      : {path:'/workbench',query:{tab:'approvals',scope:'handled'}})
  }
  if (m.lead_id) {
    msgVisible.value = false
    router.push({ name: 'lead-detail', params: { id: m.lead_id } })
  }
}

function doReadAll() {
  Mock.readAllMessages()
  msgList.value.forEach((m) => { m.read = 1 })
  refreshUnread()
}

/* 菜单按角色裁剪：数据范围决定「看到哪些行」，菜单决定「有没有这个入口」。
   两者缺一个都会露馅 —— 只做数据范围，销售仍然能点进「系统配置」看一堆只读页。 */
const allowedModules = computed(() => filterModules(MODULES, me.value.role))
/* 分组顺序即侧栏顺序。'plain' 的模块（工作台）不渲染组标题，直接置顶。 */
const NAV_GROUPS = [
  { key: 'market', label: '市场' },
  { key: 'sales', label: '销售与商务' },
  { key: 'analysis', label: '分析' },
  { key: 'system', label: '系统' },
]
const navPlain = computed(() => allowedModules.value.filter((m) => m.group === 'plain'))
const navGroups = computed(() =>
  NAV_GROUPS.map((g) => ({ ...g, items: allowedModules.value.filter((m) => m.group === g.key) })).filter((g) => g.items.length)
)

/** 详情页也要高亮所属模块（tab 页传 meta.moduleKey，详情页用 meta.tab 的宿主模块） */
const activeModule = computed(() => (route.meta && route.meta.moduleKey) || route.name)

const currentModuleTitle = computed(() => {
  const m = MODULES.find((x) => x.key === activeModule.value)
  return m ? m.title : (route.meta && route.meta.title) || ''
})

const currentTabLabel = computed(() => {
  // 详情页（/lead/:id）不经过 tab，直接显示自己的标题，否则面包屑会写成「线索池」
  if (route.params && route.params.id) return (route.meta && route.meta.title) || ''
  const m = MODULES.find((x) => x.key === activeModule.value)
  if (!m) return ''
  const tabKey = route.query.tab || (m.tabs[0] && m.tabs[0].key)
  const t = m.tabs.find((x) => x.key === tabKey)
  return t ? t.label : ''
})

const roleLabel = computed(() => Mock.roleName(me.value.role))

function go(key) {
  navOpen.value = false
  const target = `/${key}`
  // 已经在模块根路径且没带 tab 参数时才忽略；带 tab 时点导航应回到该模块默认 tab
  if (route.path === target && !route.query.tab) return
  router.push({ path: target })
}

function syncMe() {
  const r = Mock.crmMe()
  me.value = (r && r.data) || {}
}

/**
 * 静默切换身份：只换人，不跳页面、不弹提示。
 *
 * 给「操作指引」用 —— 点开某个角色的引导时先把身份切到该角色，走完再切回来。
 * 与下面的 onRoleChange 是两条路：手动切换必须回工作台并提示（用户明确点了人），
 * 引导过程中跳转/弹提示会打断分步流程，所以拆成两个入口，别合并。
 */
function switchRoleSilent(userId) {
  const r = Mock.saveRole(userId, { persist: false })
  if (!r || r.code !== 200) return false
  syncMe()
  roleEpoch.value++
  return true
}
provide('switchRoleSilent', switchRoleSilent)
provide('roleEpoch', roleEpoch)

function onRoleChange(userId) {
  const r = Mock.saveRole(userId)
  if (r.code !== 200) return ElMessage.warning(r.msg)
  syncMe()
  roleEpoch.value++
  refreshUnread()
  ElMessage.success(`已切换为 ${me.value.name}（${roleLabel.value}）`)
  // 让当前模块页重建：同一个 URL 下组件不会重新 mounted，先跳一个空路径再回来
  const cur = route.fullPath
  // 面板是按角色决定的，换人之后当前页可能不再适合这个角色，统一回工作台
  if (cur !== '/workbench') router.replace('/workbench')
}

function resetData() {
  const shared = syncStatus.value !== 'local'
  const message = shared
    ? '这会把所有人共享的 CRM 演示数据恢复到初始种子，覆盖云端当前数据。确定继续？'
    : '这会清空本地演示改动并恢复到初始种子。确定继续？'
  ElMessageBox.confirm(message, '重置演示数据', { type: 'warning', confirmButtonText: '重置', cancelButtonText: '取消' })
    .then(async () => {
      Mock.resetAll()
      const synced = await resetOnlineStore()
      if (syncStatus.value === 'conflict') {
        conflictDialogOpen.value = true
        return
      }
      if (shared && !synced) ElMessage.warning('本机已恢复初始数据；云端同步将在网络恢复后重试。')
      location.reload()
    })
    .catch(() => {})
}

function openConflictDialog() {
  if (syncStatus.value === 'conflict') conflictDialogOpen.value = true
}

async function resolveConflict(strategy) {
  const warning = strategy === 'cloud'
    ? '将放弃本机尚未同步的改动，并载入云端版本。继续吗？'
    : '将用本机这类数据覆盖云端版本，其他人的相关改动可能被覆盖。继续吗？'
  try {
    await ElMessageBox.confirm(warning, '确认处理同步冲突', { type: 'warning', confirmButtonText: '继续', cancelButtonText: '取消' })
  } catch { return }
  const resolved = await resolveOnlineConflict(strategy)
  if (resolved) {
    conflictDialogOpen.value = false
    ElMessage.success(strategy === 'cloud' ? '已载入云端版本' : '已保留本地版本并同步到云端')
  } else ElMessage.error('处理失败，当前数据仍保留在本地；请检查网络后重试。')
}

/** 读「已看版本」。隐私模式 / 禁用存储时 getItem 会抛错 → 当作没看过，最多多弹一次 */
function readChangelogSeen() {
  try {
    return localStorage.getItem(CHANGELOG_SEEN_KEY) || ''
  } catch {
    return ''
  }
}

/** 写「已看版本」。写失败不影响使用：本次已经弹过，最坏是下次刷新再弹一次 */
function markChangelogSeen() {
  try {
    localStorage.setItem(CHANGELOG_SEEN_KEY, LATEST_ID)
  } catch {
    /* 忽略：无痕模式 / 配额满。此处不能抛，否则会打断 onMounted 里后面的初始化 */
  }
}

/**
 * 日志内容更新后，用户下一次打开系统自动弹一次。
 *
 * 顺序很重要：**先记账再展示**。如果等用户点「知道了」才写标记，
 * 用户关掉再刷新仍会命中「没看过」→ 反复弹。写在前面的代价只是：
 * 用户若在弹窗弹出前就关掉标签页，这版日志这次不会被看到——可接受。
 *
 * 手动入口（顶栏「更新日志」）不受此逻辑影响，点多少次都能开。
 */
function maybeOpenChangelog() {
  if (readChangelogSeen() === LATEST_ID) return
  markChangelogSeen()
  changelogOpen.value = true
}

onMounted(() => {
  /* 临时调试：?debug=1 时把视口与页面实际宽度写进标题 */
  staff.value = Mock.listStaff()
  syncMe()
  refreshUnread()
  maybeOpenChangelog()
  window.addEventListener('crm-remote-change', onRemoteChange)
  window.addEventListener('storage',onApprovalStorage)
  window.addEventListener('crm-sync-status', onSyncStatus)
})

function onApprovalStorage(event) {
  if (!event.newValue || !Mock.reloadApprovalInbox(event.key)) return
  approvalInboxEpoch.value++
  refreshUnread()
  if (msgVisible.value) msgList.value = Mock.listMessages({pageSize:50}).rows || []
}
onBeforeUnmount(()=>window.removeEventListener('storage',onApprovalStorage))
function onRemoteChange() {
  roleEpoch.value++
  staff.value = Mock.listStaff()
  syncMe()
  refreshUnread()
}
onBeforeUnmount(() => window.removeEventListener('crm-remote-change', onRemoteChange))
function onSyncStatus(event) { syncStatus.value = event.detail || 'offline' }
onBeforeUnmount(() => window.removeEventListener('crm-sync-status', onSyncStatus))

// 切页面时刷新未读数：动作产生的新消息能立刻反映到铃铛上
watch(() => route.fullPath, refreshUnread)
</script>

<style scoped>
.app {
  display: flex;
  height: 100vh;
  overflow: hidden;
}

/* ---------------- 侧边栏 ---------------- */
.sidebar {
  width: 236px;
  flex: 0 0 236px;
  display: flex;
  flex-direction: column;
  background: var(--c-nav-bg);
  color: #fff;
  position: relative;
}
.sidebar::after {
  content: '';
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 1px;
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.1), rgba(255, 255, 255, 0.02));
}

.brand {
  display: flex;
  gap: 11px;
  align-items: center;
  padding: 22px 20px 20px;
}
.brand-logo {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  border-radius: 10px;
  background: linear-gradient(160deg, #0a84ff, #0066cc 55%, #004a99);
  display: grid;
  place-items: center;
  font-weight: 600;
  font-size: 11px;
  color: #fff;
  letter-spacing: -0.02em;
  box-shadow: 0 2px 10px rgba(10, 132, 255, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.28);
}
.brand-title {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  color: #f5f5f7;
  white-space: nowrap;
}
.brand-sub {
  font-size: 10.5px;
  color: var(--c-nav-dim);
  margin-top: 2px;
  white-space: nowrap;
}

.nav {
  flex: 1;
  overflow-y: auto;
  padding: 2px 12px 12px;
}
.nav::-webkit-scrollbar {
  width: 0;
}
.nav-group {
  font-size: 10.5px;
  letter-spacing: 0.06em;
  color: var(--c-nav-dim);
  padding: 18px 10px 7px;
  font-weight: 500;
}
/* 置顶项（工作台）：没有组标题垫在头上，单独给一点上边距，
   否则会贴着品牌区，看起来像被切掉了一块 */
.nav-item--plain {
  margin-top: 6px;
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 11px;
  border-radius: 10px;
  color: var(--c-nav-text);
  font-size: 13px;
  cursor: pointer;
  user-select: none;
  transition: background 0.22s var(--c-ease), color 0.22s var(--c-ease);
  position: relative;
  margin-bottom: 2px;
}
.ni-icon {
  width: 18px;
  font-size: 14px;
  opacity: 0.75;
  flex: 0 0 18px;
  transition: 0.22s var(--c-ease);
}
.ni-label {
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.nav-item:hover {
  background: rgba(255, 255, 255, 0.07);
  color: var(--c-nav-text-hi);
}
.nav-item:hover .ni-icon {
  opacity: 1;
}
.nav-item.active {
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  font-weight: 500;
}
.nav-item.active .ni-icon {
  opacity: 1;
  color: #4da3ff;
}
.nav-item.active::before {
  content: '';
  position: absolute;
  left: -12px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 16px;
  border-radius: 0 3px 3px 0;
  background: #0a84ff;
}

.sidebar-foot {
  padding: 12px;
  border-top: 1px solid rgba(255, 255, 255, 0.07);
}
.user-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.06);
  transition: background 0.22s var(--c-ease);
  cursor: pointer;
}
.user-chip:hover {
  background: rgba(255, 255, 255, 0.1);
}
.user-avatar {
  width: 30px;
  height: 30px;
  flex: 0 0 30px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12.5px;
  font-weight: 600;
  color: #fff;
  background: linear-gradient(160deg, #0a84ff, #0066cc);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.25);
}
.user-meta {
  flex: 1;
  min-width: 0;
}
.user-name {
  font-size: 12.5px;
  font-weight: 500;
  color: #f5f5f7;
  letter-spacing: -0.01em;
}
.user-role {
  font-size: 10.5px;
  color: var(--c-nav-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.user-switch {
  background: rgba(255, 255, 255, 0.12);
  color: #d2d2d7;
  width: 24px;
  height: 24px;
  border-radius: var(--c-pill);
  display: grid;
  place-items: center;
  font-size: 12px;
  flex: 0 0 24px;
}
.dd-name {
  font-weight: 500;
  margin-right: 8px;
}
.dd-role {
  color: var(--c-muted-2);
  font-size: 11.5px;
}

/* ---------------- 移动端：侧栏改为抽屉 ---------------- */
.nav-toggle {
  display: none;
  margin-right: 6px;
}
.nav-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.34);
  z-index: 1200;
}

/* ---------------- 消息中心 ---------------- */
.msg-badge :deep(.el-badge__content) {
  border: 2px solid #fff;
}
.msg-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 16px;
  font-weight: 600;
}
.msg-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.msg-item {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--c-fill);
  cursor: pointer;
  transition: background 0.2s var(--c-ease);
}
.msg-item:hover {
  background: var(--c-fill-2);
}
.msg-item.unread {
  border-left: 3px solid var(--c-primary);
}
.msg-item__top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.msg-item__time {
  font-size: 11.5px;
  color: var(--c-muted-2);
}
.msg-item__title {
  font-size: 13.5px;
  color: var(--c-ink);
  font-weight: 500;
}
.msg-item__content {
  font-size: 12px;
  color: var(--c-muted);
  margin-top: 3px;
  line-height: 1.6;
}

/* ---------------- 主区 ---------------- */
.main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
}

.topbar {
  height: 52px;
  flex: 0 0 52px;
  background: rgba(255, 255, 255, 0.72);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  backdrop-filter: saturate(180%) blur(20px);
  border-bottom: 1px solid var(--c-line);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 22px;
  gap: 14px;
  position: relative;
  z-index: 20;
}
.crumb {
  font-size: 12.5px;
  color: var(--c-muted-2);
  letter-spacing: -0.005em;
}
.crumb b {
  color: var(--c-ink);
  font-weight: 500;
}
.topbar-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

.sync-pill {
  min-width: 76px;
  color: var(--c-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  border: 0;
  background: transparent;
  padding: 0;
  cursor: pointer;
}
.sync-pill--online { color: var(--el-color-success); }
.sync-pill--offline { color: var(--el-color-warning); }
.sync-pill--conflict { color: var(--el-color-danger); font-weight: 600; }
.sync-pill--saving, .sync-pill--connecting { color: var(--el-color-primary); }
.sync-skeleton { width: 68px; }
.scope-tag {
  font-size: 11.5px;
  color: var(--c-muted);
  background: rgba(0, 0, 0, 0.045);
  border-radius: var(--c-pill);
  padding: 4px 11px;
}

.content {
  flex: 1;
  /* min-width:0 + overflow-x:hidden：宽表（列宽总和 > 视口）会把 flex item 撑宽，
     不加这两条手机上整页会横向滚动，筛选控件和按钮被推出屏幕。 */
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  padding: 28px 32px;
}

/* ---------------- 响应式：手机端（需求 5.11） ---------------- */
/* 断点取自实际内容宽度：1100 以下内容留白收一档，900 以下侧栏必须收起，
   640 以下表格与表单改为竖排 —— 再窄横屏就会横向滚动，销售外出用不了。 */
@media (max-width: 1100px) {
  .content {
    padding: 22px 18px;
  }
}

@media (max-width: 900px) {
  .sidebar {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    z-index: 1300;
    width: 250px;
    flex: 0 0 250px;
    transform: translateX(-100%);
    transition: transform 0.28s var(--c-ease);
    box-shadow: none;
  }
  .sidebar.open {
    transform: none;
    box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35);
  }
  .nav-toggle {
    display: inline-flex;
  }
  .scope-tag {
    display: none;
  }
  .topbar {
    padding: 0 12px;
  }
  .content {
    padding: 16px 12px;
  }
}

@media (max-width: 640px) {
  .crumb {
    font-size: 13px;
  }
  .crumb span {
    display: none;
  }
  .content {
    padding: 12px 10px;
  }
}
</style>
