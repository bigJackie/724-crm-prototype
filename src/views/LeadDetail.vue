<template>
  <div v-if="lead">
    <!-- 信用代码缺项提示：进入商机阶段后客户查重依赖这个字段，
         缺着不提示的话，线索会一直以「同名不同码」的形式重复建档 -->
    <div v-if="needCreditCode" class="credit-tip" data-guide="credit-tip">
      <span class="credit-tip__badge">!</span>
      <span class="credit-tip__text">请补全统一社会信用代码</span>
      <!-- 没编辑权的人点开弹窗也只会在保存时被后端拒（403），所以这里不给按钮，
           直接说明该找谁 —— 少一次「点了没反应/白填一遍」 -->
      <el-button v-if="canEditLeadRow || canEditCreditRow" size="small" type="warning" plain @click="canEditLeadRow ? goCreditCode() : openCreditCode()">去补全</el-button>
      <span v-else class="credit-tip__who">请联系录入人补全</span>
    </div>

    <!-- 头部：状态 + 动作按钮组 -->
    <el-card shadow="never" class="mb12" data-guide="detail-actions">
      <div class="head">
        <div class="head__left">
          <span class="code">{{ lead.leadCode }}</span>
          <!-- 名称可能为空（登记时允许不填），与列表同一套兜底：空显示「-」，title 挂「联系人 · 电话」 -->
          <span class="name"><LeadNameCell :row="lead" /></span>
          <el-tag :type="lead.statusTagType" effect="dark">{{ lead.statusName }}</el-tag>
          <el-tag v-if="lead.opportunity_flag === 1" type="success" effect="plain">有效商机</el-tag>
          <el-tag v-if="lead.firstFollowOverdue" type="danger" effect="plain">首跟超期</el-tag>
        </div>
        <div class="head__right">
          <el-button size="small" :icon="Back" @click="goList">返回</el-button>
        </div>
      </div>


      <!-- 动作区：只渲染「当前状态 + 当前角色」真正能做的动作
           以前 18 个按钮平铺，其中一多半是灰的 —— 灰按钮既不给信息也不给入口，
           还把「这一步该干什么」淹掉了。现在收成：1 个主操作 + 1 个编辑 + 1 个分组下拉。 -->
      <div class="actions">
        <el-button
          v-if="primaryAction && primaryAction !== 'EDIT'"
          size="small"
          type="primary"
          @click="runAction(primaryAction)"
        >{{ actionLabel[primaryAction] || primaryAction }}</el-button>
        <el-button v-if="quickConvert" size="small" @click="runAction('CONVERT_OPP')">转商机</el-button>
        <el-button v-if="canEditLeadRow" size="small" :type="primaryAction === 'EDIT' ? 'primary' : 'default'" @click="openEdit">
          编辑资料
        </el-button>
        <!-- 更多操作：级联面板（左分组 / 右动作，点选而非 hover）
             分组标题在下拉里只是视觉分隔，鼠标一移开就看不全「这组还有哪些动作」；
             级联面板把两级同时摊开，点分组 → 右边列动作 → 点动作即执行。
             分组节点不可选（只能选到叶子），所以不存在「点了个标题什么都没发生」。 -->
        <el-cascader
          v-if="moreGroups.length"
          v-model="moreAction"
          class="more-select"
          size="small"
          placeholder="更多操作"
          :options="moreOptions"
          :props="moreProps"
          :show-all-levels="false"
          @change="runAction"
        />

      </div>
      <dl class="lead-profile">
        <div>
          <dt>来源渠道</dt>
          <dd>{{ [lead.sourceL1Name, lead.sourceL2Name, lead.activityName].filter(Boolean).join(' / ') || '—' }}</dd>
        </div>
        <div><dt>所属行业</dt><dd>{{ lead.industryName || '—' }}</dd></div>
        <div><dt>省 / 市</dt><dd>{{ [lead.provinceName, lead.cityName].filter(Boolean).join(' / ') || '—' }}</dd></div>
        <div><dt>联系人</dt><dd>{{ lead.contactName || '—' }}</dd></div>
        <div>
          <dt>联系方式</dt>
          <dd v-if="lead.contactMobile || lead.contactEmail || lead.wechatId" class="lead-profile__contact">
            <span v-if="lead.contactMobile">{{ lead.contactMobile }}</span>
            <span v-if="lead.contactEmail">{{ lead.contactEmail }}</span>
            <span v-if="lead.wechatId">微信：{{ lead.wechatId }}</span>
          </dd>
          <dd v-else>—</dd>
        </div>
        <div><dt>获取时间</dt><dd>{{ lead.acquisition_time || '—' }}</dd></div>
      </dl>
      <dl class="lead-progress">
        <div>
          <dt>当前负责人</dt>
          <dd>{{ lead.ownerName || '未分配' }}</dd>
        </div>
        <div>
          <dt>最近跟进</dt>
          <dd>{{ lead.lastFollowTime || '—' }}</dd>
        </div>
        <div>
          <dt>下次跟进</dt>
          <dd>{{ lead.nextFollowTime || '—' }}</dd>
        </div>
      </dl>
    </el-card>

    <el-row :gutter="12">
      <el-col :xs="24" :lg="15">
        <!-- 基本信息 -->
        <el-card shadow="never" class="mb12" data-guide="detail-basic">
          <template #header><span class="card-head__title">基本信息</span></template>
          <el-descriptions :column="2" border size="small">
            <el-descriptions-item label="统一社会信用代码">{{ lead.credit_code || '—' }}</el-descriptions-item>
            <el-descriptions-item label="接待单号">{{ lead.reception_no || '—' }}</el-descriptions-item>
            <el-descriptions-item label="呼叫时间">{{ lead.call_time || '—' }}</el-descriptions-item>
            <el-descriptions-item label="订单号">{{ lead.order_no || '—' }}</el-descriptions-item>
            <el-descriptions-item label="客户档案">{{ lead.client_code || '未建档' }}</el-descriptions-item>
            <el-descriptions-item label="客户类型">{{ lead.customerTypeName || '—' }}</el-descriptions-item>
            <el-descriptions-item label="详细地址">{{ lead.area || '—' }}</el-descriptions-item>
            <el-descriptions-item label="意向度">{{ lead.intentLevelName || '—' }}</el-descriptions-item>
            <el-descriptions-item label="设备类型">{{ lead.device_type || '—' }}</el-descriptions-item>
            <el-descriptions-item label="客户规模">{{ lead.customer_scale || '—' }}</el-descriptions-item>
            <el-descriptions-item label="需求紧迫度">{{ lead.urgencyName || '—' }}</el-descriptions-item>
            <el-descriptions-item label="预计采购">{{ lead.expect_purchase_time || '—' }}</el-descriptions-item>
            <el-descriptions-item label="分配时间">{{ lead.assign_time || '—' }}</el-descriptions-item>
            <el-descriptions-item label="首跟时限">
              <span :class="lead.firstFollowOverdue ? 'overdue' : ''">{{ lead.first_follow_deadline || '—' }}</span>
            </el-descriptions-item>
            <el-descriptions-item label="首次跟进">{{ lead.first_follow_time || '—' }}</el-descriptions-item>
            <el-descriptions-item label="录入人">{{ lead.create_by_name }}</el-descriptions-item>
            <el-descriptions-item label="录入时间">{{ lead.createTime }}</el-descriptions-item>
            <el-descriptions-item label="客户需求" :span="2">{{ lead.demand_desc || '—' }}</el-descriptions-item>
            <el-descriptions-item v-if="lead.close_reason" label="关闭原因" :span="2">
              {{ lead.closeReasonName }}　<span class="muted">{{ lead.close_remark }}</span>
            </el-descriptions-item>
            <el-descriptions-item v-if="lead.remark" label="备注" :span="2">{{ lead.remark }}</el-descriptions-item>
          </el-descriptions>
        </el-card>

        <!-- 跟进时间线 -->
        <el-card shadow="never" class="mb12 lead-history" data-guide="detail-follow">
          <el-collapse :key="lead.leadId" class="lead-history__collapse">
            <el-collapse-item name="follow">
              <template #title><span class="card-head__title">跟进记录（{{ shownFollows.length }}）</span></template>
              <el-empty v-if="!follows.length" description="还没有跟进记录" :image-size="70" />
              <el-timeline v-else>
                <el-timeline-item
                  v-for="f in shownFollows"
                  :key="f.log_id"
                  :timestamp="f.followTime"
                  placement="top"
                  :type="isValidResult(f.followResult) ? 'success' : 'primary'"
                >
                  <div class="tl">
                    <div class="tl__head">
                      <b>{{ f.operatorName }}</b>
                      <el-tag size="small" effect="plain">{{ f.followMode }}</el-tag>
                      <el-tag size="small" :type="isValidResult(f.followResult) ? 'success' : 'info'" effect="plain">{{ f.followResult }}</el-tag>
                      <span v-if="f.durationMinutes" class="muted">{{ f.durationMinutes }} 分钟</span>
                    </div>
                    <div class="tl__body">{{ f.content }}</div>
                    <div v-if="f.customer_demand" class="tl__field"><span class="muted">客户需求：</span>{{ f.customer_demand }}</div>
                    <div v-if="f.nextPlan" class="tl__field"><span class="muted">下一步：</span>{{ f.nextPlan }}</div>
                    <div v-if="f.nextFollowTime" class="tl__field"><span class="muted">下次跟进：</span>{{ f.nextFollowTime }}</div>
                  </div>
                </el-timeline-item>
              </el-timeline>
            </el-collapse-item>
          </el-collapse>
        </el-card>
      </el-col>

      <el-col :xs="24" :lg="9">
        <!-- 分配链 -->
        <el-card shadow="never" class="mb12" data-guide="detail-assign">
          <template #header><span class="card-head__title">分配链</span></template>
          <el-empty v-if="!assignLogs.length" description="暂无分配记录" :image-size="60" />
          <el-timeline v-else>
            <el-timeline-item v-for="a in assignLogs" :key="a.log_id" :timestamp="a.op_time" placement="top" size="normal">
              <div class="tl__head">
                <el-tag size="small" effect="plain">{{ actionLabel[a.action] || a.action }}</el-tag>
                <span class="muted">{{ a.operatorName }}</span>
              </div>
              <div v-if="a.reason" class="muted">{{ a.reason }}</div>
            </el-timeline-item>
          </el-timeline>
        </el-card>

        <!-- 状态流转 -->
        <el-card shadow="never" class="mb12" data-guide="detail-status">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">状态流转</span>
            </div>
          </template>
          <el-empty v-if="!statusLogs.length" description="暂无流转记录" :image-size="60" />
          <el-timeline v-else>
            <el-timeline-item v-for="s in statusLogs" :key="s.log_id" :timestamp="s.op_time" placement="top">
              <div class="tl__head">
                <el-tag size="small" effect="plain">{{ actionLabel[s.action] || s.action }}</el-tag>
                <span class="muted">{{ s.operatorName }}</span>
              </div>
              <div class="muted">
                {{ s.from_status ? statusName(s.from_status) + ' → ' : '' }}{{ statusName(s.to_status) }}
                <span v-if="s.reason">｜{{ s.reason }}</span>
              </div>
            </el-timeline-item>
          </el-timeline>
        </el-card>

        <!-- 商机 -->
        <el-card shadow="never" class="mb12" data-guide="detail-opp">
          <template #header>
            <div class="card-head">
              <span class="card-head__title">商机</span>
            </div>
          </template>
          <template v-if="opportunity">
            <el-descriptions :column="1" border size="small">
              <el-descriptions-item label="商机编号">{{ opportunity.opp_no }}</el-descriptions-item>
              <el-descriptions-item label="商机名称">{{ opportunity.opp_name }}</el-descriptions-item>
              <el-descriptions-item label="阶段">{{ opportunity.stageName }}</el-descriptions-item>
              <el-descriptions-item label="状态">{{ opportunity.statusName }}</el-descriptions-item>
              <el-descriptions-item :label="opportunity.status === 'WIN' ? '签约金额' : '预计金额'">¥{{ ((opportunity.status === 'WIN' ? opportunity.contract_amount : opportunity.amount) || 0).toLocaleString() }}</el-descriptions-item>
              <el-descriptions-item v-if="opportunity.status === 'WIN' && opportunity.sign_date" label="签约日期">{{ opportunity.sign_date }}</el-descriptions-item>
            </el-descriptions>
            <el-button v-if="canViewOpp" class="mt8" size="small" @click="goOpp">查看商机</el-button>
          </template>
          <el-empty v-else description="未转商机" :image-size="60">

          </el-empty>
        </el-card>

        <!-- 客户 -->
        <el-card shadow="never" data-guide="detail-client">
          <template #header><span class="card-head__title">转客户结果</span></template>
          <template v-if="client">
            <el-descriptions :column="1" border size="small">
              <el-descriptions-item label="客户编号">{{ client.clientCode }}</el-descriptions-item>
              <el-descriptions-item label="客户名称">{{ client.clientName }}</el-descriptions-item>
              <el-descriptions-item label="商务承接人">{{ client.bizOwnerName }}</el-descriptions-item>
              <el-descriptions-item label="合作起始">{{ client.cooperationStart }}</el-descriptions-item>
            </el-descriptions>
          </template>
          <el-empty v-else description="未转正式客户" :image-size="60">

          </el-empty>
        </el-card>
      </el-col>
    </el-row>

    <!-- ============ 编辑资料 ============ -->
    <!-- 缺项线索在别处补不了（登记页只能新增），所以档案页必须是补全的入口。
         保存后若必填项已齐，mock 层会自动提交并进入待分配。 -->
    <el-dialog v-model="creditDlg.visible" title="补全统一社会信用代码" width="440px" append-to-body>
      <el-form label-width="120px" @submit.prevent>
        <el-form-item label="统一社会信用代码" required>
          <el-input v-model="creditDlg.value" placeholder="18 位统一社会信用代码" @keyup.enter="saveCreditCode" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="creditDlg.visible = false">取消</el-button>
        <el-button type="primary" :loading="creditDlg.loading" @click="saveCreditCode">保存</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="edit.visible" title="编辑资料" width="720px" append-to-body @opened="onEditOpened">
      <!-- 标签宽 132：最长的是「统一社会信用代码」，110 会把它折成两行 -->
      <el-form label-width="132px">
        <el-row :gutter="12">
          <el-col :span="12">
            <!-- 客户/公司名称选填（与登记页、后端 missingFields 同一口径）：留空即算缺项，进「待补全」 -->
            <el-form-item label="客户/公司名称">
              <el-input v-model="edit.customerName" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="联系人" required>
              <el-input v-model="edit.contactName" />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="联系方式" required>
              <div class="contact-row">
                <el-select v-model="edit.contactType" class="contact-row__type" @change="edit.contactValue = ''">
                  <el-option value="MOBILE" label="电话" />
                  <el-option value="EMAIL" label="邮箱" />
                  <el-option value="WECHAT" label="微信" />
                </el-select>
                <el-input v-model="edit.contactValue" class="contact-row__value" :placeholder="editContactPlaceholder" />
              </div>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="获取时间" required>
              <el-date-picker
                v-model="edit.acquisition_time"
                type="datetime"
                value-format="YYYY-MM-DD HH:mm:ss"
                style="width: 100%"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <!-- 商机阶段的信用代码是必填（查重依赖它），非商机阶段保持选填：
                 什么时候必填由后端 needCreditCode 决定，前端不自己定规则 -->
            <el-form-item label="统一社会信用代码" :required="needCreditCode">
              <el-input
                ref="creditInputRef"
                v-model="edit.credit_code"
                maxlength="18"
                placeholder="18 位，如 91440300MA5YYYYY3L"
                @input="edit.credit_code = String(edit.credit_code || '').toUpperCase()"
              />
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="来源渠道" required>
              <SourceCascader
                v-model="edit.sourcePath"
                :l1="enums.sourceL1"
                :l2="enums.sourceL2"
                :activities="activityList"
                placeholder="一级 → 二级 →（可选）关联活动"
              />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="所属行业" required>
              <el-select v-model="edit.industry" style="width: 100%">
                <el-option v-for="i in enums.industry || []" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="省 / 市" required>
              <div class="region-row">
                <el-select v-model="edit.province_code" placeholder="省" style="flex: 1" @change="edit.city_code = ''">
                  <el-option v-for="p in enums.regions || []" :key="p.value" :label="p.label" :value="p.value" />
                </el-select>
                <el-select v-model="edit.city_code" placeholder="市" clearable style="flex: 1">
                  <el-option v-for="c in editCityOptions" :key="c.value" :label="c.label" :value="c.value" />
                </el-select>
              </div>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="客户需求" required>
              <el-input v-model="edit.demand_desc" type="textarea" :rows="3" maxlength="500" show-word-limit />
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="客户类型">
              <el-select v-model="edit.customer_type" clearable placeholder="可选" style="width: 100%">
                <el-option v-for="c in enums.customerTypes || []" :key="c.value" :label="c.label" :value="c.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="12">
            <el-form-item label="意向度">
              <el-select v-model="edit.intent_level" clearable placeholder="可选" style="width: 100%">
                <el-option v-for="i in enums.intentLevels || []" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :span="24">
            <el-form-item label="备注">
              <el-input v-model="edit.remark" type="textarea" :rows="2" />
            </el-form-item>
          </el-col>

          <template v-if="lead.status === 'INCOMPLETE'">
            <el-col :span="12">
              <el-form-item label="补全责任人">
                <el-select v-model="edit.incomplete_owner_id" clearable style="width: 100%">
                  <el-option v-for="s in enums.staff || []" :key="s.userId" :label="s.name" :value="s.userId" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :span="12">
              <el-form-item label="补全时限">
                <el-date-picker
                  v-model="edit.incomplete_deadline"
                  type="date"
                  value-format="YYYY-MM-DD"
                  style="width: 100%"
                />
              </el-form-item>
            </el-col>
          </template>
        </el-row>
      </el-form>
      <div v-if="editMissing.length" class="edit-tip">保存后仍缺：{{ editMissing.join('、') }}</div>
      <template #footer>
        <el-button @click="edit.visible = false">取消</el-button>
        <el-button type="primary" :loading="edit.loading" @click="doEdit">保存</el-button>
      </template>
    </el-dialog>

    <!-- ============ 通用弹窗 ============ -->
    <el-dialog v-model="dlg.visible" :title="dlg.title" width="520px" append-to-body>
      <div class="dlg-target">{{ lead.leadCode }} · {{ lead.customerName || lead.contactName || '未命名线索' }}</div>
      <el-form label-width="100px">
        <!-- 分配 -->
        <template v-if="dlg.kind === 'ASSIGN'">
          <el-form-item label="接收人" required>
            <el-select v-model="dlg.owner_user_id" style="width: 100%" placeholder="选择销售">
              <el-option v-for="s in salesStaff" :key="s.userId" :label="`${s.name}（${s.dept} · ${s.region}）`" :value="s.userId" />
            </el-select>
          </el-form-item>
          <el-form-item label="分配说明">
            <el-input v-model="dlg.remark" type="textarea" :rows="2" />
          </el-form-item>
        </template>

        <!-- 转交 -->
        <template v-else-if="dlg.kind === 'TRANSFER'">
          <el-form-item label="转交给" required>
            <el-select v-model="dlg.to_user_id" style="width: 100%">
              <el-option v-for="s in salesStaff" :key="s.userId" :label="`${s.name}（${s.dept}）`" :value="s.userId" />
            </el-select>
          </el-form-item>
          <el-form-item label="转交原因">
            <el-input v-model="dlg.reason" type="textarea" :rows="2" />
          </el-form-item>
        </template>

        <!-- 退回 / 关闭 / 暂缓 / 重开 -->
        <template v-else-if="dlg.kind === 'REASON'">
          <el-form-item v-if="dlg.action !== 'REOPEN'" label="原因" required>
            <el-select v-model="dlg.close_reason" style="width: 100%" placeholder="请选择">
              <el-option v-for="r in enums.closeReason" :key="r.value" :label="r.label" :value="r.value" />
            </el-select>
          </el-form-item>
          <el-form-item :label="dlg.action === 'RETURN' ? '退回原因' : dlg.action === 'REOPEN' ? '重开原因' : '说明'" required>
            <el-input v-model="dlg.close_remark" type="textarea" :rows="3" />
          </el-form-item>
        </template>

        <!-- 派给销售助理 -->
        <template v-else-if="dlg.kind === 'DISPATCH'">
          <el-form-item label="销售助理" required>
            <el-select v-model="dlg.assistant_id" style="width: 100%" placeholder="选择助理">
              <el-option v-for="a in assistants" :key="a.userId" :label="`${a.name}（${a.region}）`" :value="a.userId" />
            </el-select>
          </el-form-item>
          <el-form-item label="派单说明">
            <el-input v-model="dlg.remark" type="textarea" :rows="2" placeholder="如：先电话确认预算与决策人" />
          </el-form-item>
        </template>

        <!-- 申请重新分配 -->
        <template v-else-if="dlg.kind === 'REASSIGN'">
          <el-form-item label="申请原因" required>
            <el-input v-model="dlg.remark" type="textarea" :rows="3" placeholder="如：客户在华东，本人负责华南区域" />
          </el-form-item>
        </template>

        <!-- 关联已有商机 -->
        <template v-else-if="dlg.kind === 'LINK_OPP'">
          <el-form-item label="选择商机" required>
            <el-select v-model="dlg.opp_id" style="width: 100%" filterable placeholder="选择进行中的商机">
              <el-option
                v-for="o in openOpps"
                :key="o.oppId"
                :label="`${o.opp_no} · ${o.opp_name}（${o.stageName || o.stage}｜${o.ownerName || '未分配'}）`"
                :value="o.oppId"
              />
            </el-select>
          </el-form-item>
        </template>

        <!-- 转商机 -->
        <template v-else-if="dlg.kind === 'CONVERT_OPP'">
          <el-form-item label="商机名称" required>
            <el-input v-model="dlg.opp_name" />
          </el-form-item>
          <el-form-item label="商机阶段" required>
            <el-select v-model="dlg.stage" style="width: 100%">
              <el-option v-for="s in normalStages" :key="s.value" :label="s.label" :value="s.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="预计金额">
            <el-input-number v-model="dlg.amount" :min="0" :step="10000" style="width: 100%" />
          </el-form-item>
          <el-form-item label="预计签约">
            <el-date-picker v-model="dlg.expect_sign_date" type="date" value-format="YYYY-MM-DD" style="width: 100%" />
          </el-form-item>
        </template>

        <!-- 转客户 -->
        <template v-else-if="dlg.kind === 'CONVERT_CLIENT'">
          <el-form-item label="商务承接人" required>
            <el-select v-model="dlg.bizOwnerId" style="width: 100%" placeholder="选择商务">
              <el-option v-for="s in bizStaff" :key="s.userId" :label="`${s.name}（${s.dept}）`" :value="s.userId" />
            </el-select>
          </el-form-item>
        </template>

        <!-- 合并 -->
        <template v-else-if="dlg.kind === 'MERGE'">
          <el-form-item label="合并到" required>
            <el-input v-model="dlg.targetId" placeholder="输入目标线索编号，如 9105" />
          </el-form-item>
        </template>

        <!-- 重启：原因必填，跟进记录可选 -->
        <template v-else-if="dlg.kind === 'RESTART'">
          <el-form-item label="重启原因" required>
            <el-input v-model="dlg.reason" type="textarea" :rows="2" placeholder="如：客户预算恢复，要求重新推进" />
          </el-form-item>
          <el-divider content-position="left">顺便记一条跟进（可选）</el-divider>
          <el-form-item label="跟进时间">
            <el-date-picker v-model="dlg.follow.followTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
          </el-form-item>
          <el-form-item label="跟进方式">
            <el-select v-model="dlg.follow.followMode" style="width: 100%">
              <el-option v-for="m in enums.followModes" :key="m.value" :label="m.label" :value="m.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="跟进结果">
            <el-select v-model="dlg.follow.followResult" style="width: 100%">
              <el-option v-for="m in enums.followResults" :key="m.value" :label="m.label" :value="m.value" />
            </el-select>
          </el-form-item>
          <el-form-item label="跟进内容">
            <el-input v-model="dlg.follow.content" type="textarea" :rows="3" />
          </el-form-item>
        </template>

        <!-- 写跟进 -->
        <template v-else-if="dlg.kind === 'FOLLOW'">
          <el-form-item label="跟进时间" required>
            <el-date-picker v-model="dlg.follow.followTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
          </el-form-item>
          <div class="two">
            <el-form-item label="跟进方式" required>
              <el-select v-model="dlg.follow.followMode" style="width: 100%">
                <el-option v-for="m in enums.followModes" :key="m.value" :label="m.label" :value="m.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="跟进结果" required>
              <el-select v-model="dlg.follow.followResult" style="width: 100%">
                <el-option v-for="m in enums.followResults" :key="m.value" :label="m.label" :value="m.value" />
              </el-select>
            </el-form-item>
          </div>
          <el-form-item label="沟通摘要" required>
            <el-input v-model="dlg.follow.content" type="textarea" :rows="3" placeholder="沟通要点、客户反馈、承诺事项" />
          </el-form-item>
          <el-form-item label="客户需求">
            <el-input v-model="dlg.follow.customer_demand" type="textarea" :rows="2" placeholder="客户具体要什么（与沟通摘要分开记，报表要用）" />
          </el-form-item>
          <div class="two">
            <el-form-item label="意向度">
              <el-select v-model="dlg.follow.intentLevel" clearable style="width: 100%">
                <el-option v-for="i in enums.intentLevels" :key="i.value" :label="i.label" :value="i.value" />
              </el-select>
            </el-form-item>
            <el-form-item label="下次跟进">
              <el-date-picker v-model="dlg.follow.nextFollowTime" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width: 100%" />
            </el-form-item>
          </div>
          <el-form-item label="下一步计划">
            <el-input v-model="dlg.follow.nextPlan" />
          </el-form-item>
        </template>

        <!-- 补全后提交 -->
        <template v-else>
          <el-form-item label="意见">
            <el-input v-model="dlg.remark" type="textarea" :rows="3" :placeholder="dlg.action === 'RETURN' ? '退回原因要写清楚，销售会按它改' : '可选'" />
          </el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="dlg.visible = false">取消</el-button>
        <el-button type="primary" :loading="dlg.loading" @click="submitDlg">确定</el-button>
      </template>
    </el-dialog>
  </div>

  <el-empty v-else :description="loadError || '线索不存在或已删除'" />
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Back } from '@element-plus/icons-vue'
import Mock from '@/mock'
import { canCap, canEditLead, canEditLeadCredit, canModule } from '@/permissions'
import SourceCascader from './components/SourceCascader.vue'
import LeadNameCell from './components/LeadNameCell.vue'
import { VALID_OPPORTUNITY_RESULTS } from '@/mock/constants.js'

