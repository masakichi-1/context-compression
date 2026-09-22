# Phase B: 実PR評価 — 最終レポート

対象パイプライン: Baseline / **E+CI**(=`dedup_budget_prcap_noschema_cilog`: dedup[修正済みtie-break] + token_budget +
pr_body_cap + no_schema_example + CI圧縮) / no-CI対照(`control_e_no_ci_log`)。モデル: gpt-5.6-luna。
トークン数はすべてプロバイダ実測(`usage_source=="provider"`)。0 APIエラー(168/168トライアル成功)。

新しい圧縮アルゴリズムは追加していません。dedup tie-break・token_budget・pr_body_cap・no_schema_example・CI圧縮の
ルールは一切変更していません(既存497テスト全通過、後述)。今回作成したのはデータアダプタ(`tools/build_real_pr_case.py`,
`tools/run_real_pr_phase5.py`)のみです。**プロダクションコード(`src/context_compression/*.py`)は一切変更していません。**

**追記(テスト健全性の再確認中に発見・修正):** 本レポート提出後、テスト健全性を再確認する過程で
`tests/test_e_ablation.py`のモックLLMクライアントに既存の(このセッションの変更とは無関係な)スレッド競合バグを
発見しました — `run_experiment`の並列実行(デフォルト`workers=4`)下で、ロックなしの`self.seen_no_schema += 1`
がまれにupdateを取りこぼし、テストが低確率で失敗することがありました(このセッション中に497passed×3回の後、
1回だけ失敗を確認)。`threading.Lock()`で修正し(テストコードのみ、プロダクションコード無変更)、
**5回連続の全テスト実行で497/497 passedを確認済みです。** 詳細はDEVLOG.mdを参照。

## 1. 実PR候補を収集

前回(phase2/3)はGitHub Actionsログが認証必須(403)でブロックされていました。今回、**GitLab CIの`/-/jobs/:id/raw`
Web経由ルート(認証不要)** を発見したことでブロックが解消し、4つのGitLabインスタンス
(gitlab.gnome.org / gitlab.freedesktop.org / gitlab.com / invent.kde.org)から
**23件の実PR候補**(マージ済み・独立取得のissueまたは実質的なMR本文・実CIログすべて取得可能)を確認しました。
詳細は [`real_pr_feasibility.md`](real_pr_feasibility.md) を参照。

このうち2件(pipewire!2935→v4l2フォーマット列挙処理の全面書き換え、libinput!1414→5ファイルにまたがる構造体リネーム)は、
単一の欠陥位置を誠実に定義できないほど巨大・拡散した変更だったため、今回の評価からは除外しました
(取得や認証の失敗ではなく、ケース設計上の判断です)。残り**21件**を評価に使用しました。

## 2. 有効評価件数

**21 PR、Baseline / E+CI / 対照 それぞれ 21件×2回 = 42トライアル/条件**(合計126)。CI圧縮率を実測するための
補助アーム(CI圧縮なしのE、`dedup_budget_prcap_noschema`)も同条件で42トライアル追加取得(合計168トライアル)。
**全て成功、APIエラー0件。**

## 3. Baseline input tokens

| | 値 |
|---|---:|
| mean | 39,836 |
| median | 16,866 |
| min | 2,946 |
| max | 139,910 |

実リポジトリの関連ファイル量は案件によって大きくばらつきます(fdroidserverの3案件は13万トークン超)。

## 4. E input tokens

E+CI(実測):

| | 値 |
|---|---:|
| mean | 5,997 |
| median | 5,746 |
| min | 2,898 |
| max | 8,799 |

## 5. Input reduction

**84.94%**(mean基準: (39,836 − 5,997) / 39,836)。

**これは合成データのE+CI(69.58%)より高い数字です。** 理由は把握しています: 合成データセットは圧縮機構ごとに
「効く」ように意図的に設計された小さな15ケースですが、実リポジトリでは無圧縮のBaseline自体が(token_budgetの
上限がないため)非常に大きな関連ファイル群を含むケースがあり(最大139,910トークン)、固定のtoken_budget(1,500,
推定トークン)・pr_body_cap(1,200文字)による相対的な削減率が実データでは合成データより大きくなっています。
**この84.94%はCI圧縮ではなくdedup+token_budget+pr_body_cap+no_schema_exampleの4機構だけによるもので、
CI圧縮の寄与は実測で0%でした**(CI圧縮あり/なしの補助アームを追加取得して直接比較: 21ケース全てでinput
tokensが完全に一致 — 詳細は「補足」の表とCI log reduction行を参照)。「実データで70%削減を達成しているか」への回答:
**このサンプルでは達成しています(84.94%)。** ただしこれは21件の実PRサンプルに固有の結果であり、
一般に70%を保証するものではありません。

