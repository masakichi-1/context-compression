# G1 JOCKEY WEB

3D競馬騎手シミュレーション（開発中）。現在 **Phase 5（レース統合）完了**: タイトルから1レースを走り、結果・騎乗評価・リプレイまで遊べます。詳細は `docs/`。

```bash
npm ci
npm run dev          # ゲーム（開発用ツールはタイトル画面から）
npm run check        # typecheck + unit/integration/simulation tests + build
npm run test:e2e     # Playwright（build 後）
npm run sim:solo     # 騎乗プラン × 馬 × コースの走破タイム表
npm run sim:balance -- 100   # 18頭レースを100回、脚質・勝ち馬の集計
npm run bench        # パフォーマンス計測
```
