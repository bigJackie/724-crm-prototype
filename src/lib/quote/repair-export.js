import { beijingTime } from '../../date.js'

export function repairExportRows(rows) {
  return [
    ['报价代码', '适用范围', '型号', '系列', '故障现象', '维修时限下限（天）', '维修时限上限（天）', '标准报价（元/次）', '生效时间（北京时间）', '状态'],
    ...rows.map(row => [row.repair_code, row.scope === 'MODEL' ? '指定型号' : '全型号通用', row.model_code || '全型号',
      row.scope === 'MODEL' ? row.series_code : '全系列', row.fault_symptom || '—', row.work_days_min ?? '未配置', row.work_days_max ?? '未配置',
      Number(row.std_price_fen) / 100, beijingTime(row.effective_at), row.status === 'ENABLED' ? '启用' : '停用']),
  ]
}

export function repairExportCsv(rows) {
  return '\ufeff' + repairExportRows(rows).map(row => row.map(value => `"${String(value ?? '').replaceAll('"', '""')}"`).join(',')).join('\r\n')
}
