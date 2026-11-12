<!-- 更新日志
 *
 * 为什么做成弹窗而不是独立页面：它是「偶尔查一次」的说明性内容，
 * 占一整个菜单不值得；但也不能只丢在 README 里——业务方看不到仓库。
 * 放在顶栏、点开即读，是这一层信息最合适的位置。
 *
 * 内容按迭代倒序，每条只写「改了什么、对使用者意味着什么」，
 * 不写实现细节（用了哪个组件、动了哪个文件），那是提交信息的事。
 -->
<template>
  <el-dialog
    v-model="visible"
    width="640px"
    align-center
    class="changelog"
    :show-close="false"
    append-to-body
  >
    <template #header>
      <div class="cl-head">
        <div>
          <div class="cl-head__title">更新日志</div>
          <div class="cl-head__sub">按日期归总，只列对使用有影响的变更</div>
        </div>
        <el-button text size="small" @click="visible = false">关闭</el-button>
      </div>
    </template>

    <div class="cl-body">
      <section v-for="rel in RELEASES" :key="rel.id" class="cl-rel">
        <div class="cl-rel__head">
          <span class="cl-rel__date">{{ rel.date }}</span>
          <span class="cl-rel__title">{{ rel.title }}</span>
        </div>

        <div v-for="g in rel.groups" :key="g.kind" class="cl-group">
          <div class="cl-group__label" :class="'is-' + g.kind">{{ g.label }}</div>
          <ul class="cl-list">
            <li v-for="(it, i) in g.items" :key="i" class="cl-item">
              <span class="cl-item__dot" :class="'is-' + g.kind" />
              <div class="cl-item__text">
                <b>{{ it.lead }}</b>
                <span v-if="it.text">　{{ it.text }}</span>
              </div>
            </li>
          </ul>
        </div>
      </section>
    </div>

    <template #footer>
      <div class="cl-foot">
        <span class="cl-foot__hint">当前为演示版本，数据保存在本机浏览器</span>
        <el-button type="primary" size="small" @click="visible = false">知道了</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed } from 'vue'
// 日志数据放独立模块：App.vue 也要读 LATEST_ID 判断「这次要不要自动弹」
import { RELEASES } from '@/changelog.js'

const props = defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue'])
const visible = computed({
  get: () => props.modelValue,
  set: (v) => emit('update:modelValue', v),
})
</script>

<style scoped>
.cl-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
}
.cl-head__title {
  font-size: 16px;
  font-weight: 600;
  color: #1d1d1f;
}
.cl-head__sub {
  margin-top: 4px;
  font-size: 12px;
  color: #909399;
}

.cl-body {
  max-height: 58vh;
  overflow-y: auto;
  padding-right: 6px;
  margin-right: -6px;
}
.cl-body::-webkit-scrollbar {
  width: 6px;
}
.cl-body::-webkit-scrollbar-thumb {
  background: #dcdfe6;
  border-radius: 3px;
}
.cl-body::-webkit-scrollbar-thumb:hover {
  background: #c0c4cc;
}

.cl-rel + .cl-rel {
  margin-top: 22px;
  padding-top: 20px;
  border-top: 1px solid #f0f2f5;
}
.cl-rel__head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 12px;
}
.cl-rel__date {
  font-size: 14px;
  font-weight: 600;
  color: #1d1d1f;
  font-variant-numeric: tabular-nums;
  letter-spacing: 0.2px;
}
.cl-rel__title {
  font-size: 13px;
  color: #606266;
  padding-left: 10px;
  border-left: 1px solid #e5e8ef;
}

.cl-group + .cl-group {
  margin-top: 12px;
}
.cl-group__label {
  font-size: 12px;
  font-weight: 500;
  margin-bottom: 6px;
  letter-spacing: 0.2px;
}
.cl-group__label.is-change { color: #0071e3; }
.cl-group__label.is-opt { color: #529b2e; }
.cl-group__label.is-fix { color: #b88230; }

.cl-list {
  margin: 0;
  padding: 0;
  list-style: none;
}
.cl-item {
  display: flex;
  gap: 8px;
  padding: 5px 0;
  font-size: 13px;
  line-height: 20px;
  color: #303133;
}
.cl-item__dot {
  flex: 0 0 5px;
  width: 5px;
  height: 5px;
  border-radius: 50%;
  margin-top: 8px;
}
.cl-item__dot.is-change { background: #0071e3; }
.cl-item__dot.is-opt { background: #67c23a; }
.cl-item__dot.is-fix { background: #e6a23c; }
.cl-item__text b {
  font-weight: 600;
  color: #1d1d1f;
}

.cl-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cl-foot__hint {
  font-size: 12px;
  color: #a8abb2;
}
</style>
