# 素材台帳（仕様書 Phase 8 §9）

ゲームに含める3D・テクスチャ・音の素材と、その権利を記録する。**権利が確認できない素材は入れない。**

| ファイル | 内容 | 作者・配布元 | ライセンス | 商用 | 改変 | 表記 | 再配布 | 骨格 | アニメ |
|---|---|---|---|---|---|---|---|---|---|
| `public/assets/horses/horse.glb` | 競走馬（骨格・スキン・体格モーフ・毛色マスク・鞍/ゼッケン/腹帯/頭絡・あぶみ革と鐙・手綱） | **馬体のメッシュ**: "Horse Rig" by **CreativeMachine**（https://sketchfab.com/3d-models/bd71883bad9845389ef4ec2801004801 、Objaverse 経由で取得）を本プロジェクトの骨格に付け替え（`scripts/retargetHorse.py`、`scripts/assets/horse_body*.bin`）。骨格・たてがみ・尾・馬具・歩法・毛色は本プロジェクト（`HorseModelBuilder.ts`、`npx vite-node scripts/buildModels.ts`） | 馬体: **CC BY 4.0**（https://creativecommons.org/licenses/by/4.0/）、その他: 本プロジェクトのオリジナル | 可 | 可（改変内容: 向き・大きさ・関節位置の合わせ込み、鞍の下の背中を下げ、き甲の両側を最大 6cm ふくらませ、蹄を接地、元の尾を除去、骨の重みを付け替え、遠景用に間引き。元のテクスチャは使わない） | **要**（作者名・出典・ライセンス・改変の旨） | 可（表記を保つ） | あり | あり（stand/walk/trot/canter/gallop、各1完歩・GLB内蔵） |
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

## 競馬場のテクスチャ（Phase 10-D）

ユーザーが用意した画像（バッチ04、リポジトリ `masakichi-1/g1-jockey-assets`）から `python3 scripts/buildVenueAssets.py` で作った。外部からのダウンロードはない。**画像の生成元ツールの利用条件はユーザー側で確認済みとして扱う**（本プロジェクトでは第三者のライセンス表示のない、ユーザー提供の素材として記録する）。

| ファイル（`public/assets/venue/`） | 元の画像 | 用途 | 改変 |
|---|---|---|---|
| `turf_a.jpg`、`turf_b.jpg`、`turf_c.jpg` | SRF-001、003、002 | 芝（3 種を混ぜる） | 中央を 1024px、継ぎ目なしに加工 |
| `ground.jpg` | SRF-011 | コース外の芝生 | 768px、継ぎ目なし |
| `dirt_a.jpg`、`dirt_b.jpg` | SRF-006、007 | ダート（砂と土） | 1024px、継ぎ目なし |
| `rake.jpg` | SRF-009 | 掃き目の線 | グレースケール、継ぎ目なし |
| `turf_n.jpg`、`dirt_n.jpg` | 上のタイルの明るさ | 法線マップ | 明るさから生成 |
| `facade_floor.jpg`、`facade_glass.jpg` | VNU-007 | スタンドの外壁（1 層分） | 切り出し |
| `roof_truss.jpg` | VNU-006 | 屋根の裏の鉄骨 | 中央を 1024px、継ぎ目なし |
| `concrete.jpg` | （手続きで生成） | コンクリート | なし |
| `roof_top.jpg` | （手続きで生成） | 屋根の上面 | なし |
| `crowd_seated.webp` | CRD-002 | 座席の観客（4 列） | 背景を抜き、列ごとに帯にする |
| `crowd_standing.webp` | CRD-005、006、007 | 立ち見の観客 | 背景を抜く |

Phase 8-4 の Poly Haven の芝・ダート（上の表の `textures/turf_*`、`dirt*`、`ground_grass.jpg`）は、新しいテクスチャが読み込めなかったときの代替として残す。新しいテクスチャが読み込めたときは取得しない。
CC BY 4.0 の表記（馬体の "Horse Rig"）は変更していない。

## 生成手順

```bash
npx vite-node scripts/buildModels.ts   # public/assets/**/*.glb を再生成
```

モデルは断面のロフト（`src/graphics/models/Loft.ts`）で形を作り、骨の鎖からスキンウェイトを計算し、three.js の GLTFExporter で GLB に書き出す。
ゲームは GLTFLoader（`AssetManager`）で読み込む。読み込めない場合は記録して、従来の図形モデルで描画を続ける。

## 馬体の付け替え（Phase 10-D）

写実的な馬の 3D モデルを、Hugging Face の Objaverse（Sketchfab の CC ライセンス付きモデル約 80 万点）から探し、CC BY 4.0 の "Horse Rig"（CreativeMachine）を採用した。
`scripts/retargetHorse.py` が、元の骨（ポーランド語の解剖名）の関節位置からゲームの骨格への回転・拡大・移動を求め、関節ごとの残りのずれを骨に沿って（表面上で滑らかにならして）補正し、骨の重みをゲームの骨へ移す。
馬具は `HorseModelBuilder.ts` の `wrapTack` で、古い体からの浮き量を保ったまま新しい体の表面へ移す。
候補として描画して比べたが使わなかったもの: "Arabian Horse"（georgesd、CC BY-SA。造形は最良だが台座付きの彫刻で骨なし、継承条件あり）、ほか 9 点（漫画調・輓馬・頭だけなど）。

## 品質についての正直な注記

Phase 10-D から、馬体は外部の写実的なモデル（上記）。騎手はまだコードで作った簡素なモデルで、**プロのモデラーによる写実的なモデルではない**。
騎手の顔は目・口などの造形がない簡素なもの（ゴーグルとヘルメットで大半が隠れる距離で見る前提）。
同じ骨格名の規約（`HorseModelBuilder.ts` 冒頭）に合わせれば、ライセンスの確認できる既製モデルに差し替えられる。

## 調査したが使わなかった素材

| 候補 | 理由 |
|---|---|
| three.js リポジトリ `examples/models/gltf/Horse.glb` | 外部作品が出典で、商用利用を許すライセンスを確認できない |
| Quaternius（CC0）の馬・人物（Poly Pizza 配布） | ライセンスは問題ないが、配布サイトの Cloudflare ボット対策でこの環境から取得できない。利用者が手動で入手すれば差し替え可能 |
