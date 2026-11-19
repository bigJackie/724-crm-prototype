<template>
  <!-- 右下角入口 -->
  <div v-if="!running" class="guide-fab" :class="{ open: panelOpen }">
    <transition name="pop">
      <div v-if="panelOpen" class="guide-panel">
        <div class="gp-head">
          <span>操作指引</span>
          <span class="gp-close" @click="panelOpen = false">✕</span>
        </div>
        <div class="gp-sub">按角色查看时会先把身份切到该角色，走完自动切回</div>
        <div class="gp-list">
          <template v-for="grp in groups" :key="grp.title">
            <div class="gp-group">{{ grp.title }}</div>
            <div v-for="g in grp.items" :key="g.key" class="gp-item" @click="start(g)">
              <div class="gp-role">
                {{ g.roleName }}
                <span v-if="g.key === meRole" class="gp-mine">当前</span>
              </div>
              <div class="gp-summary">{{ g.summary }}</div>
              <div class="gp-steps">{{ g.steps.length }} 步</div>
            </div>
          </template>
        </div>
      </div>
    </transition>
    <button class="fab-btn" :title="panelOpen ? '收起' : '操作指引'" @click="panelOpen = !panelOpen">
      <el-icon v-if="!panelOpen"><Guide /></el-icon>
      <span v-else>✕</span>
      <span class="fab-text" v-if="!panelOpen">指引</span>
    </button>
  </div>

  <!-- 引导遮罩 -->
  <div v-if="running" class="guide-layer">
    <div class="guide-hole" :style="holeStyle" v-if="rect"></div>
    <div class="guide-mask" v-else></div>

    <div class="guide-tip" :style="tipStyle" :class="{ centered: !rect }">
      <div class="gt-head">
        <span class="gt-role">{{ guide.roleName }}</span>
        <span class="gt-idx">{{ idx + 1 }} / {{ guide.steps.length }}</span>
      </div>
      <div v-if="stepBlocked" class="gt-warn">
        这一步的页面当前角色进不去。先点左下角切到有权限的身份，再继续。
      </div>
      <div v-if="roleMismatch" class="gt-warn">
        这条线按「{{ guide.roleName }}」设计，当前身份切换失败，可点左下角手动切
      </div>
      <div class="gt-title">{{ step.title }}</div>
      <div class="gt-desc">{{ step.desc }}</div>
      <div v-if="step.op" class="gt-op">{{ step.op }}</div>
      <div class="gt-foot">
        <el-button link @click="stop">退出</el-button>
        <div class="gt-nav">
          <el-button size="small" :disabled="idx === 0" @click="go(idx - 1)">上一步</el-button>
          <el-button size="small" type="primary" @click="next">
            {{ idx === guide.steps.length - 1 ? '完成' : '下一步' }}
          </el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
/* 操作指引 —— 右下角入口 + 按角色的分步遮罩引导。
 *
 * 两个实现要点：
 *  1. 高亮用「挖洞」而不是「叠加半透明块」：一个 div 定位到目标上，
 *     再给它 9999px 的 box-shadow，洞外自然全黑，省掉四个遮罩块的对齐计算。
 *  2. 步骤可以带 route：切换页面后要等渲染完才能拿到目标位置，
 *     所以走 nextTick + 短延时 + scrollIntoView 再测量，否则 rect 全是 0。
 */
