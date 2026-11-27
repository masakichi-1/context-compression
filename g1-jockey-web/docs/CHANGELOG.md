# CHANGELOG

## 0.1.0 — Phase 0（技術基盤）+ Phase 1（走行物理）

### Phase 0
- Vite + React + TypeScript(strict) + Vitest + Playwright + Zod + Zustand + three（three は Phase 4 まで未使用）。
- `core/`: 固定時間ステップ（アキュムレータ、最大ステップ数制限）、注入可能クロック、型付き EventBus、Seed付き PRNG（sfc32, fork）、GameEngine（sim 60Hz / AI 15Hz / 描画分離）。
- データ駆動: `public/data` + Zod 検証 + DataRepository。
- CI: `.github/workflows/g1-jockey-web.yml`（typecheck / test / build / e2e）。

### Phase 1
- コース幾何（直線+円弧、左右回り、高低差、閉ループ検証）。
- 走行物理: v = L × f、加減速、臨界速度スタミナモデル、疲労、コーナリング（遠心負荷・膨らみ・距離ロス）、坂、馬場・適性。
- 単走ハーネス `SoloRun` と開発用物理検証ビュー。

### チューニング経緯
- 初期の線形スタミナ消費では「スタートから全力」が最速になり仕様の根幹（抑え→温存→仕掛け）に反したため、超線形消費に変更。
- 臨界速度が最高速に比例していたためスピード能力が長距離適性も兼ねてしまい、距離適性が出なかった → 臨界速度を持久力主体、リザーブをスピード/瞬発力主体に再構成。
- 道悪適性が速度上限のみに効き、同じ effort でかえって失速していた → 道悪コストにも適性を反映。

## 0.2.0 — Phase 2（騎手操作）

- 契約追加: `RiderInput`, `RaceContext`, `HorseMotorCommand.gripMultiplier / drive`, `HorseRaceState.composure / handFeel / focus`（いずれも追加のみ、既存フィールドの意味は不変）。
- データ追加: 馬 `quirks`（ソラ傾向・ムチ反応）、騎手データ（`public/data/jockeys`）。
- `controller/`: PlayerController（全操作の合成）, Reins / Whip / Rhythm / Balance, InputMapper（キーボード・タッチ共通）。
- `horse/`: HorseMind（折り合い・掛かり・ソラ）, HandFeelSensor（手応え）。
- `simulation/RiddenRun`（騎手付き単走）と スクリプト騎手。
- 開発用ビューにリアルタイム騎乗テスト（2Dデバッグ表示・タッチボタン）。

### チューニング経緯
- 落ち着いた馬でも普通のペースで掛かっていた（臨界速度超え自体を興奮要因にしていた）→ 「楽なペース（1.12×CS）」超過分のみを要因に。
- ムチが無意味だった（effort 1.0 で加速ブーストが効く余地がない）→ ムチは「疲れて気を抜きかけた馬の気力を戻す」作用に変更。根性が気力低下を軽減。
- ムチ連打が無害だった（スタミナに余裕のある馬）→ 慣れが閾値を超えると馬がふてくされて気力が落ちる。強すぎた初期値（1.5秒間隔で8秒損）を緩和。
- 抑えによる折り合い効果が弱かった → settleRate 0.12 → 0.3。

## 0.3.0 — Phase 3（18頭のレースAI）

- `racing/`: RaceManager（GameEngine の SimulationSystem。AI 15Hz / 物理 60Hz）、PackFormation（前の馬・横の余地・包まれ・追い抜き）、FinishJudge（ステップ内補間・着差ラベル）、OvertakingSystem、RaceResult（上がり3F・通過順・距離ロス等）。
- `physics/`: ContactModel（事前の進路遮断速度制限＋事後のめり込み解消、跳ね返りなし）、DraftingModel（スリップストリーム）。
- `ai/`: 知覚（視野・ノイズ）→ 戦術（位置取り・ペース判断・仕掛け）→ 進路（予測位置で候補レーン評価）→ 行動 → RiderInput。プレイヤーと同じ PlayerController を経由。
- 契約追加: `HorseMotorCommand.speedLimit`, `RaceContext.hasCover / duel`, 騎手 `style`。
- 騎乗心理: 壁（前に馬）で興奮が半減、競り合いで根性が効く、調子が速度・リザーブに影響。
- サンプル: 18頭のフィールドと18人のAI騎手（`scripts/generateSampleField.ts` で決定論的に生成、脚質間で能力平均を揃える）。
- 開発用ビュー: 18頭レース（1頭に騎乗 or 観戦、×1/×2/×4、結果表）。
- スクリプト: `npm run sim:balance -- N`（§16-4 集計）、`npm run bench`。

### チューニング経緯
- 各馬が枠のレーンのまま走り馬群ができなかった → 距離ロスを常時評価、横移動コストを下げ、待機中は前の馬の後ろ（壁・スリップストリーム）を好むように。
- 逃げ馬AIが自分を先頭と認識できず（順位ノイズ）、先頭で押し続けていた → 「前に馬がいない」は見えるのでノイズなしに。
- 先頭のペース判断が楽観的で毎回ハイペース → 実際のロス（掛かり・騎手負担・コーナー）を見込んだ均等ペースに。
- 追込が後方で前と離れてスリップストリームも壁も失っていた → 前の馬から離れすぎないよう抑えを緩める。
- 接触解消が密集時に収束しなかった（最大0.67mのめり込み）→ 毎パス並べ直し・最小めり込み軸で分離。
- 包まれ判定の横余地を 0.4m → 1.0m（前の馬を抜くのに必要な横移動量）に修正。

### 既知の課題
- 脚質バランス: 100レースで 逃げ20% / 先行36% / 差し42% / 追込2%（3着内: 52 / 110 / 119 / 19）。追込が不利。Phase 7 で調整。
- 同一馬の勝率が高い（100レース中32勝）: サンプル馬の能力差が調子の揺れより大きい。