## 6. Detection

| 条件 | Detection |
|---|---:|
| Baseline | 33/42 = 78.57% |
| **E+CI** | **32/42 = 76.19%** |
| 対照(CIなし) | 33/42 = 78.57% |

Baseline vs E+CI: 差 −2.38pp、95%区間 [−20.0, +15.4]、Fisher p=1.0 — **統計的に明確な差なし。**
実データでもEはDetectionを明確には悪化させていません。

個別に0/2だった案件: RPR-02(GNOME/nautilus sidebar shift/ctrl入れ替え; 全条件0/2 — コード上は入れ替わりが
明白でも、モデルは「意図された挙動」を知らないため欠陥と認識しにくい)、RPR-07(pipewire バッファ枯渇による
ストール; 全条件0/2 — ドメイン知識を要する複雑な並行性バグ)。E+CIのみ悪化した案件: RPR-19(gitlab-runnerの
proxy_exec分岐欠落; Baseline 2/2→E+CI 1/2→対照0/2 — 「コードが無いことを検知する」タイプの欠陥は、
圧縮で文脈が減ると悪化しやすい可能性)。

## 7. Strict Evidence

Strict Evidence(PR intent + CI result行 + confirmed related fileの全文、いずれもverbatim survival):

| 条件 | Strict Evidence |
|---|---:|
| Baseline | 42/42 = 100% |
| **E+CI** | **38/42 = 90.48%** |
| 対照(CIなし) | 0/42 = 0%(仕様通り: CIを送っていないためci_result項目が必ず欠落) |

Baseline vs E+CI: 差 −9.52pp、95%区間 [−22.1, +0.6]、Fisher p=0.116 — **事前登録した「明確な差」基準(区間が
0を含まない)では明確な差ではありません**(区間の上端が+0.6%とほぼ0に接している点は留意)。

**内訳(決定論的、ノイズではない):** 4トライアル全てが**RPR-15**(fdroidserver fastlane_subdir)と
**RPR-16**(fdroidserver sign_jar_errors)の2案件に集中し、各2回の反復とも同じ1項目が欠落していました
(いずれもdetectionはTrueのまま)。原因はtoken_budget(1,500推定トークン)がこれら大きな関連ファイルの全文を
削る場面と特定できます。**Previous(Broad) Evidence**(`case.required_evidence`)は今回すべてのケースで
意図的に空(`()`)にしています — 理由: 実PRでは「モデルに答えを教えてしまう」ことなく合成データのような
"droppable fact"を設計できないため、issueの文言をrequired_evidenceに転記するとプロンプトに答えを埋め込む
ことになり検出率を人為的に上げてしまいます。この判断は方法論としての選択であり、測定漏れではありません。

## 8. Cost reduction

実測トークンからの算出(`results/ci_log/phase2/20260921T181637Z/prices_gpt-5.6-luna.json` — list price、
このアカウントのinvoiceとは未照合、前フェーズと同じ価格ファイルを再利用):

| 基準 | E+CI vs Baseline |
|---|---:|
| COLD(条件間比較用) | **-75.22%** |
| AS-BILLED(参考、条件依存) | -68.5% |

詳細: [`cost.md`](cost.md) / [`cost.json`](cost.json)。

## 9. 70% / 99% / 60% 達成状況

| 目標 | 実データでの結果 | 判定 |
|---|---:|---|
| Input reduction 70% | 84.94% | **達成**(このサンプルで) |
| Quality retention 99%(Strict Evidenceで代理計測) | 90.48% | **未達**(baseline比で統計的に明確な劣化ではないが、99%には届いていない) |
| Cost reduction 60% | 75.22%(cold) / 68.5%(as-billed) | **達成**(このサンプルで、価格未確認) |

