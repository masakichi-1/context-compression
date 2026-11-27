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
config ← core ← horse ← physics ← controller ← simulation
                   ↖ racing ↗          ↑            ↑
                 data (Zod検証)       jockey      ui/DevTools（状態は読み取りのみ）
```

- `physics` は `racing/RaceCourse`（コース幾何）に依存するが、他馬・AI・描画には依存しない。
- `controller` は `HorseMotorCommand` を返すだけで物理状態を書き換えない（`observe` は折り合い・手応え・集中の表示用フィールドのみ公開）。
- `ui` は `simulation` / `controller` を呼び出して結果を表示するだけ。

## モジュール状況

| ディレクトリ | 状態 | 内容 |
|---|---|---|
| `core/` | **実装済 (Phase 0)** | GameEngine, GameClock, FixedTimeStep, EventBus, RandomGenerator, GameConfig, Types |
| `config/` | **実装済** | PhysicsConfig, RidingConfig, RaceConfig, GraphicsConfig, PerformanceConfig, DifficultyConfig |
| `physics/` | **実装済 (Phase 1, 3)** | HorseProfile, GaitModel, StaminaModel, FatigueModel, TurningModel, TerrainModel, HorsePhysics, ContactModel, DraftingModel |
| `racing/` | **実装済 (Phase 3)** | TrackGeometry, RaceCourse, RaceManager, PackFormation, OvertakingSystem, FinishJudge, RaceResult（RacePosition は RaceManager の順位計算に統合） |
| `ai/` | **実装済 (Phase 3)** | JockeyAI, PerceptionSystem, PersonalityModel, TacticalPlanner, PathPlanner, DecisionEngine。RivalrySystem は Phase 6、HorseAI は `horse/HorseTemperament` が担う |
| `horse/` | **実装済** | HorseAttributes, HorseEntity, HorseTemperament（折り合い・掛かり・ソラ）, HandFeel（手応え）, HorseDevelopment（成長・衰え, Phase 6）, HorseCondition（調子・疲労, Phase 6）。HorseRegistry は DataRepository が担う |
| `data/` | 一部実装 | Validation（Zod）, DataRepository（馬・コース・騎手） |
| `simulation/` | **実装済** | SoloRun（物理単走）, RiddenRun（騎手付き単走）, RaceSnapshot（描画補間）, RaceReplay（記録・入力履歴・決定論的リプレイ, Phase 5）。SimulationManager / RaceState は RaceManager + GameEngine が担う |
| `ui/DevTools/` | 開発用 | 3Dレース、18頭レース（2D）、単走テスト、物理プラン比較（ゲーム画面ではない） |
| `controller/` | **実装済 (Phase 2)** | PlayerController, ReinsController, WhipController, RhythmController, BalanceController, InputMapper |
| `jockey/` | **実装済** | JockeySkills, JockeyEntity, RidingEvaluation（騎乗評価）, JockeyExperience（技術の成長, Phase 6） |
| `graphics/` | **実装済 (Phase 4, 7)** | Renderer3D（RaceScene + WebGL）, SceneManager, HorseRenderer, HorseInstancer（全馬をインスタンス描画, Phase 7）, JockeyRenderer, AnimationController, CameraController, LightingManager, AssetManager。モデルは仮（docs/GRAPHICS_SPEC.md） |
| `camera/` | **実装済 (Phase 4)** | CameraModes（7モード）, JockeyPOV, ChaseCamera, BroadcastCamera, CameraTransition |
| `ui/` | **実装済 (Phase 5, 6)** | TitleScreen, RaceScreen（設定・レース・操作）, HUD, ResultScreen（結果・評価・キャリアへの影響・リプレイ）, CareerScreen（開始・続きから・ダッシュボード）, appStore（Zustand）。HorseScreen / SettingsScreen は独立画面にせず、馬の情報は依頼カード、設定はレース設定画面に統合 |
| `audio/` | **実装済 (Phase 7)** | AudioManager（Web Audio、合成音）, HorseSounds（完歩に同期した蹄音）, CrowdSounds（直線で高まる歓声）, RaceSounds（純粋ロジック）。音声ファイルは不要 |
| `career/` | **実装済 (Phase 6)** | CareerManager, CareerWorld, CalendarManager, RaceEntryManager, RideOfferManager, TrainerRelations, OwnerRelations, RivalManager, AchievementManager, CareerProgression, QuickRaceModel（docs/CAREER_SPEC.md） |
| `save/` | **実装済 (Phase 6)** | SaveManager（IndexedDB）, SaveSchema（Zod・チェックサム）, MigrationManager, BackupManager |

空ディレクトリには `.gitkeep` のみ置いてある（スタブ実装は置かない）。
