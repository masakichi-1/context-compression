import css from '../screens.module.css';
import { useApp } from '../appStore';

export function TitleScreen() {
  const go = useApp((s) => s.go);
  const last = useApp((s) => s.lastRace);
  return (
    <main className={css.page}>
      <h1 className={css.title}>G1 JOCKEY WEB</h1>
      <p className={css.lead}>騎手の判断で勝敗が変わる、3D競馬騎手シミュレーション</p>
      <div className={css.menu}>
        <button className={css.primary} onClick={() => go('setup')}>レースに出る</button>
        {last && <button className={css.secondary} onClick={() => go('result')}>前回のレース結果</button>}
        <button className={css.primary} onClick={() => go('careerStart')} data-testid="to-career-mode">キャリアモード</button>
        <button className={css.secondary} onClick={() => go('world')} data-testid="to-world">競馬の世界（2000–2026）</button>
        <button className={css.secondary} onClick={() => go('dev')}>開発用ツール</button>
      </div>
      <p className={css.note}>開発中のバージョンです。馬・騎手・コースはすべて架空の開発用サンプルデータ、3Dモデルは仮のものです。</p>
      <p className={css.note} data-testid="credits">
        馬の3Dモデル: “Horse Rig” by CreativeMachine（<a href="https://sketchfab.com/3d-models/bd71883bad9845389ef4ec2801004801" target="_blank" rel="noreferrer">Sketchfab</a>、
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）を本ゲームの骨格に合わせて改変。
      </p>
    </main>
  );
}