const route = useRoute()
const router = useRouter()

const enums = ref({ closeReason: [], oppFlag: [], followModes: [], followResults: [], intentLevels: [], oppStage: [], actionLabel: {}, staff: [] })
const leadId = ref(Number(route.params.id))
const lead = ref(null)
const follows = ref([])
const assignLogs = ref([])
const statusLogs = ref([])
const opportunity = ref(null)
const client = ref(null)
const me = ref({})
const loadError = ref('')
/* 市场部能看到成交结果，但没有商机模块权限，隐藏必然 403 的跳转按钮 */
const canViewOpp = computed(() => canModule((me.value || {}).role, 'opportunity'))

const salesStaff = computed(() => (enums.value.staff || []).filter((s) => ['SALES', 'SALES_DIRECTOR', 'ASSISTANT'].includes(s.role)))
const bizStaff = computed(() => (enums.value.staff || []).filter((s) => s.role === 'BIZ_MANAGER' || s.role === 'SALES_DIRECTOR'))
const assistants = computed(() => (enums.value.staff || []).filter((s) => s.role === 'ASSISTANT'))
const openOpps = ref([])
const normalStages = computed(() => (enums.value.oppStage || []).filter((s) => s.value !== 'LOSE'))
/* 动作 × 额外能力键：有些动作「状态允许 + 角色允许」还不够，业务上还要一道能力键。
   现状只有一条：转客户 —— 它本质是「商机赢单之后」的动作，与 opportunity.win 同一条链
   （后端 convertToClient 已经加了同一道门，这里只是不让人点了才知道）。
   ★ 只做减法（把动作从动作集里去掉），不新增动作；线索的状态机仍归后端。 */
