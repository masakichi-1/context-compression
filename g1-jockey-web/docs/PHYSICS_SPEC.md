# PHYSICS_SPEC — 走行物理（Phase 1）

全定数は `src/config/PhysicsConfig.ts`。能力値は 0..100 を `n = 値/100` に正規化して使う。
単位: m, s, m/s, m/s²。シミュレーションは 60Hz 固定刻み。

## 1. 派生プロファイル（`HorseProfile.ts`）

| 量 | 式 | 標準馬（全能力60）|
|---|---|---|
| 最高速 vMax | (16.4 + 3.0·speedN)·(1 + 0.04·(condition−0.5)) | 18.2 m/s |
| 臨界速度 CS | 13.2 + 1.4·enduranceN + 0.3·(vMax − 16.4)（≤ vMax−0.8） | 14.6 m/s |
| 余力リザーブ | 350 + 100·enduranceN + 120·burstN + 250·speedN（m相当） | 632 |
| 最大加速 | 2.6 + 1.4·accelerationN | 3.44 m/s² |
| トップストライド | 7.2·(1 + 0.07·bias)、bias = strideN − pitchN | 7.2 m |

臨界速度は主に持久力、リザーブは主にスピード/瞬発力で決まる。
→ 短距離はスピード型、長距離は持久力型が有利になる（テストで検証）。

## 2. 速度 = ストライド × ピッチ（`GaitModel.ts`）

ギャロップ域（v ≥ 9 m/s）では強度 u∈[0,1] から
`L(u) = L0 + (Ltop−L0)·u^pL`, `f(u) = f0 + (ftop−f0)·u^pf`、pL = 1−0.35·bias, pf = 1+0.35·bias。
速度 v に対して二分法で u を求め、`L = v/f` として **v = L·f を厳密に保持**。
ストライド型は同じ速度でストライドが長くピッチが低い。疲労 F は Ltop を 12%·F、ftop を 5%·F 縮める。
9 m/s 未満は canter / trot / walk の固定ピッチ帯。

## 3. 縦方向（`HorsePhysics.step`）

```
cap    = gaitTop(F) × 馬場速度係数 × 坂速度係数        （スタミナ減少時は fadeCap、コーナーでは旋回上限）
target = effort × cap
aAvail = accelMax·(1−0.5F)·馬場加速係数·(1 − falloff·(v/vMax)²)·(1+boost) − g·grade·0.7·(1−0.4·powerN)
a      = clamp((target−v)/0.8, −1.6, aAvail)
```

`falloff = 0.8·(1 − 0.45·burstN)` — 瞬発力が高いほど高速域でも加速が落ちにくい。

## 4. スタミナ（`StaminaModel.ts`）— 臨界速度モデル

等価速度 `vEq = v·cost(馬場·坂) + 1.0·max(0,a) + 2.0·max(0, 旋回負荷−0.5)²`。
超過 e = max(0, vEq − CS)。

```
消費/秒 = metabolic × [ e + e³/3² + baseDrain·(vEq/CS)² ]
stamina -= 消費·dt / reserve        （増加項なし・0で下限）
```

- 超線形なので、最高速付近の走行は不釣り合いに高コスト → 「抑え」に価値がある。
- CS 以下の低負荷走行は baseDrain のみ（持久力が高いほど小さい）。
- `metabolicMultiplier`（≥0.5）は Phase 2 の掛かり・リズム不良を表すための入力。
- 残量 < 20% でトップスピード上限が CS×0.9 へ滑らかに低下（失速）。

## 5. 疲労（`FatigueModel.ts`）

`dF/dt = (1 − 0.5·fatigueResN)·[0.008·max(0, vEq/CS − 1) + 0.012·(1−stamina)^4]`、F∈[0,1]、レース中は回復しない。
影響: 加速 −50%·F、ストライド −12%·F、ピッチ −5%·F、横グリップ −30%·F（フォーム/バランス）。

## 6. コーナリング（`TurningModel.ts`）

`a_lat = v²·κ`, κ = 1/(R+lane)。許容 `aMax = (3.4 + 1.6·balanceN)·(1−0.3F)·馬場グリップ`。
負荷 = a_lat/aMax。負荷>1 で外へ膨らむ（(負荷−1)×4 m/s）、速度上限 √(1.15·aMax/κ)。
進行距離は内ラチ基準: `ds/dt = v_fwd · R/(R+lane)` → **外を回るほど距離ロス**（テストで解析値と一致を確認）。

## 7. 馬場・坂（`TerrainModel.ts`）

芝: 良 1.00 / 稍重 0.99 / 重 0.975 / 不良 0.96（速度係数）、コスト 1.00/1.03/1.07/1.11。
ダートは良でも芝より遅く（0.955）、湿っても遅くならない。
道悪適性とパワーが道悪ペナルティ（速度・コスト・加速）を ×0.6〜×1.4 でスケール。
坂は上りで速度上限・加速・コスト増、下りはコストのみ軽減（下限0.6）。

## 8. 横方向

`steer∈[−1,1]` × 横速度上限 `min(1.2+0.8·handlingN, 0.25·v)`、横加速 2 m/s² で追従。
ラチ（内外 0.6m）で停止。横移動中は前進成分 `√(v²−v_lat²)` のみ進行。

## 9. 未実装（後続 Phase）

- 馬同士の接触（ContactModel）・スリップストリーム（DraftingModel）: Phase 3
- 折り合い・掛かり・手応え・リズム・モタれ・ソラ: Phase 2（本モデルの `metabolicMultiplier` / `accelerationBoost` / `steer` を通じて作用させる予定）
- 根性（guts）・気性（temperament）は Phase 1 物理では未使用。

## 10. チューニング結果（`npm run sim:solo`, 仮想東都芝・良）

標準馬 2000m: 最適騎乗 ≈ 2:02.4、逃げ切り全力（effort 1.0）は ≈ 3 秒遅い。
最適な仕掛け地点は道中の抑え具合に依存（抑えるほど早めに動ける）。
