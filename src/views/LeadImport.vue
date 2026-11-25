<template>
  <div>
    <el-row :gutter="18">
      <el-col :xs="24" :lg="10">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">下载模板</span>

            </div>
          </template>
          <p class="desc">联系方式至少填写手机、邮箱或微信中的一项。</p>
          <el-button type="primary" :icon="Download" @click="downloadTemplate">下载导入模板 .xlsx</el-button>
          <el-button :icon="Document" @click="downloadExample">下载含 20 条示例的文件</el-button>
          <el-button :icon="Download" @click="exportCurrent">导出当前线索</el-button>
        </el-card>

        <el-card shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">上传文件</span>
            </div>
          </template>
          <el-upload
            drag
            :auto-upload="false"
            :show-file-list="false"
            accept=".xlsx,.xls,.csv"
            :on-change="onFileChange"
          >
            <el-icon class="up-icon"><UploadFilled /></el-icon>
            <div class="up-text">把文件拖到这里，或<em>点击选择</em></div>
            <div class="up-hint">支持 .xlsx / .xls / .csv，单次建议不超过 2000 行</div>
          </el-upload>
          <div v-if="fileName" class="picked">
            已选：<b>{{ fileName }}</b>
            <el-button link type="primary" @click="reset">重新选择</el-button>
          </div>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="14">
        <el-card shadow="never" class="mb12">
          <template #header>
            <div class="card-head">
              <div class="head-right">
                <span v-if="checked" class="muted">共 {{ checked.total }} 行，可导入 {{ checked.ok.length }} 条，有问题 {{ checked.fail.length }} 条</span>
                <el-button
                  v-if="checked && checked.fail && checked.fail.length"
                  link
                  type="primary"
                  :icon="Download"
                  @click="exportErrors"
                >导出错误行</el-button>
              </div>
            </div>
          </template>

          <el-empty v-if="!checked" description="请选择导入文件" :image-size="70" />

          <template v-else>
            <el-alert v-if="checked.headerError" type="error" :closable="false" show-icon :title="checked.headerError" />
            <template v-else>
              <el-alert
                v-if="imported"
                type="success"
                :closable="false"
                show-icon
                :title="`本批次已导入 ${checked.ok.length} 条${checked.fail.length ? `，${checked.fail.length} 行失败未写入` : ''}；失败明细保留在「有问题」页签`"
                class="mb12"
              />
              <el-alert
                v-else-if="!checked.fail.length"
                type="success"
                :closable="false"
                show-icon
                :title="`全部 ${checked.ok.length} 行通过校验，可以导入`"
                class="mb12"
              />
              <el-alert
                v-else
                type="warning"
                :closable="false"
                show-icon
                :title="`${checked.fail.length} 行有问题，这些行不会导入；其余 ${checked.ok.length} 行可正常导入`"
                class="mb12"
              />

              <el-tabs v-model="resultTab">
                <el-tab-pane :label="`可导入 ${checked.ok.length}`" name="ok">
                  <el-table highlight-current-row :data="checked.ok" size="small" border max-height="320">
                    <el-table-column prop="rowNo" label="行号" width="70" />
                    <el-table-column prop="data.customerName" label="客户名称" min-width="180" show-overflow-tooltip />
                    <el-table-column prop="data.contactName" label="联系人" width="90" />
                    <el-table-column prop="data.contactMobile" label="电话" width="118" />
                    <el-table-column label="提示" min-width="160">
                      <template #default="{ row }">
                        <span v-if="!row.warnings.length" class="muted">—</span>
                        <el-tag v-for="(w, i) in row.warnings" :key="i" size="small" type="warning" effect="plain" class="warn-tag">{{ w }}</el-tag>
                      </template>
                    </el-table-column>
                  </el-table>
                </el-tab-pane>

                <el-tab-pane :label="`有问题 ${checked.fail.length}`" name="fail">
                  <el-table highlight-current-row :data="checked.fail" size="small" border max-height="320">
                    <el-table-column prop="rowNo" label="行号" width="70" />
                    <el-table-column prop="customerName" label="客户名称" min-width="160" show-overflow-tooltip />
                    <el-table-column label="问题" min-width="260">
                      <template #default="{ row }">
                        <div v-for="(e, i) in row.errors" :key="i" class="err-item">{{ e }}</div>
                      </template>
                    </el-table-column>
                  </el-table>
                </el-tab-pane>
              </el-tabs>

              <div class="actions">
                <el-button v-if="!imported" type="primary" :disabled="!checked.ok.length || !can('lead.import')" :loading="importing" @click="doImport">
                  确认导入 {{ checked.ok.length }} 条
                </el-button>
                <el-button v-else type="primary" @click="reset">导入下一批</el-button>
              </div>
            </template>
          </template>
        </el-card>

        <el-card shadow="never">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">导入记录</span>
              <div class="head-right">

                <el-button
                  v-if="records.length"
                  link
                  type="primary"
                  :icon="Download"
                  @click="exportRecords"
                >导出记录</el-button>
              </div>
            </div>
          </template>
          <el-empty v-if="!records.length" description="还没有导入过" :image-size="60" />
          <el-table highlight-current-row v-else :data="records" size="mini" border>
            <el-table-column prop="batchNo" label="批次号" width="160" />
            <el-table-column prop="fileName" label="文件名" min-width="180" show-overflow-tooltip />
            <el-table-column prop="total" label="总行数" width="80" align="right" />
            <el-table-column prop="success" label="成功" width="70" align="right" />
            <el-table-column prop="failed" label="失败" width="70" align="right" />
            <el-table-column prop="operatorName" label="操作人" width="90" />
            <el-table-column prop="createTime" label="时间" width="150" />
          </el-table>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
