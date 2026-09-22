# Final Test Report

## Result

**509/509 passed**, 5 consecutive full-suite runs, 0 failures in the final state.

```
=== run 1 === 509 passed in 28.06s
=== run 2 === 509 passed in 41.33s
=== run 3 === 509 passed in 37.33s
=== run 4 === 509 passed in 35.29s
=== run 5 === 509 passed in 29.53s
```

509 = the project's 497-test baseline (unchanged, all still present and passing) + 12 new offline
tests added this phase for `batch.py` (`tests/test_batch.py`, no real network, a fake HTTP
requester). No existing test was deleted, skipped, or weakened to reach this count.

## Pre-existing flaky test found and fixed (test-infrastructure only, not production code)

`tests/test_e_ablation.py::test_the_schema_only_effect_is_correctly_attributed_to_no_schema_example_and_not_the_others`
intermittently failed across full-suite runs (not on every run) with either a `hidden_by_dedup`-style
assertion mismatch or `AssertionError: assert 'PARTIAL' == 'STRONG'`. Root-caused to two independent
issues in the test's own mock code, not `src/context_compression/`:

1. **Lost-update race**: `SchemaSensitiveProvider.complete()` (a test-only mock LLM) incremented
   `self.seen_no_schema += 1` and read it back to decide its response, with no synchronization, while
   `run_experiment`'s default `ThreadPoolExecutor(workers=4)` called it concurrently from multiple
   arms. Fixed by adding `threading.Lock()` around the increment-and-read.
2. **Order nondeterminism surviving the lock**: even after fix 1, the counter's VALUE was now
   correct, but which physical thread reached a given count first was still scheduler-dependent,
   because both the `no_schema_example` arm and the `E` arm set `schema_example=False` and therefore
   share the same counter. Depending on run-to-run OS thread interleaving, this shifted which arm's
   calls landed on even vs. odd counts, which flipped the test's aggregate STRONG/PARTIAL
   classification even though no value was ever lost or corrupted. Fixed by pinning the `run_dirs`
   fixture's `run_experiment(...)` call to `workers=1`, making call order deterministic (fixture-only
   change; `run_experiment`'s own default of `workers=4` is untouched for production/real use).

Both fixes are confined to `tests/test_e_ablation.py` (a lock in a mock class, and a keyword
argument in a test fixture). No file under `src/context_compression/` was touched by either fix, and
no test's expected outcome or assertion was changed -- only the nondeterminism that made a correct
assertion fail on some runs and pass on others was removed. Verified stable via 10 consecutive
`test_e_ablation.py`-only runs, 3 consecutive full-suite runs (509 passed each) at the time of the
fix, and the 5 final consecutive full-suite runs recorded above.

## Scope note

This bug was in test-only mock code (a hand-written fake LLM provider used solely to isolate the
`no_schema_example` ablation from other arms), not in any evaluation, compression, or scoring logic.
It predates this phase's own changes and was unrelated to the Batch API or Prompt Caching work;
finding and fixing it here follows this project's standing practice of not declaring a suite "green"
without independently stress-testing it, per Section 10's instruction to separate
production-code-caused failures from test-infrastructure-caused ones and to make only minimal
test-only fixes for the latter.
