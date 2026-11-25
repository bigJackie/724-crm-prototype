import assert from 'node:assert/strict'

const storage = new Map()
globalThis.window = {
  localStorage: {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  },
}
const { default: Mock } = await import('../src/mock/index.js')
const { setCurrentUserId: as } = await import('../src/mock/engine.js')
const ok = result => {
  assert.equal(result.code, 200, result.msg)
  return result.data
}
const get = ref => ok(Mock.getQuote(ref))
const snapshot = () => storage.get('crm-mock:v' + Mock.storageVersion + ':crm')
const blocked = action => {
  const before = snapshot()
  const result = action()
  assert.notEqual(result.code, 200)
  assert.equal(snapshot(), before)
  return result
}

as(1009)
const company = ok(Mock.opportunityPipelineEnums()).companies[0]
const customer = Mock.listCustomers({ pageSize: 100 }).rows.find(row => row.customerCode === 'XN-A')
const code = 'AXNV-H-SXMS-0001'
const reviewer = Mock.listStaff().find(person => person.role === 'BUSINESS_CONTROL')
function createDraft(name, options = {}) {
  const maintenance = options.quoteType === 'MAINT'
  const opp = ok(Mock.saveOpportunity({
    opp_name: name, customer_code: customer.customerCode, customer_name: customer.customerName,
    service_company_id: company.id, project_type: maintenance ? '维保' : '维修',
    customer_category: 'NEW_LOGO', owner_user_id: 1005,
    ...(options.businessOwnerId ? { business_owner_id: options.businessOwnerId } : {}),
    project_source: '自主挖掘', expected_month: '2026-12', expected_week: '第三周',
    tax_rate_bp: 600, expected_amount: 10000, products: [{ model: 'H100', quantity: 1 }],
  })).opp
  return ok(Mock.saveQuote({
    opportunityId: opp.oppId, quoteOwnerId: 1005, quoteType: options.quoteType || 'REPAIR',
    lines: [maintenance
      ? { lineType: 'MAINT_SERVICE', modelCode: 'H100', quantity: 1, levelCode: 'STANDARD', serviceYears: 1 }
      : { lineType: 'REPAIR_ITEM', modelCode: 'H100', quantity: 1, repairCode: options.code || code,
          coefficient: options.coefficient || 100, discountReason: options.coefficient ? '客户议价' : '' }],
  }))
}
function submit(ref) {
  return ok(Mock.submitQuoteApproval(ref, { rowVersion: get(ref).rowVersion }))
}
function review(ref, action, reason) {
  return ok(Mock.updateQuoteApproval(ref, { rowVersion: get(ref).rowVersion, action, reason, ...(action==='escalate' ? {assigneeId:1004} : {}) }))
}

