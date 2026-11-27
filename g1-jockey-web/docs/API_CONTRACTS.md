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
| `temperament`, `motivation`, `condition` | Phase 1 では入力値として保持のみ |
| `isBlocked`, `isOvertaking` | Phase 3 で設定（現状常に false） |

## HorseMotorCommand（コントローラ → 物理）

```ts
{ effort: 0..1, steer: -1..1, metabolicMultiplier?: >=0.5, accelerationBoost?: >=0 }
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
- 馬: `src/horse/HorseEntity.ts` の `HorseData`、能力値 0..100、`dataStatus: "sample" | "content"`
- コース: `src/racing/RaceCourse.ts` の `CourseData`（内ラチの直線/円弧セグメント、高低差点列、ゴール位置）。閉じていないレイアウトは例外。
