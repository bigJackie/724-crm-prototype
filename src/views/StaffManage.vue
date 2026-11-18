<template>
  <div>
    <el-card shadow="never">
      <div class="head">
        <div class="head__left">
          <el-select v-model="roleFilter" clearable placeholder="全部角色" style="width: 150px">
            <el-option v-for="r in roleOptions" :key="r.value" :label="r.label" :value="r.value" />
          </el-select>
          <el-input v-model="keyword" clearable placeholder="姓名 / 部门 / 手机" style="width: 210px" />
          <span class="muted">共 {{ filtered.length }} 个账号，启用 {{ activeCount }} 个</span>
        </div>
        <el-button type="primary" :icon="Plus" :disabled="!canManage" data-guide="staff-add" @click="openCreate">新增账号</el-button>
      </div>

      <el-table highlight-current-row :data="filtered" size="small" border row-key="userId" data-guide="staff-table">
        <el-table-column prop="name" label="姓名" width="120" />
        <el-table-column prop="dept" label="部门" min-width="140" />
        <el-table-column label="角色" width="130">
          <template #default="{ row }">
            <el-tag size="small" effect="plain">{{ row.roleName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="管理级别" width="120">
          <template #default="{ row }">
            <span :class="row.role === 'SUPER_ADMIN' ? 'lv1' : isAdmin(row.role) ? 'lv2' : 'muted'">
              {{ levelOf(row.role) }}
            </span>
          </template>
        </el-table-column>
        <el-table-column prop="region" label="区域" width="110">
          <template #default="{ row }">{{ row.region || '—' }}</template>
        </el-table-column>
        <el-table-column prop="mobile" label="手机" width="130" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.active ? 'success' : 'info'">{{ row.active ? '启用' : '已停用' }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button link type="primary" :disabled="!canManage" @click="openEdit(row)">编辑</el-button>
            <el-button link :type="row.active ? 'danger' : 'primary'" :disabled="!canManage" @click="toggle(row)">
              {{ row.active ? '停用' : '启用' }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <el-dialog append-to-body v-model="dlg.visible" :title="dlg.userId ? '编辑账号' : '新增账号'" width="480px">
      <el-form label-width="86px">
        <el-form-item label="姓名" required>
          <el-input v-model="dlg.name" placeholder="真实姓名" />
        </el-form-item>
        <el-form-item label="部门" required>
          <el-input v-model="dlg.dept" placeholder="如：市场品牌部 / 销售部" />
        </el-form-item>
        <el-form-item label="角色" required>
          <el-select v-model="dlg.role" style="width: 100%">
            <el-option v-for="r in roleOptions" :key="r.value" :label="r.label" :value="r.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="区域">
          <el-input v-model="dlg.region" placeholder="如：北京 / 深圳" />
        </el-form-item>
        <el-form-item label="手机">
          <el-input v-model="dlg.mobile" placeholder="11 位手机号" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" @click="save">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
/* 账号与角色：一级超管维护全部账号，二级管理员只维护本部门（5.9 三级管理级别）。
 * 停用而非删除 —— 历史线索的负责人名、分配链、操作日志都要能解析出这个人。 */
import { computed, onMounted, reactive, ref } from 'vue'
import { Plus } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import Mock from '@/mock'

const enums = ref({ roles: [] })
const rows = ref([])
const roleOptions = ref([])
const canManage = ref(false)
const myDept = ref('')
const roleFilter = ref('')
const keyword = ref('')

const dlg = reactive({ visible: false, userId: null, name: '', dept: '', role: '', region: '', mobile: '' })

const LV = { SUPER_ADMIN: '一级 · 超管', MARKET_ADMIN: '二级 · 管理员', SALES_DIRECTOR: '二级 · 管理员' }
const isAdmin = (r) => ['MARKET_ADMIN', 'SALES_DIRECTOR'].indexOf(r) >= 0
const levelOf = (r) => LV[r] || '普通 · 员工'

const filtered = computed(() =>
  rows.value.filter((r) => {
    if (roleFilter.value && r.role !== roleFilter.value) return false
    const k = keyword.value.trim().toLowerCase()
    if (!k) return true
    return [r.name, r.dept, r.mobile].some((v) => String(v || '').toLowerCase().includes(k))
  })
)
const activeCount = computed(() => rows.value.filter((r) => r.active).length)
const meRole = ref((Mock.crmMe().data || {}).role)
const isSuper = computed(() => meRole.value === 'SUPER_ADMIN')

/* 账号页只显示「我能管的那些人」：超管看全部，二级管理员看本部门 */
function load() {
  enums.value = Mock.enums().data
  const r = Mock.listManageableStaff()
  const d = (r && r.data) || {}
  rows.value = d.rows || []
  roleOptions.value = d.roleOptions || enums.value.roles || []
  canManage.value = !!d.canManage
  myDept.value = d.dept || ''
}

function openCreate() {
  /* 二级管理员只能建本部门账号，部门直接带出来，避免填错后被接口拒 */
  const dept = isSuper.value ? '' : myDept.value
  Object.assign(dlg, { visible: true, userId: null, name: '', dept, role: 'SALES', region: '', mobile: '' })
}
function openEdit(row) {
  Object.assign(dlg, { visible: true, userId: row.userId, name: row.name, dept: row.dept, role: row.role, region: row.region, mobile: row.mobile })
}

function save() {
  const r = Mock.saveStaff({ ...dlg })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  dlg.visible = false
  load()
}

async function toggle(row) {
  const verb = row.active ? '停用' : '启用'
  try {
    await ElMessageBox.confirm(
      row.active
        ? `停用「${row.name}」后该账号不能再登录，历史线索与日志中的姓名仍保留。`
        : `重新启用「${row.name}」？`,
      `${verb}账号`,
      { type: row.active ? 'warning' : 'info' }
    )
  } catch (e) {
    return
  }
  const r = Mock.setStaffActive(row.userId, !row.active)
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  load()
}

onMounted(load)
</script>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}
.head__left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.lv1 {
  color: #b25000;
  font-weight: 500;
}
.lv2 {
  color: var(--c-primary);
  font-weight: 500;
}
</style>