const { revisionRef: ref } = createDraft('成本及直接审批')
as(1005)
assert.equal(get(ref).internalMargin, undefined)
assert.equal(Mock.listRepairQuoteCosts().code, Mock.listRepairCodes().code)
assert.equal(Mock.listRepairCodes({ includeCost: true }).rows.find(row => row.repair_code === code).cost.unitCostFen, 600000)
blocked(() => Mock.issueQuote(ref))
blocked(() => Mock.issueEditedQuote({ ...get(ref), quoteNo: ref }))
const submitted = submit(ref)
assert.equal(submitted.approval.status, 'REVIEW')
assert.equal(submitted.approval.firstReviewerRole, '经管')
assert.equal(submitted.approval.assigneeName, reviewer.name)
as(1007)
assert.equal(Mock.listQuoteApprovals().total, 0)
assert.equal(blocked(() => Mock.updateQuoteApproval(ref, { rowVersion: submitted.rowVersion, action: 'approve' })).code, 403)
as(1005)
assert.equal(submitted.internalMargin, undefined)
blocked(() => Mock.saveQuote({ ...get(ref), quoteNo: ref, contactName: '并发修改' }))
blocked(() => Mock.updateQuoteApproval(ref, { rowVersion: submitted.rowVersion, action: 'approve' }))
as(reviewer.userId)
assert.equal(Mock.getOpportunity(submitted.opportunityId).code, 403)
assert.equal(Mock.listRepairQuoteCosts().code, 403)
assert.equal(blocked(() => Mock.issueQuote(ref)).code, 403)
assert.ok(Mock.listQuotes({ quoteNo: submitted.quoteNo }).rows.some(row => row.revisionRef === ref))
const reviewing = get(ref)
assert.equal(reviewing.approval.canWithdraw, false)
blocked(() => Mock.updateQuoteApproval(ref, { rowVersion: reviewing.rowVersion, action: 'withdraw' }))
assert.equal(reviewing.internalMargin.totalCostFen, 600000)
assert.equal(reviewing.internalMargin.grossProfitFen, reviewing.amountExclTaxFen - 600000)
assert.equal(reviewing.internalMargin.grossMargin, reviewing.internalMargin.grossProfitFen / reviewing.amountExclTaxFen)
assert.equal(review(ref, 'return', '请核实联系人').approval.status, 'RETURNED')
as(1005)
assert.equal(get(ref).approval.events.at(-1).reason, '请核实联系人')
ok(Mock.saveQuote({ ...get(ref), quoteNo: ref, contactName: '确认联系人' }))
submit(ref)
as(reviewer.userId)
review(ref, 'approve')
as(1005)
const unchanged = ok(Mock.saveQuote({ ...get(ref), quoteNo: ref }))
assert.equal(unchanged.approval.status, 'APPROVED')
const previousVersion = unchanged.rowVersion
ok(Mock.saveQuote({ ...get(ref), quoteNo: ref, contactName: '改动后重审' }))
assert.equal(get(ref).approval.status, 'STALE')
blocked(() => Mock.issueQuote(ref, { rowVersion: previousVersion }))
submit(ref)
as(reviewer.userId)
review(ref, 'approve')
as(1007)
const cost = Mock.listRepairQuoteCosts().rows.find(row => row.repairCode === code)
assert.equal(blocked(() => Mock.saveRepairQuoteCost({ repairCode: code, unitCostFen: 620000, version: cost.version })).code, 403)
as(1004)
assert.match(blocked(() => Mock.saveRepairQuoteCost({ repairCode: code, unitCostFen: 620000, version: cost.version })).msg, /请先停用/)
ok(Mock.setRepairCodeStatus({ repairCode: code, status: 'DISABLED', reason: '核对维修成本' }))
ok(Mock.saveRepairQuoteCost({ repairCode: code, unitCostFen: 620000, version: cost.version }))
blocked(() => Mock.saveRepairQuoteCost({ repairCode: code, unitCostFen: 630000, version: cost.version }))
assert.equal(Mock.listRepairCodes().rows.find(row => row.repair_code === code).status, 'DISABLED')
ok(Mock.setRepairCodeStatus({ repairCode: code, status: 'ENABLED' }))
as(1005)
assert.equal(get(ref).approval.status, 'STALE')
blocked(() => Mock.issueQuote(ref))
submit(ref)
as(reviewer.userId)
review(ref, 'approve')
as(1005)
ok(Mock.issueQuote(ref, { rowVersion: get(ref).rowVersion }))
const issued = get(ref)
const v2 = ok(Mock.createQuoteRevision(ref, { reason: '改价重报', rowVersion: issued.rowVersion }))
assert.equal(v2.approval.status, 'UNSUBMITTED')
blocked(() => Mock.issueQuote(v2.revisionRef))
as(1009)
assert.equal(get(ref).approval.status, 'APPROVED')
assert.equal(get(ref).internalMargin.totalCostFen, 620000)
console.log('PASS 送审前拦截、权限、退回重提、编辑与成本失效、发出及历史留痕')

const low = createDraft('低毛利加签', { coefficient: 85 }).revisionRef
as(1005)
submit(low)
as(reviewer.userId)
blocked(() => Mock.updateQuoteApproval(low, { rowVersion: get(low).rowVersion, action: 'approve' }))
assert.equal(review(low, 'escalate').approval.status, 'ESCALATED')
as(1004)
review(low, 'approve')
as(1005)
ok(Mock.issueQuote(low, { rowVersion: get(low).rowVersion }))
console.log('PASS 低毛利需加签，指定审批人加签后发出')

as(1009)
const existing = new Set(Mock.listRepairQuoteCosts().rows.filter(row => row.unitCostFen != null).map(row => row.repairCode))
const missingCode = ok(Mock.quoteEnums()).repairCodes.find(row => row.scope === 'ALL' && !existing.has(row.repairCode)).repairCode
const missing = createDraft('缺成本维修', { code: missingCode }).revisionRef
as(1005)
assert.equal(blocked(() => Mock.submitQuoteApproval(missing, { rowVersion: get(missing).rowVersion })).lineNo, 1)
as(1004)
ok(Mock.setRepairCodeStatus({ repairCode: missingCode, status: 'DISABLED', reason: '补充维修成本' }))
ok(Mock.saveRepairQuoteCost({ repairCode: missingCode, unitCostFen: 0, version: null }))
ok(Mock.setRepairCodeStatus({ repairCode: missingCode, status: 'ENABLED' }))
as(1005)
submit(missing)
as(reviewer.userId)
assert.equal(get(missing).internalMargin.totalCostFen, 0)
review(missing, 'approve')
console.log('PASS 缺成本定位到明细行，零成本可明确保存')

