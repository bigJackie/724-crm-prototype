// 内部同步事务标识，避免旧赢单/转合同接口绕开新版商机签约校验。
export const OPPORTUNITY_SIGNING = Symbol('opportunity-signing')
