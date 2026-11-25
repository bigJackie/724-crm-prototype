/* 路由表由 menu.js 生成。
 *
 * 只有两层：
 *   /lead            模块页（内部用 ?tab= 切换子功能）
 *   /lead/:id        详情页（某一条数据，独立路由）
 *
 * 为什么详情页必须独立路由：刷新、分享、浏览器后退都依赖 URL 能定位到具体那条数据；
 * 用 tab 或弹窗承载详情，这三件事全部失效。
 */
import { createRouter, createWebHashHistory } from 'vue-router'
import { ElMessage } from 'element-plus'
import { MODULES, DETAIL_ROUTES, DEFAULT_PATH } from './menu'
import { canModule } from './permissions'
import Mock from './mock'
import ModuleShell from './views/ModuleShell.vue'
import registry from './views/registry'
import Placeholder from './views/Placeholder.vue'

const routes = []

MODULES.forEach((m) => {
  routes.push({
    path: `/${m.key}`,
    name: m.key,
    component: ModuleShell,
    props: { moduleKey: m.key },
    meta: { title: m.title, moduleKey: m.key },
  })
})

DETAIL_ROUTES.forEach((d) => {
  routes.push({
    path: d.path,
    name: d.key,
    component: registry[d.view] || Placeholder,
    meta: { title: d.title, moduleKey: d.moduleKey, tab: d.tab },
  })
})

routes.push({ path: '/:pathMatch(.*)*', redirect: DEFAULT_PATH })

const router = createRouter({
  history: createWebHashHistory(),
  routes,
})

/* 路由守卫：菜单隐藏了但 URL 还能直接输进去，等于没做。
   这里按模块拦截 —— 详情页继承宿主模块的权限（/lead/:id 属于 lead）。
   注意：这里只挡界面，真正的数据拦截在 mock 层的 scopeFilter 与 getLead。 */
router.beforeEach((to) => {
  if (to.path === '/lead' && to.query.tab === 'create') {
    return { path: '/lead', query: { ...to.query, tab: 'pool', create: '1' }, hash: to.hash, replace: true }
  }
  if (to.path === '/opportunity' && to.query.tab === 'quotes') {
    const {tab, ...query} = to.query
    return {path:'/quotes',query,replace:true}
  }
  if (to.path === '/report' && ['opportunity', 'quote'].includes(to.query.tab)) {
    return { path: '/salesReport', query: to.query, hash: to.hash, replace: true }
  }
  if (to.path === '/settings' && ['dict', 'inbound'].includes(to.query.tab)) {
    return { path: '/marketSettings', query: to.query, hash: to.hash, replace: true }
  }
  const moduleKey = to.meta && to.meta.moduleKey
  if (!moduleKey) return true
  const role = (Mock.crmMe().data || {}).role
  if (canModule(role, moduleKey)) return true
  ElMessage.warning('当前角色无权访问该模块')
  return DEFAULT_PATH
})

export default router
