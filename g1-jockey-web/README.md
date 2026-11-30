# G1 JOCKEY WEB

3D競馬騎手シミュレーション（開発中）。**Phase 0〜7 を実装済み**: 1レースの騎乗、新人騎手から重賞・GⅠを目指すキャリアモード（ブラウザに自動保存）、リプレイ、騎乗評価。
仕様書 §19 の各完成条件の達成状況と残課題は `docs/COMPLETION_REVIEW.md` を参照（本番3Dモデルと実機での動作計測は未完了）。詳細は `docs/`。**画面デザインの見本（改修前後・PC/スマホ）は [`docs/ui/README.md`](docs/ui/README.md)**、方針は [`docs/UI_DESIGN.md`](docs/UI_DESIGN.md)。

```bash
npm ci
npm run dev          # ゲーム（開発用ツールはタイトル画面から）
npm run check        # typecheck + unit/integration/simulation tests + build
npm run test:e2e     # Playwright（build 後）
npm run sim:solo     # 騎乗プラン × 馬 × コースの走破タイム表
npm run sim:balance -- 100   # 18頭レースを100回、脚質・勝ち馬の集計
npx vite-node scripts/careerSim.ts 3   # キャリア3年分の進行を簡易モデルで検証
npm run bench        # パフォーマンス計測
```