/* 批量导入 —— 真实解析 Excel，不是只放个按钮。
 *
 * 三步：选文件 → 校验（不落库）→ 确认导入。
 * 中间「先校验再确认」不能省：用户得先看见哪几行错了、错在哪，才敢点导入，
 * 否则一次导入 500 行里有 30 行脏数据，回滚成本很高。
 */
import { onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Download, Document, UploadFilled } from '@element-plus/icons-vue'
import * as XLSX from 'xlsx'
import Mock, { validateRows, importLeads, listImportRecords, toTemplateAoa, toTemplateGuideAoa, toExportAoa, toImportAoa, IMPORT_FIELDS } from '@/mock'
import { canCap } from '@/permissions'

const router = useRouter()

/* 列数与必填列数从模板定义现算：写死「17 列 / 8 列必填」的文案，
   字段一增删（比如客户名称改选填）就和实际模板对不上 */
const colCount = IMPORT_FIELDS.length
const requiredColCount = IMPORT_FIELDS.filter((f) => f.required).length

const fileName = ref('')
const checked = ref(null)
const resultTab = ref('ok')
const importing = ref(false)
const imported = ref(false)
const records = ref([])

/** 导出当前线索（导入模板格式）：拿真实数据当底稿，改几行再导回来，
 *  比让人对着空模板一条条填快。字典与省市都翻成中文，能直接被校验器认。 */
function exportCurrent() {
  const r = Mock.listLeads({ pageNum: 1, pageSize: 100000 })
  const rows = r.rows || []
  if (!rows.length) return ElMessage.warning('当前没有线索可导出')
  const ws = XLSX.utils.aoa_to_sheet(toImportAoa(rows))
  ws['!cols'] = IMPORT_FIELDS.map((f) => ({ wch: f.width || 16 }))
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '线索')
  XLSX.writeFile(wb, `线索数据_${stamp()}.xlsx`)
  ElMessage.success(`已导出 ${rows.length} 条，可改完直接导回`)
}

/** 导出校验失败明细：谁、第几行、错在哪。给填表人改数据用，比截图发群清楚 */
function exportErrors() {
  const rows = [['行号', '客户名称', '联系人', '联系电话', '问题']]
  ;(checked.value.fail || []).forEach((r) => {
    rows.push([
      r.rowNo,
      r.customerName || '',
      (r.data && r.data.contactName) || '',
      (r.data && r.data.contactMobile) || '',
      (r.errors || []).join('；'),
    ])
  })
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 8 }, { wch: 28 }, { wch: 12 }, { wch: 16 }, { wch: 52 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '错误行')
  XLSX.writeFile(wb, `导入错误行_${stamp()}.xlsx`)
  ElMessage.success(`已导出 ${rows.length - 1} 条错误行`)
}