70/99/60はいずれも今回の結果だけで一般達成扱いにしません。21件という実PRサンプルに固有の結果です。

## 10. Overall verdict: **PASS(Strict Evidenceに限定的な留保あり)**

判定理由:
- 実PR証拠は十分に得られた(21件、168トライアル、APIエラー0件、GitLab CI raw-logルートで実データを取得)。
- Compression performance(Input reduction 84.94%)とCost(75.22%/68.5%)は目標を明確に上回る。
- Detectionはbaselineと統計的に有意差なし(悪化していない)。
- Strict Evidenceの低下(100%→90.48%)は統計的に「明確」ではなく(Fisher p=0.116、95%区間が0付近を含む)、
  発生源も2/21件・同一機構(token_budgetによる大きな関連ファイルの切り詰め)に特定できている。
- 「明確な品質劣化が確認された」(FAILの条件)には該当しないが、99%目標には届いておらず、限界として明記する。

## 11. 保存先

- `results/ci_log/phase5/20260922T055105Z/{final_report.md,summary.json,per_pr.csv,cost.json,cost.md}`
- ケースデータ(実データの由来を含む): `cases/RPR-*.json`, `case_build_manifest.json`
- 実行ログ: `runs/`(Baseline/E+CI/対照)、`runs_e_full_ci/`(CI圧縮率測定用の補助アーム)
- 実PR取得可能性の記録: `real_pr_feasibility.md`(新規、今回GitLab経由で解消したことを記載)
- 既存のphase2/3/4の結果は一切上書きしていません。

## 補足: CI log reductionの実測方法と結果

CI圧縮の効果だけを分離するため、E+CIと設定が同一で`ci_log`のみ`"full"`(無圧縮)にした補助アーム
(`dedup_budget_prcap_noschema` = E本来のCIなし版)を同じ21ケース×2回で追加取得しました(42トライアル、
エラー0件)。**結果: 21ケース全てで、無圧縮アームと圧縮アームのinput tokens(プロバイダ実測)が完全に
一致しました**(`sorted(full_ci_tokens) == sorted(compressed_ci_tokens)`をケースごとに確認、全21件で真)。
**CI log reduction = 0%(実測、この21件では)。**

理由は把握しています: `ci_log.py`の圧縮は「同一形式の行の繰り返し」を圧縮する既存ルールですが、今回使用した
実CIログ(GitLab CI job traceの末尾8,000文字、GNOME/libinput/pipewire/fdroidserver/kdeconnect-kdeなど)には、
合成データセット向けに設計されたような繰り返し行(例: 221行のPASSED行)がほとんど含まれていなかったため、
圧縮対象が実質ゼロだったと考えられます。**CI圧縮ルールが有効なのは特定の形状のログ(繰り返しの多いテスト出力)
に限られ、実世界のCIログ一般には拡張されない、というphase2の知見(hosted 7.02% / local 17.06%、いずれも
合成データの69.58%/97.52%を大きく下回る)を、今回はさらに極端な形で(0%)補強する結果です。**

## 補足: Synthetic結果との比較(混同しないための一覧)

| 指標 | Synthetic(過去) | Real PR(今回、21件) |
|---|---:|---:|
| Input reduction (E, CIなし) | 15.08% | 84.94%(CI圧縮の寄与は0%、次項参照) |
| Input reduction (E+CI) | 69.58% | **84.94%**(Eと同一 — CI圧縮の寄与が0%だったため) |
| CI log reduction | 97.52%(合成15ケース) | **0%**(実測、実CIログ21件で無圧縮/圧縮のinput tokensが完全一致) |
| Detection (E+CI) | 43/45 = 95.6% | 32/42 = 76.19% |
| Strict Evidence (E+CI) | 45/45 = 100% | 38/42 = 90.48% |
| Cost reduction (E+CI, cold) | -53.85%(合成) | **-75.22%**(実データ、価格未確認は共通) |

Input reductionが合成データより高い一方でCI reductionが実質ゼロなのは矛盾ではありません。今回のE+CIの削減の
主因はCI圧縮ではなく、「Baseline側の関連ファイル量が実データでは非常に大きい」ことに対してdedup+token_budget
+pr_body_cap+no_schema_exampleが効いていることにあり、これはBaselineとEの中身の違いから直接説明できます。
