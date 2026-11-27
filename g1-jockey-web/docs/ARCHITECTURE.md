# ARCHITECTURE

## 原則（仕様書 §1-2）

- ゲームロジック（`core`/`simulation`/`physics`/`racing`/…）と描画（`graphics`/`camera`/`ui`）を完全分離。
- 馬の状態の正本は `HorseRaceState`（`src/core/Types.ts`）。ワールド座標はコース上の
  `courseProgress`（内ラチ基準の進行距離）と `lane`（内ラチからの横距離, m）から **導出** する。描画側は読むだけ。
- コントローラ（プレイヤー / AI）は `HorseMotorCommand` を出すだけで、状態を直接書き換えない。
- 乱数はすべて `RandomGenerator`（Seed + 名前付きサブストリーム）経由。
- エラーは握りつぶさない（`EventBus` はリスナー例外を集約して再送出、物理は非有限値で即例外）。

## 実行ループ（§3-1）

```
GameClock ──dt──▶ FixedTimeStep(60Hz, 最大8ステップ/フレーム)
                     │ 4tickごと            │ 毎tick
                     ▼                      ▼
              SimulationSystem.aiStep   SimulationSystem.simStep
                                          │
                                          ▼
                              HorsePhysics.step(state, command, dt)
                     │ フレームごと（alpha付き）
                     ▼
              FrameRenderer.render(alpha)   ← 状態の読み取りのみ
```

フレームレートに依らず同一結果になることを `tests/integration/enginePhysics.test.ts` で検証済み。

## 依存方向

```
config ← core ← horse ← physics ← simulation
                   ↖ racing ↗       ↑
                 data (Zod検証)      ui/DevTools（読み取り専用）
```

- `physics` は `racing/RaceCourse`（コース幾何）に依存するが、他馬・AI・描画には依存しない。
- `ui` は `simulation` を呼び出して結果を表示するだけ。

## モジュール状況

| ディレクトリ | 状態 | 内容 |
|---|---|---|
| `core/` | **実装済 (Phase 0)** | GameEngine, GameClock, FixedTimeStep, EventBus, RandomGenerator, GameConfig, Types |
| `config/` | 一部実装 | PhysicsConfig, PerformanceConfig（DifficultyConfig は未着手） |
| `physics/` | **実装済 (Phase 1)** | HorseProfile, GaitModel, StaminaModel, FatigueModel, TurningModel, TerrainModel, HorsePhysics。ContactModel / DraftingModel は Phase 3（他馬が必要） |
| `racing/` | 一部実装 | TrackGeometry, RaceCourse。RaceManager 等は Phase 3/5 |
| `horse/` | 一部実装 | HorseAttributes, HorseEntity（データ型）。Temperament/Condition/Development は Phase 2/6 |
| `data/` | 一部実装 | Validation（Zod）, DataRepository |
| `simulation/` | 一部実装 | SoloRun（Phase 1 単走ハーネス。レース管理ではない） |
| `ui/DevTools/` | 開発用 | Phase 1 物理検証ビュー（ゲーム画面ではない） |
| `controller/` | 未着手 | Phase 2 |
| `ai/` | 未着手 | Phase 3 |
| `graphics/`, `camera/` | 未着手 | Phase 4 |
| `ui/HUD` 他, `audio/` | 未着手 | Phase 5 |
| `career/`, `save/`, `jockey/` | 未着手 | Phase 6 |

空ディレクトリには `.gitkeep` のみ置いてある（スタブ実装は置かない）。
