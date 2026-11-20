// 内部同步事务标识，避免旧赢单/转合同接口绕开新版商机签约校验。
export const OPPORTUNITY_SIGNING = Symbol('opportunity-signing')

export function opportunityMainQuote(quotes, opportunity) {
  const linked = quotes.filter(quote => Number(quote.deleted) !== 1 && Number(quote.opportunityId) === Number(opportunity.oppId))
  const signedNo = opportunity.signed_quote_ref?.split('~')[0]
  return linked.find(quote => quote.quoteNo === signedNo)
    || linked.find(quote => quote.quoteNo === opportunity.main_quote_no)
    || linked.sort((a, b) => a.quoteNo.localeCompare(b.quoteNo))[0]
}

export function nextOpportunityId(opportunities) {
  return opportunities.reduce((highest, row) => Math.max(highest, Number(row.oppId) || 0), 1000000) + 1
}
