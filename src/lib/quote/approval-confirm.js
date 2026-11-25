import {ElMessage,ElMessageBox} from 'element-plus'
import Mock from '@/mock'

export async function confirmQuoteApprovalRecipient() {
  const recipient=Mock.getQuoteApprovalRecipient()
  if (recipient.code!==200 || !recipient.data?.name) {
    ElMessage.error(recipient.msg || '未找到审批人')
    return false
  }
  try {
    await ElMessageBox.confirm(`将提交给 ${recipient.data.name} 首审。`,'提交报价审批',
      {confirmButtonText:'提交审批',cancelButtonText:'取消'})
    return true
  } catch {
    return false
  }
}
