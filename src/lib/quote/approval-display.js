export const quoteApprovalLabels = {
  UNSUBMITTED:'待提交', REVIEW:'待审批', ESCALATED:'待加签',
  APPROVED:'已通过', RETURNED:'已退回', WITHDRAWN:'已撤回', STALE:'需重新审批',
}

export function quoteApprovalTone(status) {
  if (status==='APPROVED') return 'success'
  if (status==='RETURNED' || status==='STALE') return 'danger'
  if (status==='REVIEW' || status==='ESCALATED') return 'warning'
  return 'info'
}