const ACTION_CAPS = { CONVERT_CLIENT: 'opportunity.win' }
const act = computed(() => {
  const raw = (lead.value && lead.value.actions) || {}
  const out = { ...raw }
  Object.keys(ACTION_CAPS).forEach((code) => {
    if (out[code] && !canCap(me.value.role, ACTION_CAPS[code])) out[code] = false
  })
  return out
})
const actionLabel = computed(() => enums.value.actionLabel || {})
const isMarketRole = computed(() => String(me.value.role || '').indexOf('MARKET_') === 0)
const canEditLeadRow = computed(() => canEditLead(me.value.role, lead.value, me.value.userId, enums.value.staff))
const canEditCreditRow = computed(() => canEditLeadCredit(me.value.role, lead.value, me.value.userId))
const activityList = ref([])
/* 商机阶段缺信用代码：后端在 decorateLead 里算好（flag=1 且无信用代码），
   前端只负责提示与必填标记，不自己判「算不算商机阶段」 */
const needCreditCode = computed(() => !!(lead.value && lead.value.needCreditCode === true))
const creditInputRef = ref(null)
const focusCredit = ref(false)
const creditDlg = reactive({ visible: false, value: '', loading: false })

/** 市场身份只看最新一条；其他角色看全部 */
const shownFollows = computed(() => (isMarketRole.value ? follows.value.slice(0, 1) : follows.value))
const isValidResult = (value) => VALID_OPPORTUNITY_RESULTS.includes(value)

