# Cost from measured token usage

### Synthetic data set (3 runs x 15 cases)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | 45 | 0 | 271170 | 135 | 15684 | 45 requests |
| E | 45 | 0 | 230247 | 135 | 15744 | 45 requests |
| E + CI compression | 45 | 8712 | 49138 | 24677 | 16492 | 45 requests |
| control (E, no CI output) | 45 | 8139 | 47016 | 23616 | 17925 | 45 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI API pricing page https://developers.openai.com/api/docs/pricing, Standard tier, gpt-5.6-luna SHORT-context row, read on 2026-09-22 (JST). List prices, NOT checked against this account's invoice. The page does not state the input-token threshold of the long-context tier (input 0.40 / cached 0.04 / cache write 0.50 / output 1.80) nor when cache writes are billed; the cache-write behaviour was measured on this account instead (prompts of 1,157+ tokens are billed almost entirely as cache write on first use).

**COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000000 | $0.000000 | $0.001507 | $0.000418 | $0.001925 | 0.0% |
| E | $0.000000 | $0.000000 | $0.001280 | $0.000420 | $0.001700 | 11.72% |
| E + CI compression | $0.000039 | $0.000000 | $0.000410 | $0.000440 | $0.000889 | 53.85% |
| control (E, no CI output) | $0.000036 | $0.000000 | $0.000392 | $0.000478 | $0.000907 | 52.92% |

**AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000000 | $0.000121 | $0.000001 | $0.000418 | $0.000540 | 0.0% |
| E | $0.000000 | $0.000102 | $0.000001 | $0.000420 | $0.000523 | 3.07% |
| E + CI compression | $0.000039 | $0.000022 | $0.000137 | $0.000440 | $0.000637 | -18.15% |
| control (E, no CI output) | $0.000036 | $0.000021 | $0.000131 | $0.000478 | $0.000666 | -23.5% |

### CC-A1 repeated trials (one case)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | 98 | 0 | 699328 | 294 | 76701 | 98 requests |
| E | 100 | 0 | 588900 | 300 | 68626 | 100 requests |
| E + CI compression | 99 | 0 | 238590 | 297 | 68273 | 99 requests |
| control (E, no CI output) | 100 | 0 | 234700 | 300 | 66484 | 100 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI API pricing page https://developers.openai.com/api/docs/pricing, Standard tier, gpt-5.6-luna SHORT-context row, read on 2026-09-22 (JST). List prices, NOT checked against this account's invoice. The page does not state the input-token threshold of the long-context tier (input 0.40 / cached 0.04 / cache write 0.50 / output 1.80) nor when cache writes are billed; the cache-write behaviour was measured on this account instead (prompts of 1,157+ tokens are billed almost entirely as cache write on first use).

**COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000000 | $0.000000 | $0.001785 | $0.000939 | $0.002724 | 0.0% |
| E | $0.000000 | $0.000000 | $0.001473 | $0.000824 | $0.002297 | 15.69% |
| E + CI compression | $0.000000 | $0.000000 | $0.000603 | $0.000828 | $0.001431 | 47.47% |
| control (E, no CI output) | $0.000000 | $0.000000 | $0.000587 | $0.000798 | $0.001385 | 49.14% |

**AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| Baseline | $0.000000 | $0.000143 | $0.000001 | $0.000939 | $0.001083 | 0.0% |
| E | $0.000000 | $0.000118 | $0.000001 | $0.000824 | $0.000942 | 12.99% |
| E + CI compression | $0.000000 | $0.000048 | $0.000001 | $0.000828 | $0.000877 | 19.04% |
| control (E, no CI output) | $0.000000 | $0.000047 | $0.000001 | $0.000798 | $0.000845 | 21.91% |

### Real logs, model probe, hosted CI logs (reduction is against E)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | 30 | 0 | 1313980 | 657080 | 2891 | 30 requests |
| E + CI compression | 30 | 0 | 1126948 | 563564 | 3172 | 30 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI API pricing page https://developers.openai.com/api/docs/pricing, Standard tier, gpt-5.6-luna SHORT-context row, read on 2026-09-22 (JST). List prices, NOT checked against this account's invoice. The page does not state the input-token threshold of the long-context tier (input 0.40 / cached 0.04 / cache write 0.50 / output 1.80) nor when cache writes are billed; the cache-write behaviour was measured on this account instead (prompts of 1,157+ tokens are billed almost entirely as cache write on first use).

**COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | $0.000000 | $0.000000 | $0.016425 | $0.000116 | $0.016541 | 0.0% |
| E + CI compression | $0.000000 | $0.000000 | $0.014088 | $0.000127 | $0.014214 | 14.07% |

**AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | $0.000000 | $0.000876 | $0.005476 | $0.000116 | $0.006467 | 0.0% |
| E + CI compression | $0.000000 | $0.000751 | $0.004696 | $0.000127 | $0.005575 | 13.8% |

### Real logs, model probe, local runner logs (reduction is against E)

| Condition | Requests | Plain input | Cache read | Cache write | Output | Cache-write tokens inferred for |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | 21 | 5787 | 47983 | 19070 | 1530 | 21 requests |
| E + CI compression | 21 | 5727 | 41402 | 13711 | 1614 | 21 requests |

Prices (USD per 1M tokens): input 0.2, cache read 0.02, cache write 0.25, output 1.2. Source: OpenAI API pricing page https://developers.openai.com/api/docs/pricing, Standard tier, gpt-5.6-luna SHORT-context row, read on 2026-09-22 (JST). List prices, NOT checked against this account's invoice. The page does not state the input-token threshold of the long-context tier (input 0.40 / cached 0.04 / cache write 0.50 / output 1.80) nor when cache writes are billed; the cache-write behaviour was measured on this account instead (prompts of 1,157+ tokens are billed almost entirely as cache write on first use).

**COLD basis (every request as a fresh one: no cache read, long prompts written to the cache; depends only on the request)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | $0.000055 | $0.000000 | $0.000798 | $0.000087 | $0.000941 | 0.0% |
| E + CI compression | $0.000055 | $0.000000 | $0.000656 | $0.000092 | $0.000803 | 14.66% |

**AS-BILLED basis (recorded cache reads at the cache-read price; depends on what was sent earlier)**, per request:

| Condition | Plain input | Cache read | Cache write | Output | Total | Reduction vs baseline |
|---|---:|---:|---:|---:|---:|---:|
| E (log unchanged) | $0.000055 | $0.000046 | $0.000227 | $0.000087 | $0.000415 | 0.0% |
| E + CI compression | $0.000055 | $0.000039 | $0.000163 | $0.000092 | $0.000349 | 15.85% |
