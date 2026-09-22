### Real PR cost (budget-truncation fix re-run)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| baseline | 42 | 126 | 836493 | 836493 | 41089 | 0 requests |
| dedup_budget_prcap_noschema_cilog | 42 | 126 | 129056 | 129056 | 47275 | 0 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI API pricing page https://developers.openai.com/api/docs/pricing, Standard tier, gpt-5.6-luna SHORT-context row, read on 2026-09-22 (JST). List prices, NOT checked against this account's invoice. The page does not state the input-token threshold of the long-context tier (input 0.40 / cached 0.04 / cache write 0.50 / output 1.80) nor when cache writes are billed; the cache-write behaviour was measured on this account instead (prompts of 1,157+ tokens are billed almost entirely as cache write on first use).

**COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| baseline | $0.000000 | $0.000000 | $0.009959 | $0.001174 | $0.011133 | 0.0% |
| dedup_budget_prcap_noschema_cilog | $0.000000 | $0.000000 | $0.001537 | $0.001351 | $0.002888 | 74.06% |

**AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| baseline | $0.000001 | $0.000398 | $0.004979 | $0.001174 | $0.006552 | 0.0% |
| dedup_budget_prcap_noschema_cilog | $0.000001 | $0.000061 | $0.000768 | $0.001351 | $0.002181 | 66.71% |