function statusName(s) {
  const hit = (enums.value.leadStatus || []).find((x) => x.value === s)
  return hit ? hit.label : s
}
function oppJudgeName(v) {
  const hit = (enums.value.oppFlag || []).find((x) => Number(x.value) === Number(v))
  return hit ? hit.label : ''
}


/* ---------------- 动作区：状态驱动，不铺灰按钮 ---------------- */

/* 动作分组：顺着一笔线索的生命周期排，用户找动作时先想「我要干什么」再想「叫什么」 */
const ACTION_GROUPS = [
  /* 审核环节已删除（V1 反馈第 1 条）：分组名从「审核与去重」改为「资料与去重」，
     key 也改掉，避免后来人以为这个分组还挂着一套审核流程 */
  { key: 'data', label: '资料与去重', items: ['SUBMIT_REVIEW', 'MERGE'] },
  { key: 'assign', label: '分配与流转', items: ['ASSIGN', 'ACCEPT', 'RETURN', 'DISPATCH_ASSISTANT', 'TRANSFER', 'REQUEST_REASSIGN'] },
  { key: 'follow', label: '跟进', items: ['FOLLOW', 'HOLD', 'RESTART'] },
  { key: 'biz', label: '商机与客户', items: ['CONVERT_OPP', 'LINK_OPP', 'CONVERT_CLIENT'] },
  { key: 'close', label: '关闭与重开', items: ['CLOSE', 'REOPEN'] },
]

