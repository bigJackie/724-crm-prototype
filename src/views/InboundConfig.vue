<template>
  <div>
    <el-card shadow="never">
      <template #header>
        <div class="card-head">
          <span class="card-head__title">进线渠道</span>
          <span class="muted">开启后由渠道自动建线索，无需人工登记</span>
        </div>
      </template>

      <div class="channels" data-guide="inbound-list">
        <div v-for="c in channels" :key="c.key" class="ch">
          <div class="ch__head">
            <div class="ch__icon"><el-icon><component :is="ICONS[c.icon]" /></el-icon></div>
            <div class="ch__title">
              <div class="ch__name">{{ c.name }}</div>
              <div class="ch__desc">{{ c.desc }}</div>
            </div>
            <el-switch v-model="c.enabled" @change="(v) => toggle(c, v)" />
          </div>

          <div class="ch__body">
            <div class="ch__row">
              <span class="ch__label">接入方式</span>
              <span>{{ c.method }}</span>
            </div>
            <div class="ch__row">
              <span class="ch__label">字段映射</span>
              <span>{{ c.mapping }}</span>
            </div>
            <div class="ch__row">
              <span class="ch__label">默认来源</span>
              <span>{{ sourceText(c) }}</span>
            </div>
          </div>

          <div class="ch__foot">
            <el-tag size="small" :type="c.enabled ? 'success' : 'info'" effect="plain">
              {{ c.enabled ? '已启用' : '未启用' }}
            </el-tag>
            <span class="muted">最近接收：{{ c.lastAt || '—' }}</span>
            <el-button link type="primary" :disabled="!can('inbound.write')" @click="openConfig(c)">配置</el-button>
          </div>
        </div>
      </div>
    </el-card>

    <el-dialog append-to-body v-model="dlg.visible" :title="dlg.title" width="520px">
      <el-form label-width="110px">
        <el-form-item v-for="f in dlg.fields" :key="f.key" :label="f.label">
          <el-input v-model="f.value" :placeholder="f.placeholder" />
        </el-form-item>
        <el-form-item label="默认来源">
          <el-select v-model="dlg.source_l1" style="width: 100%">
            <el-option v-for="d in sourceL1" :key="d.value" :label="d.label" :value="d.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="自动建线索">
          <el-switch v-model="dlg.autoCreate" />
          <div class="muted">关闭后接入数据只进待处理队列，需人工确认才转成线索</div>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" :disabled="!can('inbound.write')" @click="saveConfig">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
/* 进线接入配置。
 *
 * 需求 5.12 把「官网表单 / 公众号接入」列为后续规划，这里先把配置面做出来：
 * 渠道、接入方式、字段映射、默认来源、是否自动建线索。
 * 真实拉取要等外部系统给接口，本页只保证配置有地方落、开关有地方关。
 */
import { onMounted, reactive, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Monitor, ChatDotRound, Phone, Message } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap } from '@/permissions'

const ICONS = { Monitor, ChatDotRound, Phone, Message }
const sourceL1 = ref([])
const sourceL2 = ref([])

/* 默认来源只存字典码，显示名现取现查：字典改文案（如 ONLINE_ORGANIC 改成「线上流量」）
   时这页不会挂着旧词，也不需要改两处 */
function sourceText(c) {
  const l1 = (sourceL1.value || []).find((x) => x.value === c.source_l1)
  const l2 = (sourceL2.value || []).find((x) => x.value === c.source_l2)
  return [l1 && l1.label, l2 && l2.label].filter(Boolean).join(' / ') || '—'
}