/** 导出导入批次记录：批次号、文件、总行数、成功、失败、操作人、时间 */
function exportRecords() {
  const rows = [['批次号', '文件名', '总行数', '成功', '失败', '操作人', '导入时间']]
  records.value.forEach((r) => {
    rows.push([r.batchNo, r.fileName, r.total, r.success, r.failed, r.operatorName, r.createTime])
  })
  const ws = XLSX.utils.aoa_to_sheet(rows)
  ws['!cols'] = [{ wch: 18 }, { wch: 32 }, { wch: 10 }, { wch: 8 }, { wch: 8 }, { wch: 12 }, { wch: 20 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '导入记录')
  XLSX.writeFile(wb, `导入记录_${stamp()}.xlsx`)
  ElMessage.success(`已导出 ${records.value.length} 个批次`)
}

const stamp = () => {
  const d = new Date()
  const p2 = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}`
}

function sheetFromAoa(aoa, widths) {
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }))
  return ws
}

function downloadTemplate() {
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheetFromAoa(toTemplateAoa(), IMPORT_FIELDS.map((f) => f.width)), '线索导入')
  XLSX.utils.book_append_sheet(wb, sheetFromAoa(toTemplateGuideAoa()), '填写说明')
  XLSX.writeFile(wb, '线索导入模板.xlsx')
  ElMessage.success('模板已下载')
}

/** 示例文件直接把种子数据导出来，用户可以改几条再导回去，验证闭环 */
function downloadExample() {
  const r = Mock.listLeads({ pageNum: 1, pageSize: 200 })
  const rows = r.rows.slice(0, 20)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, sheetFromAoa(toExportAoa(rows)), '线索')
  XLSX.writeFile(wb, '线索列表示例.xlsx')
  ElMessage.success('示例文件已下载')
}

async function onFileChange(uploadFile) {
  const file = uploadFile.raw
  if (!file) return
  fileName.value = file.name
  checked.value = null
  imported.value = false
  records.value = listImportRecords().rows

  try {
    const buf = await file.arrayBuffer()
    const wb = XLSX.read(buf, { type: 'array', cellDates: false })
    const ws = wb.Sheets[wb.SheetNames[0]]
    if (!ws) return ElMessage.error('文件里没有工作表')
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false })
    const res = validateRows(aoa)
    const dataRows = aoa.filter((r, i) => i > 0 && r.some((c) => String(c || '').trim())).length
    checked.value = { ...res, total: res.ok.length + res.fail.length || dataRows }
    if (res.headerError) ElMessage.error(res.headerError)
    else ElMessage.success(`解析完成：可导入 ${res.ok.length} 条，有问题 ${res.fail.length} 条`)
  } catch (e) {
    ElMessage.error('文件解析失败：' + e.message)
    fileName.value = ''
  }
}

function doImport() {
  if (!checked.value || !checked.value.ok.length || imported.value) return
  importing.value = true
  const r = importLeads(checked.value.ok, {
    fileName: fileName.value,
    total: checked.value.total,
    failed: checked.value.fail.length,
    operator: Mock.crmMe().data,
  })
  importing.value = false
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  records.value = listImportRecords().rows
  imported.value = true
}

function reset() {
  checked.value = null
  fileName.value = ''
  imported.value = false
}

const meRole = (Mock.crmMe().data || {}).role
const can = (cap) => canCap(meRole, cap)

onMounted(() => {
  records.value = listImportRecords().rows
})
</script>

<style scoped>
.head-right {
  display: flex;
  align-items: center;
  gap: 12px;
}
.desc {
  font-size: 13px;
  color: var(--c-muted);
  line-height: 1.7;
  margin: 0 0 14px;
}
.up-icon {
  font-size: 40px;
  color: var(--c-muted-2);
  margin-bottom: 8px;
}
.up-text {
  font-size: 13px;
  color: var(--c-ink-2);
}
.up-text em {
  color: var(--c-primary);
  font-style: normal;
}
.up-hint {
  font-size: 11.5px;
  color: var(--c-muted-2);
  margin-top: 6px;
}
.picked {
  margin-top: 12px;
  font-size: 13px;
  color: var(--c-ink-2);
}
.warn-tag {
  margin: 2px 4px 2px 0;
}
.err-item {
  font-size: 12px;
  color: var(--c-danger-text);
  line-height: 1.7;
}
.actions {
  margin-top: 16px;
  display: flex;
  gap: 8px;
}
</style>
