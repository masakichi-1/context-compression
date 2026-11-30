import { Button, Panel, Stat } from '../ds';
import { useApp } from '../appStore';
import page from '../screens.module.css';
import css from './title.module.css';

const NEWS: { date: string; text: string }[] = [
  { date: '11.30', text: '写真判定を追加。接戦のゴールは、その瞬間の写真で着順を判定します。' },
  { date: '11.29', text: '手応えの円を刷新。反応・余力・揺れ・収縮で馬の状態を読めます。' },
  { date: '11.28', text: '左右の移動ボタンとムチを追加。スマホは傾きでも左右に動かせます。' },
];

const GATES: [string, string][] = [['#f4f4f0', '#111'], ['#141414', '#f4f4f0'], ['#d33b33', '#fff'], ['#2b66c9', '#fff'], ['#f2c92b', '#111'], ['#2f9b57', '#fff'], ['#ee8a2a', '#111'], ['#ec7fb0', '#111']];

const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];

export function TitleScreen() {
  const go = useApp((s) => s.go);
  const last = useApp((s) => s.lastRace);
  const now = new Date();
  const mine = last?.result.runners.find((r) => r.external);
  return (
    <main className={page.page}>
      <section className={css.hero} aria-label="G1 JOCKEY WEB">
        <div className={css.gates} aria-hidden="true">
          {GATES.map(([bg, fg], i) => (
            <span key={i} className={css.gate} style={{ background: bg, color: fg, height: `${64 + ((i * 37) % 5) * 7}px` }}>
              {i + 1}
            </span>
          ))}
        </div>
        <div className={css.turf} aria-hidden="true" />
        <div className={css.vignette} aria-hidden="true" />
        <div>
          <h1 className={page.title}>
            <span className={page.g1}>G1</span> JOCKEY WEB
          </h1>
          <p className={css.sub}>騎手の判断で勝敗が変わる、3D競馬騎手シミュレーション。</p>
        </div>
        <span />
        <div className={css.cta}>
          <Button variant="primary" size="lg" onClick={() => go('setup')}>
            レースに出る
          </Button>
          <Button variant="secondary" size="lg" onClick={() => go('careerStart')} data-testid="to-career-mode">
            キャリアモード
          </Button>
        </div>
      </section>

      <div className={css.grid}>
        <Panel title="今日" i={1}>
          <p className={css.dateLine}>
            {now.getFullYear()}年{now.getMonth() + 1}月{now.getDate()}日（{WEEKDAY[now.getDay()]}）
          </p>
          <p className={page.note} style={{ margin: '8px 0 0' }}>
            コースと馬を選んですぐ騎乗できます。キャリアでは条件戦から重賞・GⅠを目指します。
          </p>
        </Panel>
        <Panel title="お知らせ" i={2}>
          <ul className={css.news}>
            {NEWS.map((n) => (
              <li key={n.text}>
                <time>{n.date}</time>
                <span>{n.text}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>

      {last && mine && (
        <Panel title="前回のレース" i={3} actions={<Button variant="secondary" size="sm" onClick={() => go('result')}>前回のレース結果</Button>}>
          <div className={css.last}>
            <Stat label="着順" value={mine.place} unit="着" size="lg" tone="gold" />
            <Stat label="タイム" value={`${Math.floor(mine.time / 60)}:${(mine.time % 60).toFixed(1).padStart(4, '0')}`} size="lg" />
            <Stat label="着差" value={mine.margin || '—'} size="lg" />
          </div>
        </Panel>
      )}

      <nav className={css.nav} aria-label="メニュー">
        <button className={css.navCard} onClick={() => go('world')} data-testid="to-world">
          <strong>競馬の世界（2000–2026）</strong>
          <span>名馬と重賞の歴史を眺める</span>
        </button>
        <button className={css.navCard} onClick={() => go('dev')}>
          <strong>開発用ツール</strong>
          <span>検証・確認用</span>
        </button>
      </nav>

      <p className={css.fine}>開発中のバージョンです。馬・騎手・コースはすべて架空の開発用サンプルデータ、3Dモデルは仮のものです。</p>
      <p className={css.fine} data-testid="credits">
        馬の3Dモデル: “Horse Rig” by CreativeMachine（<a href="https://sketchfab.com/3d-models/bd71883bad9845389ef4ec2801004801" target="_blank" rel="noreferrer">Sketchfab</a>、
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）を本ゲームの骨格に合わせて改変。
      </p>
    </main>
  );
}