import { computed, inject, nextTick, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { Guide } from '@element-plus/icons-vue'
import { GUIDE_GROUPS, GUIDE_BY_KEY } from '@/guide/steps.js'
import { canModule } from '@/permissions'
import Mock from '@/mock'

const router = useRouter()
const route = useRoute()

/* 由 App.vue provide：
   switchRoleSilent —— 只换身份、不跳页面不弹提示（引导自己控制节奏）
   roleEpoch        —— 身份版本号，Mock 的当前身份不是响应式数据，靠它把 computed 打回重算 */
const switchRoleSilent = inject('switchRoleSilent', null)
const roleEpoch = inject('roleEpoch', null)

const panelOpen = ref(false)
const running = ref(false)
const guide = ref(null)
const idx = ref(0)
const rect = ref(null)
/* 引导开始前的身份；非空表示「进来时自动切过身份，结束时必须切回去」。
   用完即清 —— 退出 / 完成 / Esc 都会调到 stop()，靠它保证只恢复一次。 */
const restoreUserId = ref(null)

const groups = GUIDE_GROUPS
const meRole = computed(() => {
  if (roleEpoch) roleEpoch.value // 建依赖：换身份后重算
  return (Mock.crmMe().data || {}).role
})
const step = computed(() => (guide.value ? guide.value.steps[idx.value] : {}))
/* 路由 → 模块：用来判断这一步的页面当前角色能不能进。
   菜单按角色裁剪后，全流程主线里会出现「市场部负责人看不了商机页」这种情况，
   引导不能默默把气泡居中，要明确告诉用户是权限问题。 */
const MODULE_OF = {
  '/workbench': 'workbench', '/lead': 'lead', '/assign': 'assign',
  '/opportunity': 'opportunity', '/report': 'report', '/activity': 'activity', '/settings': 'settings',
}
const stepBlocked = computed(() => {
  const r = step.value && step.value.route
  if (!r) return false
  const mk = MODULE_OF[String(r.path || '').split('/').slice(0, 2).join('/')]
  return !!mk && !canModule(meRole.value, mk)
})
/* 全流程主线不绑定身份，角色分支才需要身份一致：
   BOSS 的经营报表页、销售名下的线索、超管的账号按钮，换个身份就不存在。
   start() 会自动把身份切过去，所以正常情况这里一直是 false ——
   它只在「没有该角色的人」或切换失败时冒出来兜底。 */
const roleMismatch = computed(() => {
  const g = guide.value
  if (!g || g.kind === 'flow' || g.key === 'CLOSURE' || g.key === 'FEATURES') return false
  return g.key !== meRole.value
})

/* 高亮框：留 6px 呼吸边 */
const holeStyle = computed(() => {
  if (!rect.value) return {}
  const r = rect.value
  return {
    top: `${r.top - 6}px`,
    left: `${r.left - 6}px`,
    width: `${r.width + 12}px`,
    height: `${r.height + 12}px`,
  }
})

/* 气泡位置：先算上下空间，都不够才左右避让。
 *
 * 曾经的写法用 `bottom: innerHeight - r.bottom - gap` 想让气泡落在目标下方，
 * 实际算出来气泡底边贴着目标底边，正好把目标压住（用户截图反馈）。
 * 现在统一用 top 定位并显式判断空间，宁可贴到视口边缘也不覆盖高亮区。
 */
const tipStyle = computed(() => {
  const s = step.value
  const W = 340
  const H = 250
  const gap = 16
  const vw = window.innerWidth
  const vh = window.innerHeight

  if (!rect.value) {
    return { left: '50%', top: '50%', transform: 'translate(-50%, -50%)' }
  }

  const r = rect.value
  const spaceBelow = vh - r.bottom
  const spaceAbove = r.top

  let top
  if (spaceBelow >= H + gap) {
    top = r.bottom + gap
  } else if (spaceAbove >= H + gap) {
    top = r.top - gap - H
  } else {
    /* 上下都放不下（目标几乎占满视口）：
       优先放到目标的右侧空白，没有空白再贴视口底部。 */
    const spaceRight = vw - r.right
    if (spaceRight >= W + gap) {
      return {
        left: `${r.right + gap}px`,
        top: `${Math.max(gap, Math.min(r.top, vh - H - gap))}px`,
      }
    }
    const spaceLeft = r.left
    if (spaceLeft >= W + gap) {
      return {
        left: `${r.left - gap - W}px`,
        top: `${Math.max(gap, Math.min(r.top, vh - H - gap))}px`,
      }
    }
    top = spaceBelow > spaceAbove ? vh - H - gap : gap
  }

  const left = Math.min(Math.max(gap, r.left), vw - W - 20)
  return { left: `${left}px`, top: `${Math.max(gap, top)}px` }
})

/** 角色码 → 人员 userId。同角色多人时优先 g.who 里点名的那个（引导文案就是照他写的），
 *  否则取第一个启用的人。找不到返回 null —— 宁可提示手动切，也不切到不相干的身份。 */
function staffIdOfRole(role, who) {
  const rows = (Mock.listStaff() || []).filter((s) => s.role === role && s.active !== 0)
  if (!rows.length) return null
  const names = String(who || '').split('/').map((x) => x.trim()).filter(Boolean)
  const hit = rows.find((s) => names.includes(s.name))
  return (hit || rows[0]).userId
}

/** 启动引导。stepIdx 给「?guide=xx&step=3」直达用，普通入口传 0。 */
async function start(g, stepIdx = 0) {
  guide.value = g
  idx.value = stepIdx
  running.value = true
  panelOpen.value = false

  /* 角色分支：自动把身份切到该角色，用户不用先自己去左下角切人。
     切之前的身份记进 restoreUserId，退出或走完时切回，不会莫名变成别人。
     全流程主线不绑身份，不切。 */
  const isRoleGuide = g.kind !== 'flow' && g.key !== 'CLOSURE' && g.key !== 'FEATURES'
  if (isRoleGuide && g.key !== meRole.value && switchRoleSilent) {
    const uid = staffIdOfRole(g.key, g.who)
    const before = (Mock.crmMe().data || {}).userId
    if (uid && Number(uid) !== Number(before) && switchRoleSilent(uid)) {
      restoreUserId.value = before
    }
    /* 切换失败（没有该角色的人 / Mock 报错）不阻断引导：roleMismatch 黄条会提示手动切 */
  }

  /* 走 go 而不是 locate：首步目标常常在别的页面，先 push 再测量，气泡才不会只能居中 */
  await go(stepIdx)
}

async function go(i) {
  if (i < 0 || i >= guide.value.steps.length) return
  idx.value = i
  const s = guide.value.steps[i]
  if (s.route) {
    await router.push(s.route)
  }
  await nextTick()
  locate()
}

function next() {
  if (idx.value === guide.value.steps.length - 1) return stop()
  go(idx.value + 1)
}

function stop() {
  /* 先把待恢复的身份取出来并清空：退出 / 完成 / Esc 都会走到这里，
     清空保证「只切回一次」，不会把用户后来手动切的身份又顶回去。 */
  const back = restoreUserId.value
  restoreUserId.value = null
  if (back != null && switchRoleSilent) {
    switchRoleSilent(back)
    /* 切回后当前页可能对这个身份不可见（看完管理层的报表页退出，回到销售身份），
       路由守卫只在导航时生效，这里主动带回工作台，别让人停在无权访问的页面。 */
    const mk = MODULE_OF[String(route.path || '').split('/').slice(0, 2).join('/')]
    if (mk && !canModule((Mock.crmMe().data || {}).role, mk)) router.replace('/workbench')
  }
  running.value = false
  guide.value = null
  rect.value = null
  /* 让在途的延时测量作废（见 locate 的 seq 闸），否则退出后还可能把 rect 写回来 */
  locateSeq++
}

/* 每次定位分配一个序号：上一步的延时测量（120/420ms）跑回来时序号已变，
   直接丢弃。没有这道闸，切步太快会把上一步的 rect 写回来，洞框在错的地方。 */
let locateSeq = 0

function locate() {
  const seq = ++locateSeq
  rect.value = null
  const s = guide.value && guide.value.steps[idx.value]
  if (!s) return
  /* 这一步的页面当前角色进不去：直接居中显示说明，不要试图找锚点。
     否则页面被守卫弹回上一页时，会量到上一个页面的元素，洞框在错的地方。 */
  if (stepBlocked.value) return

  const measure = () => {
    if (seq !== locateSeq) return
    const el = document.querySelector(`[data-guide="${s.target}"]`)
    if (!el) return false
    const r = el.getBoundingClientRect()
    if (!r.width && !r.height) return false
    rect.value = { top: r.top, left: r.left, width: r.width, height: r.height, bottom: r.bottom, right: r.right }
    return true
  }

  /* 先同步测一次：同页步骤（不切路由）目标已经在 DOM 里，立即定位，
     气泡不会先在屏幕中央闪一下。测不到（跨页跳转刚 push）再延时重试，
     并补测两次，防止表格重排把高度改了导致洞框偏。 */
  const el0 = document.querySelector(`[data-guide="${s.target}"]`)
  if (el0) {
    el0.scrollIntoView({ block: 'center' })
    measure()
  } else {
    setTimeout(() => {
      const el = document.querySelector(`[data-guide="${s.target}"]`)
      if (!el) return
      el.scrollIntoView({ block: 'center' })
      measure()
    }, 320)
  }
  setTimeout(measure, 120)
  setTimeout(measure, 420)
  /* 第三次更晚：切身份后整个外壳与模块页会重建（router-view 换 key），
     首屏比普通跨页跳转慢一点，多补一测免得首步气泡停在居中。 */
  setTimeout(measure, 700)
}

/* 支持 ?guide=CLOSURE&step=3 直接进入某一步：方便把「从这一步开始看」的链接发给别人。
   必须等 router.isReady()：组件挂载时首次导航还没落地，route.query 是空的。 */
router.isReady().then(() => {
  const key = route.query.guide
  const g = key && GUIDE_BY_KEY[key]
  if (!g) return
  /* 直接把目标步号交给 start：它会先切身份、再 go(那一步)。
     曾经是 start() 之后另外 setTimeout 一次 go()，换身份后页面会连跳两次。 */
  const st = Math.min(Math.max(1, Number(route.query.step) || 1), g.steps.length)
  start(g, st - 1)
})

/** 窗口尺寸变化时重新定位，避免气泡飘走 */
function onResize() {
  if (running.value) locate()
}
window.addEventListener('resize', onResize)
onUnmounted(() => window.removeEventListener('resize', onResize))
</script>

<style scoped>
/* ---------- 入口 ---------- */
.guide-fab {
  position: fixed;
  right: 26px;
  bottom: 26px;
  z-index: 1900;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 12px;
}
.fab-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 46px;
  padding: 0 18px 0 16px;
  border: 0;
  border-radius: 980px;
  background: linear-gradient(160deg, #0a84ff, #0071e3);
  color: #fff;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
  box-shadow: 0 6px 20px -6px rgba(0, 113, 227, 0.6);
  transition: transform 0.24s var(--c-ease), box-shadow 0.24s var(--c-ease);
}
.fab-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 26px -6px rgba(0, 113, 227, 0.7);
}
.fab-text {
  letter-spacing: 0.02em;
}

