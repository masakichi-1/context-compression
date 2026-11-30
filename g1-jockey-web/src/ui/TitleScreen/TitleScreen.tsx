import css from '../screens.module.css';
import { useApp } from '../appStore';

export function TitleScreen() {
  const go = useApp((s) => s.go);
  const last = useApp((s) => s.lastRace);
  return (
    <main className={css.page}>
      <section className={css.hero}>
        <h1 className={css.title}>
          <span className={css.g1}>G1</span> JOCKEY WEB
        </h1>
        <p className={css.lead}>騎手の判断で勝敗が変わる、3D競馬騎手シミュレーション</p>
      </section>
      <div className={css.menu}>
        <button className={`${css.menuCard} ${css.main}`} onClick={() => go('setup')}>
          <span className={css.ico} aria-hidden="true">🏇</span>
          <strong>レースに出る</strong>
          <small>コースと馬を選んですぐ騎乗</small>
        </button>
        {last && (
          <button className={css.menuCard} onClick={() => go('result')}>
            <span className={css.ico} aria-hidden="true">🏁</span>
            <strong>前回のレース結果</strong>
            <small>着順・評価・リプレイ</small>
          </button>
        )}
        <button className={css.menuCard} onClick={() => go('careerStart')} data-testid="to-career-mode">
          <span className={css.ico} aria-hidden="true">🏆</span>
          <strong>キャリアモード</strong>
          <small>騎手として依頼を受け、信頼を積み重ねる</small>
        </button>
        <button className={css.menuCard} onClick={() => go('world')} data-testid="to-world">
          <span className={css.ico} aria-hidden="true">🌏</span>
          <strong>競馬の世界（2000–2026）</strong>
          <small>名馬と重賞の歴史を眺める</small>
        </button>
        <button className={css.menuCard} onClick={() => go('dev')}>
          <span className={css.ico} aria-hidden="true">🛠</span>
          <strong>開発用ツール</strong>
          <small>検証・確認用</small>
        </button>
      </div>
      <p className={css.note}>開発中のバージョンです。馬・騎手・コースはすべて架空の開発用サンプルデータ、3Dモデルは仮のものです。</p>
      <p className={css.note} data-testid="credits">
        馬の3Dモデル: “Horse Rig” by CreativeMachine（<a href="https://sketchfab.com/3d-models/bd71883bad9845389ef4ec2801004801" target="_blank" rel="noreferrer">Sketchfab</a>、
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）を本ゲームの骨格に合わせて改変。
      </p>
    </main>
  );
}
