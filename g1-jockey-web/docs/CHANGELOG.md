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
