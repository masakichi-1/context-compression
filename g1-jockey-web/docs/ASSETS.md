# 素材台帳（仕様書 Phase 8 §9）

ゲームに含める3D・テクスチャ・音の素材と、その権利を記録する。**権利が確認できない素材は入れない。**

| ファイル | 内容 | 作者・配布元 | ライセンス | 商用 | 改変 | 表記 | 再配布 | 骨格 | アニメ |
|---|---|---|---|---|---|---|---|---|---|
| `public/assets/horses/horse.glb` | 競走馬（骨格41本・スキン・体格モーフ・毛色マスク・鞍/ゼッケン/腹帯/頭絡） | 本プロジェクト（`src/graphics/models/HorseModelBuilder.ts` からコードで生成、`npx vite-node scripts/buildModels.ts`） | 本プロジェクトのオリジナル | 可 | 可 | 不要 | 可 | あり | あり（stand/walk/trot/canter/gallop、各1完歩・GLB内蔵） |

## 生成手順

```bash
npx vite-node scripts/buildModels.ts   # public/assets/**/*.glb を再生成
```

モデルは断面のロフト（`src/graphics/models/Loft.ts`）で形を作り、骨の鎖からスキンウェイトを計算し、three.js の GLTFExporter で GLB に書き出す。
ゲームは GLTFLoader（`AssetManager`）で読み込む。読み込めない場合は記録して、従来の図形モデルで描画を続ける。

## 品質についての正直な注記

これらは**プロのモデラーによる写実的なモデルではない**。解剖学的な比率と骨格は持つが、筋肉の細部・毛並み・テクスチャはない。
同じ骨格名の規約（`HorseModelBuilder.ts` 冒頭）に合わせれば、ライセンスの確認できる既製モデルに差し替えられる。

## 調査したが使わなかった素材

| 候補 | 理由 |
|---|---|
| three.js リポジトリ `examples/models/gltf/Horse.glb` | 外部作品が出典で、商用利用を許すライセンスを確認できない |
| Quaternius（CC0）の馬・人物（Poly Pizza 配布） | ライセンスは問題ないが、配布サイトの Cloudflare ボット対策でこの環境から取得できない。利用者が手動で入手すれば差し替え可能 |