/* ---------- 角色面板 ---------- */
.guide-panel {
  width: 336px;
  max-height: 68vh;
  overflow-y: auto;
  background: #fff;
  border-radius: 18px;
  box-shadow: 0 18px 50px -12px rgba(0, 0, 0, 0.32);
  padding: 16px 16px 12px;
}
.gp-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 15px;
  font-weight: 600;
  color: var(--c-ink);
}
.gp-close {
  cursor: pointer;
  color: var(--c-muted-2);
  font-size: 13px;
}
.gp-sub {
  font-size: 12px;
  color: var(--c-muted);
  margin: 4px 0 12px;
  line-height: 1.6;
}
.gp-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.gp-group {
  font-size: 11px;
  color: var(--c-muted-2);
  font-weight: 500;
  letter-spacing: 0.04em;
  margin: 8px 0 2px 4px;
}
.gp-group:first-child {
  margin-top: 0;
}
.gp-item {
  padding: 10px 12px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.2s var(--c-ease);
  position: relative;
}
.gp-item:hover {
  background: var(--c-primary-50);
}
.gp-role {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--c-ink);
}
.gp-mine {
  font-size: 10.5px;
  color: var(--c-primary);
  background: var(--c-primary-50);
  border-radius: 980px;
  padding: 1px 7px;
  margin-left: 6px;
  font-weight: 500;
}
.gp-summary {
  font-size: 11.5px;
  color: var(--c-muted);
  margin-top: 2px;
  line-height: 1.5;
}
.gp-steps {
  position: absolute;
  right: 12px;
  top: 12px;
  font-size: 11px;
  color: var(--c-muted-2);
}

