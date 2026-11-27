# API_CONTRACTS

型の正本は `src/core/Types.ts`。

## HorseRaceState（シミュレーション所有・描画は読み取り専用）

仕様書 §3-2 の全フィールド + 拡張（`lateralVelocity`, `distanceTravelled`, `heading`, `corneringLoad`）。

| フィールド | 意味 / 単位 |
|---|---|
| `lane` | 内ラチからの横距離 (m)。整数のレーン番号ではない |
| `courseProgress` | スタートからの内ラチ基準進行距離 (m)。ゴール判定はこれと距離を比較 |
| `stamina` | 0..1、レース中に増加しない |
| `fatigue` | 0..1、レース中に減少しない |
| `speed` | 常に `strideLength × strideFrequency` |
| `position/velocity/acceleration` | `courseProgress`/`lane` から導出したワールド値 |
| `temperament`, `motivation`, `condition` | 入力値として保持 |
| `composure` | (Phase 2) 折り合い 0..1 = 1 − 掛かり |
| `handFeel` | (Phase 2) 騎手が感じる手応え 0..1（ノイズ込み） |
| `focus` | (Phase 2) 集中 0..1（低い = ソラ） |
| `isBlocked`, `isOvertaking` | Phase 3 で設定（現状常に false） |

## HorseMotorCommand（コントローラ → 物理）

```ts
{ effort: 0..1, steer: -1..1, metabolicMultiplier?: >=0.5, accelerationBoost?: >=0,
  gripMultiplier?: 0.8..1.2, drive?: 0..1 }   // grip・drive は Phase 2 で追加（省略時は従来通り）
```

## RiderInput（プレイヤー / AI騎手 → PlayerController）

```ts
{ restrain: 0..1, push: 0..1, pushStroke: boolean, whip: 'left'|'right'|null,
  showWhip: boolean, rein: -1..1, posture: -1..1 }
```

## RaceContext（レース状況 → PlayerController）

```ts
{ elapsed: s, isLeading: boolean, gapBehind: m, pacePressure: 0..1 }
```
Phase 2 の単走では `SOLO_RACE_CONTEXT` を使用。Phase 3 でレース管理が実際の馬群から生成する。

## PlayerController

```ts
new PlayerController(horse, jockey, physics, rng, ridingConfig?)
command(state, input, ctx, remainingFraction, dt): HorseMotorCommand
observe(state, diagnostics, dt)   // 手応え更新・composure/handFeel/focus を公開
feedback(state): RiderFeedback    // HUD・AI騎手が使う（位相・折り合い・手応え 等）
```
不正値（NaN・範囲外）は物理側でクランプ。`dt <= 0` は例外。

## HorsePhysics

```ts
new HorsePhysics(horse: HorseData, day: HorseRaceDay, course: RaceCourse, cfg: PhysicsConfig)
createInitialState(lane, progress = 0): HorseRaceState
step(state, cmd, dt): PhysicsDiagnostics   // state を更新
```

## GameEngine

```ts
addSystem({ simStep(dt, tick), aiStep?(dt, tick) })   // 60Hz / 15Hz
addRenderer({ render(alpha) })                         // 毎フレーム、読み取りのみ
frame(realDt) / runTicks(n) / start() / stop()
```

## データ（`public/data/`、Zod で検証）

- `index.json`: `{ horses: string[], courses: string[] }`
- 馬: `src/horse/HorseEntity.ts` の `HorseData`、能力値 0..100、`quirks`（ソラ傾向・ムチ反応）、`lateralBias`（モタれ）、`dataStatus: "sample" | "content"`
- 騎手: `src/jockey/JockeyEntity.ts` の `JockeyData`（抑え・追い・ムチ・バランス・リズム・察知 0..100）
- `index.json` に `jockeys: string[]`（省略可）
- コース: `src/racing/RaceCourse.ts` の `CourseData`（内ラチの直線/円弧セグメント、高低差点列、ゴール位置）。閉じていないレイアウトは例外。