const channels = ref([
  {
    key: 'website',
    name: '官网表单',
    icon: 'Monitor',
    desc: '官网「联系我们 / 获取方案」表单提交后自动建线索',
    method: '表单 POST 回调，我方提供接收地址',
    mapping: '姓名→联系人、手机→联系电话、需求描述→需求描述、留言→备注',
    source_l1: 'ONLINE_ORGANIC',
    source_l2: 'WEBSITE_FORM',
    enabled: true,
    lastAt: '',
    fields: [
      { key: 'endpoint', label: '接收地址', value: 'https://mes.anxin724.com/api/crm/inbound/website', placeholder: '' },
      { key: 'token', label: '校验 Token', value: '', placeholder: '与官网约定的签名密钥' },
    ],
    autoCreate: true,
  },
  {
    key: 'wechat',
    name: '微信公众号',
    icon: 'ChatDotRound',
    desc: '粉丝留言、菜单留资、文章表单进入线索池',
    method: '公众号消息推送 + 网页授权，需 AppID',
    mapping: '昵称→联系人、OpenID→微信、留言内容→需求描述',
    source_l1: 'ONLINE_ORGANIC',
    source_l2: 'WECHAT_MP',
    enabled: false,
    lastAt: '',
    fields: [
      { key: 'appid', label: 'AppID', value: '', placeholder: '公众号 AppID' },
      { key: 'secret', label: 'AppSecret', value: '', placeholder: '公众号 AppSecret' },
    ],
    autoCreate: false,
  },
  {
    key: 'hotline',
    name: '400 来电',
    icon: 'Phone',
    desc: '400 接听后生成接待单，与线索按接待单号对账',
    method: '话务平台导出通话记录，按接待单号匹配',
    mapping: '来电号码→联系电话、归属地→区域、通话时长→备注',
    source_l1: 'ONLINE_ORGANIC',
    source_l2: '400_INBOUND',
    enabled: true,
    lastAt: '',
    fields: [
      { key: 'vendor', label: '话务平台', value: '', placeholder: '如：容联云 / 天润融通' },
      { key: 'account', label: '账号', value: '', placeholder: '' },
    ],
    autoCreate: true,
  },
])

const dlg = reactive({ visible: false, title: '', fields: [], source_l1: '', autoCreate: true, target: null })

function openConfig(c) {
  dlg.title = c.name + ' 配置'
  dlg.fields = c.fields.map((f) => ({ ...f }))
  dlg.source_l1 = ''
  dlg.autoCreate = c.autoCreate !== false
  dlg.target = c
  dlg.visible = true
}

function saveConfig() {
  if (dlg.target) {
    dlg.target.fields = dlg.fields.map((f) => ({ ...f }))
    dlg.target.autoCreate = dlg.autoCreate
  }
  dlg.visible = false
  ElMessage.success('配置已保存（对接接口上线后生效）')
}

function toggle(c, v) {
  ElMessage.success(`${c.name} 已${v ? '启用' : '停用'}`)
}

const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

onMounted(() => {
  const e = Mock.enums().data
  sourceL1.value = e.sourceL1 || []
  sourceL2.value = e.sourceL2 || []
})
</script>

<style scoped>
.channels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(360px, 1fr));
  gap: 16px;
}
.ch {
  border: 1px solid var(--c-line);
  border-radius: var(--c-radius-sm);
  padding: 16px 18px;
  background: var(--c-fill-2);
}
.ch__head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  margin-bottom: 14px;
}
.ch__icon {
  width: 38px;
  height: 38px;
  flex: 0 0 38px;
  border-radius: 11px;
  display: grid;
  place-items: center;
  background: var(--c-primary-50);
  color: var(--c-primary);
  font-size: 18px;
}
.ch__title {
  flex: 1;
  min-width: 0;
}
.ch__name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--c-ink);
}
.ch__desc {
  font-size: 12px;
  color: var(--c-muted);
  margin-top: 2px;
  line-height: 1.6;
}
.ch__body {
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 12px 0;
  border-top: 1px dashed var(--c-line);
  border-bottom: 1px dashed var(--c-line);
}
.ch__row {
  display: flex;
  gap: 10px;
  font-size: 12.5px;
  color: var(--c-ink-2);
  line-height: 1.6;
}
.ch__label {
  width: 64px;
  flex: none;
  color: var(--c-muted);
}
.ch__foot {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
}
.ch__foot .el-button {
  margin-left: auto;
}
</style>
