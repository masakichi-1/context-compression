# G1 JOCKEY WEB

3D競馬騎手シミュレーション（開発中）。現在 **Phase 6（キャリアモード）完了**: 1レースの騎乗に加え、新人騎手から重賞・GⅠを目指すキャリアモードを遊べます（ブラウザに自動保存）。詳細は `docs/`。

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
