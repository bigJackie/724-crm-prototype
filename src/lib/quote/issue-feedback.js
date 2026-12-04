import { h } from 'vue'
import { ElMessageBox } from 'element-plus'

export function showQuoteIssueProblems(issues, title = '报价未发出') {
  const groups = new Map()
  for (const { lineNo, msg } of issues) {
    if (!groups.has(lineNo)) groups.set(lineNo, new Set())
    groups.get(lineNo).add(msg)
  }
  const content = [...groups].map(([lineNo, messages]) => h('div', { style:{ marginBottom:'12px' } }, [
    h('strong', lineNo ? `第 ${lineNo} 行` : '整单'),
    h('ul', {style:{margin:'4px 0 0',paddingLeft:'20px'}}, [...messages].map(msg=>h('li',msg))),
  ]))
  return ElMessageBox.alert(h('div', {style:{overflowWrap:'anywhere'}}, content), title, {
    type:'warning', confirmButtonText:'返回修改',
  }).catch(()=>{})
}
