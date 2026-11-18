import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'

import App from './App.vue'
import router from './router'
import { installTableRowHighlight } from './table-row-highlight'
import Mock, { initializeOnlineStore } from './mock'

/* 原型专用：#/workbench?as=1005 直接以该身份打开。
   用途是按角色演示与验收 —— 身份切换器本身对所有人生效，这里只是换成链接形式，
   不新增任何权限暴露；真正的权限判断仍在 permissions.js 与 mock 层。 */
const asUser = (location.hash.match(/[?&]as=(\d+)/) || [])[1]
initializeOnlineStore()
  .then(() => window.dispatchEvent(new Event('crm-remote-change')))
  .catch((error) => console.warn('[crm/remote] local demo data remains available:', error))
if (asUser) Mock.saveRole(Number(asUser))
import './styles/theme.css'

const app = createApp(App)

// 图标全量注册：原型阶段换来「模板里直接写 <el-icon><Plus/></el-icon>」的便利，
// 代价是打包体积多约 200KB。真上线时改成按需导入即可，不影响页面代码。
Object.entries(ElementPlusIconsVue).forEach(([name, comp]) => {
  app.component(name, comp)
})

app.use(ElementPlus, { locale: zhCn })
app.use(router)
app.mount('#app')
installTableRowHighlight()
