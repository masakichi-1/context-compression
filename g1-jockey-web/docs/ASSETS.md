# 素材台帳（仕様書 Phase 8 §9）

ゲームに含める3D・テクスチャ・音の素材と、その権利を記録する。**権利が確認できない素材は入れない。**

| ファイル | 内容 | 作者・配布元 | ライセンス | 商用 | 改変 | 表記 | 再配布 | 骨格 | アニメ |
|---|---|---|---|---|---|---|---|---|---|
| `public/assets/horses/horse.glb` | 競走馬（骨格40本・スキン・体格モーフ・毛色マスク・鞍/ゼッケン/腹帯/頭絡・あぶみ革と鐙・手綱） | 本プロジェクト（`src/graphics/models/HorseModelBuilder.ts` からコードで生成、`npx vite-node scripts/buildModels.ts`） | 本プロジェクトのオリジナル | 可 | 可 | 不要 | 可 | あり | あり（stand/walk/trot/canter/gallop、各1完歩・GLB内蔵） |
| `public/assets/jockeys/jockey.glb` | 騎手（人型骨格24本・スキン1メッシュ＋遠景用簡略メッシュ、頭・顔・首・胴・腕・手・脚、ヘルメット＋帽子カバー、勝負服、白ズボン、ブーツ、手袋、ゴーグル、ムチ） | 本プロジェクト（`src/graphics/models/JockeyModelBuilder.ts` からコードで生成） | 本プロジェクトのオリジナル | 可 | 可 | 不要 | 可 | あり | 実行時の手続き的アニメーション（`JockeyAnimator.ts`、騎乗動作11種＋疲労・加減速・コーナー）。GLB内のクリップはなし |

## 外部素材（Phase 8-4 から）

すべて Poly Haven（https://polyhaven.com）の **CC0 1.0**（パブリックドメイン相当: 商用可・改変可・再配布可・表記不要）。
取得・縮小・変換は `python3 scripts/fetchAssets.py` で再現でき、取得元 URL と作者は `public/assets/SOURCES.json` に記録している（2026-11-27 取得）。

| ファイル | 元素材（作者） | 用途 | 改変 | 品質 |
|---|---|---|---|---|
| `textures/turf_detail.jpg`, `turf_normal.jpg` | Leafy Grass（Charlotte Baglioni） | 芝の細部（明るさと法線。色はシェーダで芝色に） | 1024px に縮小 | 写真素材。単体の色は競馬場の芝より黄色い |
| `textures/ground_grass.jpg` | Grass Ground（Charlotte Baglioni） | コース外の芝生 | 512px に縮小 | 同上 |
| `textures/dirt.jpg`, `dirt_normal.jpg` | Dirt（Charlotte Baglioni） | ダート | 1024px に縮小 | 写真素材 |
| `textures/leather.jpg`, `leather_normal.jpg` | Brown Leather（Rob Tuytel） | 鞍・頭絡・手綱の革の質感 | 512px に縮小 | 写真素材 |
| `textures/satin_normal.jpg` | Crepe Satin（colormass, Rico Cilliers） | 勝負服の布のしわ（予定） | 512px に縮小 | 写真素材 |
| `env/sky_1k.hdr` | Kloofendal 48d Partly Cloudy (Pure Sky)（Greg Zaal, Jarod Guest） | 環境光（IBL） | なし | HDRI |
| `env/sky_4k.jpg` | 同上の 4k HDR | 空の背景 | ACES で LDR に変換・4096×2048 | HDRI 由来 |

## 生成手順

```bash
npx vite-node scripts/buildModels.ts   # public/assets/**/*.glb を再生成
```

モデルは断面のロフト（`src/graphics/models/Loft.ts`）で形を作り、骨の鎖からスキンウェイトを計算し、three.js の GLTFExporter で GLB に書き出す。
ゲームは GLTFLoader（`AssetManager`）で読み込む。読み込めない場合は記録して、従来の図形モデルで描画を続ける。

## 品質についての正直な注記

これらは**プロのモデラーによる写実的なモデルではない**。解剖学的な比率と骨格は持つが、筋肉の細部・毛並み・テクスチャはない。
騎手の顔は目・口などの造形がない簡素なもの（ゴーグルとヘルメットで大半が隠れる距離で見る前提）。
同じ骨格名の規約（`HorseModelBuilder.ts` 冒頭）に合わせれば、ライセンスの確認できる既製モデルに差し替えられる。

## 調査したが使わなかった素材

| 候補 | 理由 |
|---|---|
| three.js リポジトリ `examples/models/gltf/Horse.glb` | 外部作品が出典で、商用利用を許すライセンスを確認できない |
| Quaternius（CC0）の馬・人物（Poly Pizza 配布） | ライセンスは問題ないが、配布サイトの Cloudflare ボット対策でこの環境から取得できない。利用者が手動で入手すれば差し替え可能 |
