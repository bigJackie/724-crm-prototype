<template>
  <div>
    <el-card shadow="never">
      <template #header>
        <div class="card-head card-head--end">
          <span class="muted">改配置只影响之后新产生的数据，历史不回溯</span>
        </div>
      </template>

      <el-tabs v-model="tab" tab-position="left" class="dict-tabs">
        <!-- ① 两级来源 -->
        <el-tab-pane label="两级来源" name="source">
          <div class="tab-head">
            <span class="muted">一级来源共 8 类 + 来源待确认；二级来源挂在对应一级下</span>
            <el-button type="primary" :icon="Plus" :disabled="!canDict('SOURCE_L1')" @click="openDict('SOURCE_L1')">新增一级来源</el-button>
          </div>
          <el-table highlight-current-row :data="l1Rows" size="small" border row-key="dict_value" data-guide="dict-table">
            <el-table-column type="expand">
              <template #default="{ row }">
                <div class="sub-wrap">
                  <div class="sub-head">
                    <span class="muted">二级来源（{{ childrenOf(row.dict_value).length }}）</span>
                    <el-button link type="primary" :icon="Plus" :disabled="!canDict('SOURCE_L2')" @click="openDict('SOURCE_L2', row.dict_value)">新增二级</el-button>
                  </div>
                  <el-table highlight-current-row :data="childrenOf(row.dict_value)" size="small" border empty-text="尚未配置二级来源">
                    <el-table-column prop="dict_value" label="编码" width="200" />
                    <el-table-column prop="dict_label" label="名称" />
                    <el-table-column label="状态" width="90">
                      <template #default="{ row: c }">
                        <el-tag size="small" :type="c.status === 0 ? 'info' : 'success'">{{ c.status === 0 ? '停用' : '启用' }}</el-tag>
                      </template>
                    </el-table-column>
                    <el-table-column label="操作" width="130">
                      <template #default="{ row: c }">
                        <el-button link type="primary" :disabled="!canDict('SOURCE_L2')" @click="openDict('SOURCE_L2', row.dict_value, c)">编辑</el-button>
                        <el-button link type="danger" :disabled="!canDict('SOURCE_L2')" @click="doDelete('SOURCE_L2', c)">停用</el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="dict_value" label="编码" width="200" />
            <el-table-column prop="dict_label" label="名称" />
            <el-table-column label="二级数量" width="100" align="right">
              <template #default="{ row }">{{ childrenOf(row.dict_value).length }}</template>
            </el-table-column>
            <el-table-column label="操作" width="130">
              <template #default="{ row }">
                <el-button link type="primary" :disabled="!canDict('SOURCE_L1')" @click="openDict('SOURCE_L1', '', row)">编辑</el-button>
                <el-button link type="danger" :disabled="!canDict('SOURCE_L1')" @click="doDelete('SOURCE_L1', row)">停用</el-button>
              </template>
            </el-table-column>
          </el-table>
        </el-tab-pane>

        <!-- ②③④ 单级字典 -->
        <el-tab-pane v-for="d in singleDicts" :key="d.type" :label="d.label" :name="d.type">
          <div class="tab-head">
            <span class="muted">{{ d.hint }}</span>
            <el-button type="primary" :icon="Plus" :disabled="!canDict(d.type)" @click="openDict(d.type)">新增{{ d.label }}</el-button>
          </div>
          <el-table highlight-current-row :data="dictRows[d.type] || []" size="small" border :empty-text="d.emptyText">
            <el-table-column prop="dict_value" label="编码" width="220" />
            <el-table-column prop="dict_label" label="名称" />
            <el-table-column label="状态" width="90">
              <template #default="{ row }">
                <el-tag size="small" :type="row.status === 0 ? 'info' : 'success'">{{ row.status === 0 ? '停用' : '启用' }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="130">
              <template #default="{ row }">
                <el-button link type="primary" :disabled="!canDict(d.type)" @click="openDict(d.type, '', row)">编辑</el-button>
                <el-button link type="danger" :disabled="!canDict(d.type)" @click="doDelete(d.type, row)">停用</el-button>
              </template>
            </el-table-column>
          </el-table>
          <div v-if="dictRows[d.type] && !dictRows[d.type].length" class="empty-tip muted">
            {{ d.emptyText }}
          </div>
        </el-tab-pane>

        <!-- ⑤ 时限与提醒规则 -->
        <el-tab-pane label="时限与提醒规则" name="config">
          <el-form :model="cfg" label-width="200px" style="max-width: 640px" :disabled="!canEdit" data-guide="cfg-rules">
            <el-form-item label="接收时限（小时）">
              <el-input-number v-model="cfg.accept_hours" :min="1" :max="720" />
              <div class="muted">分配后超过该时长未接收，系统自动退回「待分配」并提醒</div>
            </el-form-item>
            <el-form-item label="首次跟进时限（小时）">
              <el-input-number v-model="cfg.first_follow_hours" :min="1" :max="720" />
              <div class="muted">从分配时刻起算；用于「首跟及时率」统计与超期提醒</div>
            </el-form-item>
            <el-form-item label="长期无更新自动暂缓（天）">
              <el-input-number v-model="cfg.hold_days" :min="1" :max="365" />
              <div class="muted">跟进中超过该天数没有任何更新，自动标记为「暂缓跟进」</div>
            </el-form-item>
            <el-divider content-position="left">提醒类别</el-divider>
            <div class="alert-grid">
              <div v-for="a in alertItems" :key="a.key" class="alert-item">
                <el-switch v-model="cfg.alerts[a.key]" />
                <div>
                  <div class="alert-item__label">{{ a.label }}</div>
                  <div class="muted alert-item__desc">{{ a.desc }}</div>
                </div>
              </div>
            </div>

            <el-divider content-position="left">升级提醒</el-divider>
            <el-form-item label="启用升级提醒">
              <el-switch v-model="cfg.escalate_enabled" active-text="开" inactive-text="关" />
              <div class="muted">超期更久时，在提醒责任人的同时通知部门负责人</div>
            </el-form-item>
            <el-form-item label="升级阈值（小时）">
              <el-input-number v-model="cfg.escalate_hours" :min="1" :max="720" :disabled="!cfg.escalate_enabled" />
            </el-form-item>

            <el-divider content-position="left">提醒方式</el-divider>
            <el-form-item label="站内消息">
              <el-switch v-model="cfg.channels.system" />
              <div class="muted">原型在打开消息中心时扫描并模拟发送，提醒会显示在站内消息列表</div>
            </el-form-item>
            <el-form-item label="邮件">
              <el-switch v-model="cfg.channels.email" />
              <div class="muted">需邮件服务端；当前仅保存配置，不会向外发送</div>
            </el-form-item>
            <el-form-item label="飞书">
              <el-switch v-model="cfg.channels.feishu" />
              <div class="muted">需飞书机器人服务端；当前仅保存配置，不会向外发送</div>
            </el-form-item>

            <el-form-item>
              <el-button type="primary" :disabled="!canEdit" @click="saveCfg">保存配置</el-button>
            </el-form-item>
          </el-form>
        </el-tab-pane>
      </el-tabs>
    </el-card>

    <!-- 字典编辑弹窗 -->
    <el-dialog append-to-body v-model="dlg.visible" :title="dlg.title" width="460px">
      <el-form label-width="90px">
        <el-form-item v-if="dlg.parent" label="所属一级">
          <span>{{ l1Name(dlg.parent) }}</span>
        </el-form-item>
        <el-form-item label="编码" required>
          <el-input v-model="dlg.dict_value" :disabled="!!dlg.editing" placeholder="英文编码，如 400_INBOUND" />
        </el-form-item>
        <el-form-item label="名称" required>
          <el-input v-model="dlg.dict_label" placeholder="显示名称，如 400 转接" />
        </el-form-item>
      </el-form>
      <div class="muted dlg-tip">
        编码保存后不可修改（它是指标汇总与历史数据的锚点）。删除语义：内置项停用、新增项隐藏，
        <b>都不物理删除</b>，历史线索里的该编码仍能解析出中文；同一编码再次保存会恢复启用。
      </div>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" @click="doSaveDict">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canEditDict } from '@/permissions'

const tab = ref('source')
const l1Rows = ref([])
const l2Rows = ref([])
const dictRows = reactive({ INDUSTRY: [], CLOSE_REASON: [], CUSTOMER_TYPE: [] })
const alertItems = [
  { key: 'INCOMPLETE', label: '待补全', desc: '线索缺必填项，提醒补全责任人' },
  { key: 'ASSIGN', label: '待分配', desc: '待分配超过接收时限仍未指派（提醒销售负责人）' },
  { key: 'NOT_ACCEPTED', label: '未及时接收', desc: '分配后超时未接收' },
  { key: 'FIRST_OVERDUE', label: '首次跟进超期', desc: '超过首跟时限仍无跟进记录' },
  { key: 'NEXT_DUE', label: '下一次跟进到期', desc: '计划跟进时间已到' },
  { key: 'STALE', label: '长期无更新', desc: '跟进中长时间没有新记录' },
  { key: 'RETURNED', label: '退回/重新分配', desc: '线索被退回或申请换人' },
  { key: 'RESULT', label: '转商机/关闭结果', desc: '线索转商机、关闭、达成结果' },
]

/* 初始值直接取 mock 的配置，避免前端再硬编码一份默认值（两处不一致时最难查） */
const cfg = reactive({ ...Mock.configApi().data })

/* 需求 5.9：流程规则只有管理员能改，普通员工进去是只读 */
const meRole = ref((Mock.crmMe().data || {}).role)
/* 5.9：市场部维护「来源」；行业/关闭原因/客户类型由系统管理员定 */
const canDict = (type) => canEditDict(meRole.value, type)
const canEdit = computed(() => ['SUPER_ADMIN', 'MARKET_ADMIN', 'SALES_DIRECTOR'].indexOf(meRole.value) >= 0)

const singleDicts = [
  { type: 'INDUSTRY', label: '行业', hint: '线索登记时的行业选项', emptyText: '还没有配置行业' },
  { type: 'CLOSE_REASON', label: '关闭原因', hint: '关闭或暂缓线索时的原因选项', emptyText: '还没有配置关闭原因' },
  { type: 'CUSTOMER_TYPE', label: '客户类型', hint: '分配工作台第三个筛选维度的取值', emptyText: '尚未配置客户类型' },
]

const dlg = reactive({
  visible: false, title: '', type: '', parent: '', editing: '',
  dict_value: '', dict_label: '',
})

const l1Name = (v) => {
  const hit = l1Rows.value.find((x) => x.dict_value === v)
  return hit ? hit.dict_label : v
}
const childrenOf = (parent) => l2Rows.value.filter((x) => x.parent === parent)

function loadAll() {
  const l1 = Mock.listDict('SOURCE_L1', true)
  l1Rows.value = l1.rows || []
  const l2 = Mock.listDict('SOURCE_L2', true)
  l2Rows.value = l2.rows || []
  singleDicts.forEach((d) => {
    dictRows[d.type] = Mock.listDict(d.type, true).rows || []
  })
  const c = Mock.configApi().data
  Object.assign(cfg, c)
}

function openDict(type, parent = '', row = null) {
  dlg.type = type
  dlg.parent = parent || (row && row.parent) || ''
  dlg.editing = row ? row.dict_value : ''
  dlg.dict_value = row ? row.dict_value : ''
  dlg.dict_label = row ? row.dict_label : ''
  const labelMap = { SOURCE_L1: '一级来源', SOURCE_L2: '二级来源', INDUSTRY: '行业', CLOSE_REASON: '关闭原因', CUSTOMER_TYPE: '客户类型' }
  dlg.title = (row ? '编辑' : '新增') + (labelMap[type] || '字典项')
  dlg.visible = true
}

function doSaveDict() {
  const r = Mock.saveDict({
    dict_type: dlg.type,
    dict_value: dlg.dict_value,
    dict_label: dlg.dict_label,
    parent: dlg.parent,
    editing: dlg.editing,
  })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  dlg.visible = false
  loadAll()
}

function doDelete(type, row) {
  const labelMap = { SOURCE_L1: '一级来源', SOURCE_L2: '二级来源', INDUSTRY: '行业', CLOSE_REASON: '关闭原因', CUSTOMER_TYPE: '客户类型' }
  ElMessageBox.confirm(
    `停用${labelMap[type] || '字典项'}「${row.dict_label}」？停用后下拉里不再出现，但历史线索里的该编码仍能解析出中文；同一编码再次保存会恢复启用。`,
    '停用确认',
    { type: 'warning' }
  )
    .then(() => {
      const r = Mock.delDict({ dict_type: type, dict_value: row.dict_value })
      if (r.code !== 200) return ElMessage.warning(r.msg)
      ElMessage.success(r.msg)
      loadAll()
    })
    .catch(() => {})
}

function saveCfg() {
  const r = Mock.saveConfig({ ...cfg })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  loadAll()
}

onMounted(loadAll)
</script>

<style scoped>
/* 内层字典切换做成左侧竖排：与外层「胶囊横排」在视觉上分层，
   否则两条胶囊叠在一起，用户分不清哪层是功能、哪层是字典类型 */
.alert-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 24px;
  padding: 0 0 8px 8px;
}
.alert-item {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}
.alert-item__label {
  font-size: 13px;
  color: var(--c-ink);
}
.alert-item__desc {
  font-size: 11.5px;
  line-height: 1.5;
  margin-top: 1px;
}
.dict-tabs :deep(.el-tabs__nav) {
  background: transparent;
  padding: 0;
  gap: 2px;
}
.dict-tabs :deep(.el-tabs__item) {
  justify-content: flex-start;
  height: 38px;
  line-height: 38px;
  border-radius: 10px;
  padding: 0 14px !important;
  font-size: 13px;
  color: var(--c-muted);
}
.dict-tabs :deep(.el-tabs__item:hover) {
  background: rgba(0, 0, 0, 0.04);
}
.dict-tabs :deep(.el-tabs__item.is-active) {
  background: var(--c-fill);
  box-shadow: none;
  color: var(--c-ink);
  font-weight: 500;
}
.dict-tabs :deep(.el-tabs__nav-wrap) {
  width: 148px;
}
.dict-tabs :deep(.el-tabs__content) {
  padding-left: 18px;
}
.tab-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.sub-wrap {
  padding: 8px 12px 12px 40px;
  background: #fafafa;
}
.sub-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}
.dlg-tip {
  margin-top: 4px;
  padding-top: 8px;
  border-top: 1px dashed #ebeef5;
}
.empty-tip {
  margin-top: 8px;
}
</style>
