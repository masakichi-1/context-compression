# Prompt Caching: structure check (no code change needed)

Task (section 3): confirm the common prefix is fixed first so the provider's own automatic prompt
caching can reuse it, without adding a custom cache implementation the provider already handles.

## What was checked

`prompt.py::render()` (unchanged) already sends `[system message][user message]` in that order to
the chat-completions API (`llm.py::OpenAIChatClient.complete()`, unchanged):
`messages = [{"role": "system", "content": system}, {"role": "user", "content": user}]`.

- **`system`** (`system_prompt()`): instructions + JSON schema + (optionally) the schema example.
  100% fixed text, identical for every case that shares the same `schema_example` setting. Measured:
  **206 estimated tokens with the example, 160 without** (`estimate_tokens`, ceil(chars/4)).
- **`user`** (`user_prompt()`): PR title/body, diff, related files, CI output -- 100% case-specific
  from its first line. No sub-ordering inside `user` would create a second shared prefix, because
  every one of those sections differs per case.

So the architecture is **already** "common part first": the entire common portion (the system
message) is structurally first and cannot be preceded by anything case-specific. There is no
reordering left to do.

## Why this does not (and structurally cannot) yield cross-case cache hits here

This project's own earlier measurement (`results/ci_log/phase2/.../final_report.md`, `cost.py`'s
`CACHE_MIN_TOKENS`) found this account bills a fresh prompt as a cache WRITE only once it reaches
roughly **1,024-1,157 tokens**; shorter prompts write nothing to cache. The system message alone is
**206 tokens at most** -- far under that floor. Since the very next content after the system message
is case-specific `user` text, the matching prefix between two DIFFERENT cases never grows past the
system message's ~206 tokens, so it can never cross the cache-write threshold. Reordering code
cannot fix this: the limit is the size of the genuinely shared content, not its position.

## Where caching DOES help in this project (already exploited, unchanged)

Caching helps whenever the **entire** request (system + user) is sent twice **identically** -- i.e.
a `repeats>1` re-run of the same case + same arm. There the full prompt (often well over the
1,024-token floor once related-file content is included) is a byte-for-byte repeat, and the second
call is billed as a cache read. This was already measured directly in the small-scale verification
run below (section "Batch + Cache verification"): every (case, arm) pair's SECOND physical call
(regardless of its `repeat` label -- see that section) showed `cached_input_tokens` equal to the
first call's `cache_write_tokens`, with `cache_write_tokens == 0` on the read. No code changed to
get this; it is the provider's own behaviour, already used by every experiment in this project that
sets `repeats>=2`.

## Conclusion

No prompt-structure change was made. The system prompt is already the fixed, common, first-sent
part; the user prompt is inherently 100% case-specific and cannot share a cache-eligible prefix
across different cases at its current size. Real caching benefit in this project comes from
identical-repeat reuse (`repeats`), which already works automatically and is already exercised by
every multi-repeat experiment run so far.