/* 每个状态只有一个「该做的事」：把最高频动作提到主按钮，其余进下拉 */
const PRIMARY_BY_STATUS = {
  INCOMPLETE: 'SUBMIT_REVIEW',
  PENDING_ASSIGN: 'ASSIGN',
  PENDING_ACCEPT: 'ACCEPT',
  FOLLOWING: 'FOLLOW',
  ON_HOLD: 'RESTART',
  CONVERTED: 'CONVERT_CLIENT',
  COMPLETED: 'CONVERT_CLIENT',
  INVALID_CLOSED: 'REOPEN',
}

/* 状态后面跟一句话，说明「下一步卡在谁那里」，减少「我该点哪个」的犹豫 */
const NEXT_HINT = {
  INCOMPLETE: '缺必填项，点「编辑资料」补齐后自动提交，进入待分配',
  PENDING_ASSIGN: '待销售负责人按区域 / 行业派给销售',
  PENDING_ACCEPT: '已派出，待销售接收后开始跟进',
  FOLLOWING: '记录跟进；结果选「有意向」「已报价」或「已签约意向」后自动成为有效商机，可转商机',
  ON_HOLD: '暂缓中，到期或客户恢复后重启跟进',
  CONVERTED: '已转商机，在商机里推进阶段',
  COMPLETED: '商机赢单，可转正式客户',
  INVALID_CLOSED: '已关闭，如需继续请重开',
}