as(1009)
const maintenance = createDraft('维保人工审核', { quoteType: 'MAINT' }).revisionRef
as(1005)
submit(maintenance)
as(reviewer.userId)
assert.equal(get(maintenance).internalMargin, null)
review(maintenance, 'approve')
as(1005)
ok(Mock.issueQuote(maintenance))
console.log('PASS 维保可人工审批并发出')

as(1009)
const inboxRef = createDraft('审批看板及站内提醒', {coefficient:85}).revisionRef
as(1005)
assert.deepEqual(ok(Mock.getQuoteApprovalRecipient()), {name:reviewer.name,roleLabel:'经管'})
submit(inboxRef)
assert.ok(Mock.listQuoteApprovals({scope:'submitted'}).rows.some(row=>row.revisionRef===inboxRef))
assert.equal(Mock.listQuoteApprovals({scope:'all'}).code,403)
as(reviewer.userId)
const approvalMessages = () => Mock.listMessages({type:'QUOTE_APPROVAL',pageSize:100}).rows.filter(row=>row.quoteRef===inboxRef)
const pending = () => Mock.listQuoteApprovals().rows.some(row=>row.revisionRef===inboxRef)
assert.ok(pending())
assert.equal(approvalMessages().length,1)
const inboxMessage = approvalMessages()[0]
as(1004)
blocked(()=>Mock.readMessage(inboxMessage.msg_id))
assert.equal(pending(),false)
as(reviewer.userId)
ok(Mock.readMessage(inboxMessage.msg_id))
assert.equal(approvalMessages()[0].read,1)
assert.ok(pending())
review(inboxRef,'escalate')
assert.equal(pending(),false)
assert.ok(Mock.listQuoteApprovals({scope:'handled'}).rows.some(row=>row.revisionRef===inboxRef))
as(1004)
assert.ok(pending())
assert.equal(approvalMessages()[0].title,'报价待加签')
review(inboxRef,'return','请补充成本依据')
assert.equal(pending(),false)
as(1005)
assert.equal(approvalMessages()[0].title,'报价已退回修改')
assert.ok(Mock.listQuoteApprovals({scope:'submitted'}).rows.some(row=>row.revisionRef===inboxRef && row.approvalStatus==='RETURNED'))
console.log('PASS 待办按审批人分配，读消息不清待办，加签转移并返回结果，越权不能改未读')

as(1009)
const newCode = {createNew:true,scope:'ALL',faultSymptom:'联动成本回归',stdPriceFen:200000,
  workDaysMin:1,workDaysMax:2,effectiveAt:'2026-01-01 00:00:00'}
const failedCost=blocked(()=>Mock.saveRepairCode({...newCode,unitCostFen:-1,costVersion:null}))
assert.equal(failedCost.field,'costYuan')
const createdCode=ok(Mock.saveRepairCode({...newCode,unitCostFen:0,costVersion:null})).repair_code
assert.equal(Mock.listRepairQuoteCosts().rows.find(row=>row.repairCode===createdCode).unitCostFen,0)
as(1004)
assert.equal(Mock.listRepairQuoteCosts().rows.find(row=>row.repairCode===createdCode).unitCostFen,0)
const editCode = { ...newCode, createNew: false, repairCode: createdCode, unitCostFen: 1, costVersion: 1, effectiveAt: '2026-01-02 00:00:00' }
assert.match(blocked(() => Mock.saveRepairCode(editCode)).msg, /请先停用/)
ok(Mock.setRepairCodeStatus({ repairCode: createdCode, status: 'DISABLED', reason: '新增价格版本' }))
assert.equal(ok(Mock.saveRepairCode(editCode)).status, 'DISABLED')
assert.equal(Mock.listRepairQuoteCosts().rows.find(row => row.repairCode === createdCode).unitCostFen, 1)
as(1007)
assert.equal(Mock.crmMe().data.role, 'BIZ_MANAGER')
assert.equal(blocked(() => Mock.saveRepairCode({ ...newCode, unitCostFen: 1, costVersion: null })).code, 403)
console.log('PASS 标准报价与成本一次保存，非法成本无部分写入，权限及启停与报价一致')

