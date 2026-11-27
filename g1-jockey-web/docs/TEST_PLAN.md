# TEST_PLAN

| 種別 | 場所 | 実行 |
|---|---|---|
| ユニット | `src/tests/unit/` | `npm test` |
| 統合 | `src/tests/integration/` | `npm test` |
| シミュレーション | `src/tests/simulation/` | `npm test` |
| E2E | `src/tests/e2e/*.spec.ts` | `npm run build && npm run test:e2e` |
| 描画 | `src/tests/rendering/` | Phase 4 から |

## Phase 1 受け入れ基準とテスト対応

| 基準 | テスト |
|---|---|
| 走行が安定する | `phase1.test.ts` › stable running（完走・現実的タイム・巡航速度の振動なし・決定論） |
| 抑えと追いで挙動が変わる | › 抑え and 追い（全力逃げは保持策より1.5秒以上遅い、早仕掛けは失速、最適仕掛け地点は温存量に依存） |
| 疲労による能力低下 | › fatigue（終盤にストライド短縮・速度低下、スタミナ単調減少・疲労単調増加） |
| 異常な数値が発生しない | › randomised sweep（Seed固定のランダム馬120頭 × コース × 馬場 × ランダム操作、毎ステップ検査） |
| フレームレート非依存 | `integration/enginePhysics.test.ts`（30/60/144fps で完全一致） |

## 未整備（後続 Phase）

- §16-4 ゲームバランス（100/1000レース）: 18頭レースが必要なため Phase 3 以降。
- §16-5 E2E の キャリア作成〜セーブ/ロード: Phase 6 以降。