/* 级联值 = [分组 key, 动作码]；执行完清成空数组，保证下次打开是干净状态 */
const moreAction = ref([])

/** 当前状态最该做的那件事；没有首选时退化为分组里第一个可用的动作 */
const primaryAction = computed(() => {
  const st = lead.value ? lead.value.status : ''
  /* 缺项线索的第一动作是补资料，不是提交（提交必然被拦） */
  if (st === 'INCOMPLETE' && canEditLeadRow.value) return 'EDIT'
  const prefer = PRIMARY_BY_STATUS[st]
  if (prefer && act.value[prefer]) return prefer
  /* 待分配没有分配权时，不要把「合并」这类低频/破坏性动作顶成主按钮；
     让 合并/关闭 留在「更多操作」，编辑资料仍单独显示。 */
  if (st === 'PENDING_ASSIGN' && !act.value.ASSIGN) return ''
  for (let i = 0; i < ACTION_GROUPS.length; i += 1) {
    const hit = ACTION_GROUPS[i].items.find((a) => act.value[a])
    if (hit) return hit
  }
  return ''
})

/** 可转商机时，把关键里程碑从「更多」里提出来；仍留在面板会造成重复入口 */
const quickConvert = computed(() => !!act.value.CONVERT_OPP && primaryAction.value !== 'CONVERT_OPP')

/** 面板里只放「可执行且不是主操作」的动作，空分组整组不显示 */
const moreGroups = computed(() => {
  const p = primaryAction.value
  return ACTION_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    items: g.items.filter((a) => act.value[a] && a !== p && !(a === 'CONVERT_OPP' && quickConvert.value)),
  })).filter((g) => g.items.length)
})

/* 分组 → 级联 options：分组节点只负责展开，cascader 默认只能选到叶子 */
const moreOptions = computed(() =>
  moreGroups.value.map((g) => ({
    value: g.key,
    label: g.label,
    children: g.items.map((a) => ({ value: a, label: actionLabel.value[a] || a })),
  }))
)

/* 点开而不是 hover 展开：hover 在触控板/平板上停不住，手一移就换组，选不中 */
const moreProps = { expandTrigger: 'click' }

const nextHint = computed(() => {
  const h = NEXT_HINT[(lead.value && lead.value.status) || ''] || ''
  /* 一个可执行动作都没有时，「下一步该做什么」这句话会指向一个本角色没有的按钮
     （例：商务看已赢单的线索，提示「可转正式客户」，但转客户已被 opportunity.win 收掉） */
  const hasAnyAction = primaryAction.value !== '' || moreGroups.value.length > 0
  return hasAnyAction ? h : ''
})

/* 统一分发：主按钮、级联面板走同一条路径，避免两处维护。
   入参可能是动作码（主按钮），也可能是 [分组, 动作] 路径（级联面板）。 */
function runAction(a) {
  const code = Array.isArray(a) ? a[a.length - 1] : a
  moreAction.value = []
  if (!code) return
  if (code === 'EDIT') return openEdit()
  switch (code) {
    case 'MERGE': return openMerge()
    case 'ASSIGN': return openAssign()
    case 'ACCEPT': return doAccept()
    case 'DISPATCH_ASSISTANT': return openDispatch()
    case 'TRANSFER': return openTransfer()
    case 'REQUEST_REASSIGN': return openReassign()
    case 'FOLLOW': return openFollow()
    case 'RESTART': return openRestart()
    case 'CONVERT_OPP': return openConvertOpp()
    case 'LINK_OPP': return openLinkOpp()
    case 'CONVERT_CLIENT': return openConvertClient()
    case 'RETURN':
    case 'HOLD':
    case 'CLOSE':
    case 'REOPEN':
      return openReason(code)
    default:
      return openSimple(code)
  }
}

const dlg = reactive({
  visible: false, kind: '', title: '', action: '', loading: false,
  owner_user_id: null, to_user_id: null, remark: '',
  close_reason: '', close_remark: '',
  opp_name: '', stage: 'NEED', amount: 0, expect_sign_date: '',
  bizOwnerId: null, targetId: '', assistant_id: null, opp_id: null, reason: '',
  follow: {},
})