as(1009)
const businessRef = createDraft('商务提交经管初审', { businessOwnerId: 1007 }).revisionRef
ok(Mock.setStaffActive(reviewer.userId, 0))
as(1007)
assert.match(Mock.getQuoteApprovalRecipient().msg, /暂无启用的经管审批人/)
const businessVersion = get(businessRef).rowVersion
assert.match(blocked(() => Mock.submitQuoteApproval(businessRef, { rowVersion: businessVersion })).msg, /暂无启用的经管审批人/)
as(1009)
ok(Mock.setStaffActive(reviewer.userId, 1))
as(1007)
assert.equal(submit(businessRef).approval.firstReviewerRole, '经管')
assert.equal(Mock.listQuoteApprovals().total, 0)
as(reviewer.userId)
assert.ok(Mock.listQuoteApprovals().rows.some(row => row.revisionRef === businessRef))
assert.equal(Mock.getQuote(v2.revisionRef).code, 403)
assert.equal(review(businessRef, 'approve').approval.status, 'APPROVED')
console.log('PASS 商务提交由经管首审，缺少启用经管时拦截，审批范围按指派裁剪')

as(1009)
const optionalRef = createDraft('维保主动加签', {quoteType:'MAINT'}).revisionRef
as(1005)
submit(optionalRef)
as(reviewer.userId)
assert.equal(get(optionalRef).approval.canApprove,true)
assert.equal(get(optionalRef).approval.canEscalate,true)
assert.equal(review(optionalRef,'escalate').approval.status,'ESCALATED')
assert.equal(Mock.listQuoteApprovals().rows.some(row=>row.revisionRef===optionalRef),false)
as(1004)
assert.ok(Mock.listQuoteApprovals().rows.some(row=>row.revisionRef===optionalRef))
assert.equal(get(optionalRef).approval.canEscalate,false)
assert.equal(review(optionalRef,'approve').approval.status,'APPROVED')
as(1005)
ok(Mock.issueQuote(optionalRef))
console.log('PASS 维保可主动加签，加签后由指定人员审批且首审人待办移除')

as(1009)
const thresholdRef = createDraft('可配置审批阈值').revisionRef
blocked(() => Mock.saveQuotePolicy({approvalMarginMinBp:-1}))
ok(Mock.saveQuotePolicy({approvalMarginMinBp:4000}))
as(1005)
submit(thresholdRef)
as(reviewer.userId)
assert.equal(get(thresholdRef).approval.canApprove,false)
assert.equal(blocked(() => Mock.updateQuoteApproval(thresholdRef,{rowVersion:get(thresholdRef).rowVersion,action:'escalate'})).code,500)
blocked(() => Mock.updateQuoteApproval(thresholdRef,{rowVersion:get(thresholdRef).rowVersion,action:'escalate',assigneeId:1005}))
assert.ok(Mock.listQuoteEscalationCandidates(thresholdRef).rows.some(person=>person.userId===1004))
as(1009)
ok(Mock.saveQuotePolicy({approvalMarginMinBp:0}))
as(reviewer.userId)
assert.equal(get(thresholdRef).approval.canApprove,false)
review(thresholdRef,'return','重新核对')
as(1005)
submit(thresholdRef)
as(reviewer.userId)
assert.equal(get(thresholdRef).approval.canApprove,true)
review(thresholdRef,'approve')
assert.equal(get(thresholdRef).approval.status,'APPROVED')
assert.equal(Mock.getQuote(thresholdRef).code,200)
assert.ok(Mock.listQuoteApprovals({scope:'handled'}).rows.find(row=>row.revisionRef===thresholdRef)?.canOpen)
assert.ok(Mock.listQuotes({approvalStatus:'APPROVED'}).rows.some(row=>row.revisionRef===thresholdRef))
console.log('PASS 加签必须选有效审批人，配置阈值按送审快照生效')

as(1009)
const lowDraft = createDraft('低折扣进入审批', {coefficient:45})
as(1005)
assert.equal(Mock.validateQuoteIssue(lowDraft).code,200)
assert.equal(submit(lowDraft.revisionRef).approval.status,'REVIEW')
console.log('PASS 低折扣不再硬拦截，进入经管审批并按毛利阈值触发加签')

as(reviewer.userId)
assert.ok(Mock.listQuoteApprovals({scope:'handled'}).rows.some(row=>row.revisionRef===thresholdRef&&row.canOpen))
assert.equal(Mock.getQuote(thresholdRef).code,200)
console.log('PASS 经管已处理可只读打开报价，审批状态筛选可用')
