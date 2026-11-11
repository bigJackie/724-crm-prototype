// ============================================================================
// 业务错误码 —— 与 docs/报价/01-域边界与数据模型.md §12.2 / §12.3.1「错误码补充」逐条对齐
//
// 分类原则（后端强制，前端提示只是体验）：
//   400 INVALID      不可重试：参数错 / 业务规则违反 / 缺配置      → 改输入再提交
//   409 CONFLICT     不可重试：状态不允许 / 版本冲突              → 刷新后重试
//   500 SYSTEM       系统错：留痕失败 / 未分类异常                → 可重试（同一请求幂等键重放）
// 绝不把可重试与不可重试混成同一个 500。
// ============================================================================

/** 业务码定义：code → { http, retryable, message } */
export const BIZ = Object.freeze({
  OK: { code: 0, http: 200, retryable: false, message: 'ok' },

  // —— 价格与入参（不可重试）——
  'Q-1001': { http: 400, retryable: false, message: '型号在该年限/档位下无价格，联系价格库维护人配置' },
  'Q-1002': { http: 400, retryable: false, message: '年限超出已配置区间（仅支持 1–3 年、4–5 年）' },
  'Q-1003': { http: 400, retryable: false, message: '缺少操作人姓名（operator_name）' },
  // Q-1004 本轮新增：契约 §12.2 未定义「通用参数校验失败」码。
  // 不能一律 500（那是系统错），也不能静默兜底，故显式新增并在 README 列为待架构师补入契约。
  'Q-1004': { http: 400, retryable: false, message: '参数校验失败' },

  // —— 状态与并发（不可重试，但刷新后可再做）——
  'Q-2001': { http: 409, retryable: false, message: '当前状态不允许该操作' },
  /* 文案必须给「下一步」：只说「版本不符」，用户不知道该怎么办，
     实际会做的动作是重试保存 —— 又一次 409。所以直接告诉他重新加载。 */
  'Q-2002': { http: 409, retryable: false, message: '版本冲突：单据已被他人修改，请重新加载后再改（加载会拿到最新版本号）' },
  'Q-2003': { http: 409, retryable: false, message: '单据状态不允许该动作' },
  'Q-2004': { http: 400, retryable: false, message: '签发校验未过（无明细行 / 金额为零 / 合计与明细不一致）' },
  'Q-2005': { http: 400, retryable: false, message: '客户拒绝未填 reject_reason' },

  // —— 幂等命中（视为成功）——
  'Q-3001': { http: 200, retryable: false, message: '幂等命中：同一 Idempotency-Key 已处理，返回首次结果' },

  /* —— 业务拒绝（引用失效 / 状态不允许编辑）——
     这批码是为「有明确原因、页面要按码分类」的拒绝场景补的，取代原先只有中文 msg 的裸 500：
     页面不该靠匹配「报价单不存在」这种句子决定要不要跳列表页。
     ★ 段位说明：3xxx 已被「幂等命中 Q-3001」占用，不能拿 Q-3001 表示「单据不存在」——
       那会把「重放成功」和「单子没了」混成同一个码，恰恰是最需要区分的一对。故用 4xxx。
     ★ 响应仍沿用本层 200/403/500 口径（`fail()` 固定回 500），这里 http 字段只作分类参考，
       不代表真要回 4xx —— 改状态码会让全站错误处理分叉（见契约第 6 条）。 */
  'Q-4001': { http: 400, retryable: false, message: '报价单不存在或已删除' },
  'Q-4002': { http: 400, retryable: false, message: '客户档案不存在' },
  'Q-4003': { http: 400, retryable: false, message: '客户已作废，不能报价' },
  'Q-4004': { http: 400, retryable: false, message: '单据已发出，不可修改' },
  'Q-4005': { http: 400, retryable: false, message: '只有草稿可以删除' },
  'Q-4006': { http: 400, retryable: false, message: '引用的商机不存在或已删除' },

  // —— 系统错（可重试）——
  'Q-6001': { http: 500, retryable: true, message: '留痕写入失败，事务已回滚，业务数据未落库' },
  // Q-9999 本轮新增：未分类系统错。必须带 requestId 才能定位，禁止套用 Q-1004 之类的参数错码。
  'Q-9999': { http: 500, retryable: true, message: '系统内部错误' },
});

export class AppError extends Error {
  /**
   * @param {keyof BIZ} code 业务码
   * @param {string} [detail] 可定位信息（哪个字段、哪个值、期望什么）
   * @param {object} [extra] 附加到 data 的结构化信息
   */
  constructor(code, detail, extra = {}) {
    const def = BIZ[code];
    if (!def) throw new Error(`未定义的业务码: ${code}`);
    super(detail ? `${def.message}：${detail}` : def.message);
    this.name = 'AppError';
    this.bizCode = code;
    this.http = def.http;
    this.retryable = def.retryable;
    this.detail = detail || '';
    this.extra = extra;
  }

  toJSON(requestId) {
    return {
      code: this.bizCode,
      message: this.message,
      retryable: this.retryable,
      requestId,
      data: { detail: this.detail, ...this.extra },
    };
  }
}

/** 参数校验失败（Q-1004）的简写 */
export function invalid(detail, extra) {
  return new AppError('Q-1004', detail, extra);
}
