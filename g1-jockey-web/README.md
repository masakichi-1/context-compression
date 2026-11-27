# G1 JOCKEY WEB

3D競馬騎手シミュレーション（開発中）。現在 **Phase 1（走行物理）完了**。詳細は `docs/`。

```bash
npm ci
npm run dev          # 開発用 物理検証ビュー
npm run check        # typecheck + unit/integration/simulation tests + build
npm run test:e2e     # Playwright（build 後）
npm run sim:solo     # 騎乗プラン × 馬 × コースの走破タイム表
npx vite-node scripts/benchPhysics.ts   # 物理パフォーマンス計測
```