/* 三种有效跟进结果自动形成有效商机，不再单独采集商机判断。 */
function emptyFollow() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  const t = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:00`
  return {
    followTime: t, followMode: '电话', followResult: '有效沟通',
    content: '', customer_demand: '',
    intentLevel: null, nextFollowTime: '', nextPlan: '', durationMinutes: 0,
    contactName: '', contactMobile: '',
  }
}

function resetDlg(kind, title, action) {
  dlg.kind = kind
  dlg.title = title
  dlg.action = action || ''
  dlg.owner_user_id = null
  dlg.to_user_id = null
  dlg.remark = ''
  dlg.close_reason = ''
  dlg.close_remark = ''
  dlg.opp_name = lead.value ? `${lead.value.customerName} 维保` : ''
  dlg.stage = 'NEED'
  dlg.amount = 0
  dlg.expect_sign_date = ''
  dlg.bizOwnerId = null
  dlg.targetId = ''
  dlg.reason = ''
  dlg.follow = emptyFollow()
  dlg.visible = true
}

function openSimple(action) {
  resetDlg('SIMPLE', actionLabel.value[action] || action, action)
}
function openAssign() {
  resetDlg('ASSIGN', '分配线索')
}
function openTransfer() {
  resetDlg('TRANSFER', '转交线索')
}
function openReason(action) {
  const titles = { RETURN: '退回线索', HOLD: '暂缓跟进', CLOSE: '关闭线索', REOPEN: '重开线索' }
  resetDlg('REASON', titles[action] || action, action)
}
function openDispatch() {
  resetDlg('DISPATCH', '派给销售助理')
  dlg.assistant_id = null
}
function openReassign() {
  resetDlg('REASSIGN', '申请重新分配')
}
function openLinkOpp() {
  resetDlg('LINK_OPP', '关联已有商机')
  dlg.opp_id = null
  openOpps.value = (Mock.listOpportunities({ status: 'OPEN', pageSize: 200 }).rows || []).filter(
    (o) => !o.lead_id || Number(o.lead_id) === Number(leadId.value)
  )
}
function openConvertOpp() {
  resetDlg('CONVERT_OPP', '转商机')
}
function openConvertClient() {
  resetDlg('CONVERT_CLIENT', '转正式客户')
}
function openMerge() {
  resetDlg('MERGE', '合并到已有线索')
}
function openRestart() {
  resetDlg('RESTART', '重启跟进（需同时记录这次跟进）')
}
function openFollow() {
  resetDlg('FOLLOW', '写跟进')
  dlg.follow.contactName = lead.value.contactName
  dlg.follow.contactMobile = lead.value.contactMobile
}

/* ---------------- 编辑资料 ---------------- */
const edit = reactive({
  visible: false, loading: false,
  customerName: '', contactName: '', contactType: 'MOBILE', contactValue: '',
  credit_code: '',
  acquisition_time: '', sourcePath: [], industry: '', province_code: '', city_code: '',
  demand_desc: '', customer_type: '', intent_level: null, remark: '',
  incomplete_owner_id: null, incomplete_deadline: '',
})

const editCityOptions = computed(() => {
  const p = (enums.value.regions || []).find((x) => x.value === edit.province_code)
  return p ? p.children : []
})

const editContactPlaceholder = computed(() => ({
  MOBILE: '11 位手机号', EMAIL: 'name@company.com', WECHAT: '微信号',
}[edit.contactType] || ''))

/* 与 mock 层 missingFields 同一套口径，只用于保存前提示（客户/公司名称不在其中：后端已改为选填） */
const editMissing = computed(() => {
  const m = []
  if (!String(edit.contactName || '').trim()) m.push('联系人')
  if (!String(edit.contactValue || '').trim()) m.push('联系方式')
  if (!edit.sourcePath[0] || edit.sourcePath[0] === 'UNKNOWN') m.push('来源渠道')
  if (!String(edit.acquisition_time || '').trim()) m.push('获取时间')
  if (!edit.industry) m.push('所属行业')
  if (!edit.province_code) m.push('所在区域')
  if (!String(edit.demand_desc || '').trim()) m.push('需求描述')
  return m
})

/* 提示条上的「去补全」：打开编辑资料并聚焦信用代码。
   聚焦放在 dialog 的 opened 钩子里 —— 弹窗还有过渡动画，立刻就 focus
   会落在尚未可见的输入框上，光标不出现，用户以为没生效。 */
function goCreditCode() {
  if (!canEditLeadRow.value) return ElMessage.warning('无权编辑该线索，请联系录入人补全')
  focusCredit.value = true
  openEdit()
}

function openCreditCode() {
  if (!canEditCreditRow.value) return ElMessage.warning('无权补全该线索的信用代码')
  creditDlg.value = lead.value.credit_code || ''
  creditDlg.loading = false
  creditDlg.visible = true
}

function saveCreditCode() {
  const value = String(creditDlg.value || '').trim()
  if (!value) return ElMessage.warning('请填写统一社会信用代码')
  creditDlg.loading = true
  const r = Mock.saveLead({ leadId: leadId.value, credit_code: value, from_status: lead.value.status })
  creditDlg.loading = false
  if (r.code !== 200) return ElMessage.warning(r.msg)
  creditDlg.visible = false
  ElMessage.success('信用代码已补全')
  reload()
}

function onEditOpened() {
  if (!focusCredit.value) return
  focusCredit.value = false
  const input = creditInputRef.value
  if (input && input.focus) input.focus()
}

function openEdit() {
  const l = lead.value
  if (!l) return
  edit.customerName = l.customerName || ''
  edit.contactName = l.contactName || ''
  /* 三个联系方式字段里回填有值的那个，避免把手机号显示成空 */
  edit.contactType = l.wechatId ? 'WECHAT' : l.contactEmail ? 'EMAIL' : 'MOBILE'
  edit.contactValue = l.wechatId || l.contactEmail || l.contactMobile || ''
  edit.credit_code = l.credit_code || ''
  edit.acquisition_time = l.acquisition_time || ''
  edit.sourcePath = [l.source_l1, l.source_l2, l.activity_id ? 'ACT:' + l.activity_id : ''].filter(Boolean)
  edit.industry = l.industry || ''
  edit.province_code = l.province_code || ''
  edit.city_code = l.city_code || ''
  edit.demand_desc = l.demand_desc || ''
  edit.customer_type = l.customer_type || ''
  edit.intent_level = l.intent_level || null
  edit.remark = l.remark || ''
  edit.incomplete_owner_id = l.incomplete_owner_id || null
  edit.incomplete_deadline = l.incomplete_deadline || ''
  edit.visible = true
}

function doEdit() {
  /* 商机阶段信用代码必填：后端也会拦，但前端先拦一次，
     省掉「填完整张表、点保存、才被告知少一个字段」的往返 */
  if (needCreditCode.value && !String(edit.credit_code || '').trim()) {
    ElMessage.warning('已进入商机阶段，请补全统一社会信用代码后再保存')
    const input = creditInputRef.value
    if (input && input.focus) input.focus()
    return
  }
  /* 来源那一级只存字典码，活动靠 ACT: 前缀单独取，跟登记页同一套约定 */
  const actIdx = edit.sourcePath.findIndex((x) => String(x).indexOf('ACT:') === 0)
  const codes = actIdx >= 0 ? edit.sourcePath.slice(0, actIdx) : edit.sourcePath
  const actId = actIdx >= 0 ? Number(String(edit.sourcePath[actIdx]).slice(4)) : null
  const v = String(edit.contactValue || '').trim()
  edit.loading = true
  const r = Mock.saveLead({
    leadId: leadId.value,
    from_status: lead.value.status,
    customerName: edit.customerName,
    contactName: edit.contactName,
    credit_code: String(edit.credit_code || '').trim(),
    contactMobile: edit.contactType === 'MOBILE' ? v : '',
    contactEmail: edit.contactType === 'EMAIL' ? v : '',
    wechatId: edit.contactType === 'WECHAT' ? v : '',
    acquisition_time: edit.acquisition_time,
    source_l1: codes[0] || '',
    source_l2: codes[1] || '',
    activity_id: actId,
    industry: edit.industry,
    province_code: edit.province_code,
    city_code: edit.city_code,
    demand_desc: edit.demand_desc,
    customer_type: edit.customer_type,
    intent_level: edit.intent_level,
    remark: edit.remark,
    incomplete_owner_id: edit.incomplete_owner_id,
    incomplete_deadline: edit.incomplete_deadline,
  })
  edit.loading = false
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  edit.visible = false
  reload()
}

function doAccept() {
  const r = Mock.acceptLead(leadId.value, { from_status: lead.value.status })
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  reload()
}

function submitDlg() {
  const status = lead.value.status
  let r = null
  dlg.loading = true
  switch (dlg.kind) {
    case 'ASSIGN':
      r = Mock.assignLead(leadId.value, { from_status: status, owner_user_id: dlg.owner_user_id, remark: dlg.remark })
      break
    case 'TRANSFER':
      r = Mock.transferLead([leadId.value], { to_user_id: dlg.to_user_id, reason: dlg.remark })
      break
    case 'REASON':
      if (dlg.action === 'RETURN') r = Mock.returnLead(leadId.value, { from_status: status, reason: dlg.close_remark })
      if (dlg.action === 'HOLD') r = Mock.holdLead(leadId.value, { from_status: status, close_reason: dlg.close_reason, close_remark: dlg.close_remark })
      if (dlg.action === 'CLOSE') r = Mock.closeLead(leadId.value, { from_status: status, close_reason: dlg.close_reason, close_remark: dlg.close_remark })
      if (dlg.action === 'REOPEN') r = Mock.reopenLead(leadId.value, { from_status: status, reason: dlg.close_remark })
      break
    case 'DISPATCH':
      r = Mock.dispatchAssistant(leadId.value, { from_status: status, assistant_id: dlg.assistant_id, remark: dlg.remark })
      break
    case 'REASSIGN':
      r = Mock.requestReassign(leadId.value, { from_status: status, reason: dlg.remark })
      break
    case 'LINK_OPP':
      r = Mock.linkOpportunity(leadId.value, { from_status: status, opp_id: dlg.opp_id })
      break
    case 'CONVERT_OPP':
      r = Mock.convertToOpportunity(leadId.value, {
        from_status: status, opp_name: dlg.opp_name, stage: dlg.stage,
        amount: dlg.amount, expect_sign_date: dlg.expect_sign_date,
      })
      break
    case 'CONVERT_CLIENT':
      r = Mock.convertToClient(leadId.value, { from_status: status, bizOwnerId: dlg.bizOwnerId })
      break
    case 'MERGE':
      r = Mock.mergeLead(leadId.value, dlg.targetId, { from_status: status })
      break
    case 'RESTART':
      r = Mock.restartLead(leadId.value, {
        from_status: status,
        reason: dlg.reason,
        follow: dlg.follow && dlg.follow.followTime && String(dlg.follow.content || '').trim() ? dlg.follow : null,
      })
      break
    case 'FOLLOW':
      r = Mock.saveFollow({ ...dlg.follow, subjectId: leadId.value, subjectType: 1 })
      break
    default:
      if (dlg.action === 'SUBMIT_REVIEW') r = Mock.submitLeadReview(leadId.value, { from_status: status, remark: dlg.remark })
  }
  dlg.loading = false
  if (!r) return ElMessage.warning('未识别的操作')
  if (r.code !== 200) return ElMessage.warning(r.msg)
  ElMessage.success(r.msg)
  dlg.visible = false
  if(dlg.kind==='CONVERT_OPP'&&r.data?.oppId){router.push({path:'/opportunity/'+r.data.oppId,query:{edit:'1'}});return}
  reload()
}

function reload() {
  const r = Mock.getLead(leadId.value)
  if (r.code !== 200) {
    loadError.value = r.msg || '线索不存在或已删除'
    lead.value = null
    return
  }
  loadError.value = ''
  lead.value = r.data.lead
  follows.value = r.data.follows
  assignLogs.value = r.data.assignLogs
  statusLogs.value = r.data.statusLogs
  opportunity.value = r.data.opportunity
  client.value = r.data.client
}

function goList() {
  router.push('/lead')
}
function goOpp() {
  router.push({ name: 'opp-detail', params: { id: opportunity.value.oppId } })
}

onMounted(() => {
  enums.value = Mock.enums().data
  me.value = Mock.crmMe().data
  activityList.value = Mock.listActivities({ pageSize: 100 }).rows
  reload()
})
</script>

<style scoped>
/* 信用代码缺项提示条：浅黄底 + 左侧徽标，比整块 red 更「提醒而不告警」 */
.credit-tip {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 14px;
  padding: 10px 14px;
  border: 1px solid var(--c-warn-line);
  border-radius: var(--c-radius-sm);
  background: var(--c-warn-50);
  color: var(--c-warn-text);
  font-size: 13px;
  line-height: 18px;
}
.credit-tip__badge {
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--c-warn);
  /* 主题里没有单独的白，--c-card 就是纯白 */
  color: var(--c-card);
  font-size: 12px;
  font-weight: 700;
  line-height: 18px;
  text-align: center;
}
.credit-tip__text {
  flex: 1;
  min-width: 0;
}
.credit-tip__who {
  font-size: 12px;
  color: var(--c-muted);
}
/* 联系方式：类型下拉固定宽度，输入框吃掉剩余空间（与登记页同一套） */
.contact-row {
  display: flex;
  gap: 8px;
  width: 100%;
}
.contact-row__type {
  flex: 0 0 88px;
  width: 88px;
}
.contact-row__value {
  flex: 1;
  min-width: 0;
}
.region-row {
  display: flex;
  gap: 6px;
  width: 100%;
}
.edit-tip {
  margin-top: 4px;
  padding: 8px 10px;
  border-radius: 6px;
  background: #fdf6ec;
  color: #e6a23c;
  font-size: 12px;
  line-height: 18px;
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}
.head__left {
  display: flex;
  align-items: center;
  gap: 10px;
}
.code {
  font-family: monospace;
  color: #909399;
}
.name {
  font-size: 16px;
  font-weight: 600;
}
.lead-profile {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px 24px;
  margin: 12px 0 0;
  padding: 12px 14px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: var(--c-radius-xs);
}
.lead-profile dd {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
}
.lead-profile__contact {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 12px;
}
@media (max-width: 900px) {
  .lead-profile { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 600px) {
  .lead-profile { grid-template-columns: minmax(0, 1fr); }
}
.lead-progress {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 36px;
  margin: 12px 0 0;
  padding: 12px 14px;
  border-radius: var(--c-radius-xs);
  background: var(--el-fill-color-light);
}
.lead-profile dt,
.lead-progress dt {
  color: var(--c-muted);
  font-size: 12px;
}
.lead-progress dd {
  margin: 4px 0 0;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
.actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.more-select {
  width: 132px;
}
.next-hint {
  margin-left: 4px;
  font-size: 12px;
  color: #909399;
}
.actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.hint {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed #ebeef5;
}
.tl__head {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}
.tl__body {
  font-size: 13px;
  color: #303133;
  line-height: 1.7;
}
.tl__field {
  font-size: 12px;
  color: #606266;
  margin-top: 2px;
}
.lead-history :deep(.el-card__body) {
  padding-block: 0;
}
.lead-history__collapse {
  --el-collapse-border-color: transparent;
}
.lead-history__collapse :deep(.el-collapse-item__content) {
  padding: 12px 0;
}
.two {
  display: flex;
  gap: 12px;
}
.two :deep(.el-form-item) {
  flex: 1;
}
.mt8 {
  margin-top: 8px;
}
.dlg-target {
  margin: -4px 0 14px;
  padding: 7px 10px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
  font-size: 13px;
}
.overdue {
  color: #f56c6c;
}
</style>