/* ---------- 遮罩 ---------- */
.guide-layer {
  position: fixed;
  inset: 0;
  z-index: 2600;
  pointer-events: none;
}
.guide-mask {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  pointer-events: auto;
}
.guide-hole {
  position: absolute;
  border-radius: 12px;
  box-shadow: 0 0 0 9999px rgba(0, 0, 0, 0.55);
  border: 2px solid #4da3ff;
  transition: all 0.28s var(--c-ease-out);
  pointer-events: none;
}

/* ---------- 气泡 ---------- */
.guide-tip {
  position: absolute;
  width: 340px;
  max-height: calc(100vh - 32px);
  overflow-y: auto;
  background: #fff;
  border-radius: 16px;
  padding: 16px 18px 12px;
  box-shadow: 0 20px 50px -14px rgba(0, 0, 0, 0.4);
  pointer-events: auto;
  transition: all 0.28s var(--c-ease-out);
}
.guide-tip.centered {
  width: 380px;
}
.gt-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}
.gt-role {
  font-size: 11.5px;
  color: var(--c-primary);
  background: var(--c-primary-50);
  border-radius: 980px;
  padding: 2px 10px;
  font-weight: 500;
}
.gt-idx {
  font-size: 11.5px;
  color: var(--c-muted-2);
}
.gt-title {
  font-size: 15.5px;
  font-weight: 600;
  color: var(--c-ink);
  letter-spacing: -0.01em;
}
.gt-desc {
  font-size: 12.5px;
  color: var(--c-muted);
  line-height: 1.75;
  margin-top: 6px;
}
.gt-warn {
  margin: 8px 0 2px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--c-warn-50);
  font-size: 12px;
  line-height: 1.6;
  color: var(--c-warn-text);
}
.gt-op {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 10px;
  background: var(--c-primary-50);
  font-size: 12px;
  color: #0a5cad;
  line-height: 1.65;
}
.gt-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--c-line-2);
}
.gt-nav {
  display: flex;
  gap: 8px;
}

/* 弹入动画 */
.pop-enter-active,
.pop-leave-active {
  transition: all 0.24s var(--c-ease-out);
}
.pop-enter-from,
.pop-leave-to {
  opacity: 0;
  transform: translateY(8px) scale(0.97);
}
</style>
