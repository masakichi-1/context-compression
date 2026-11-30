import { Button, Icon, Panel, Stat } from '../ds';
import { useApp } from '../appStore';
import page from '../screens.module.css';
import css from './title.module.css';

const NEWS: { date: string; text: string }[] = [
  { date: '11.30', text: '写真判定を追加。接戦のゴールは、その瞬間の写真で着順を判定します。' },
  { date: '11.29', text: '手応えの円を刷新。反応・余力・揺れ・収縮で馬の状態を読めます。' },
  { date: '11.28', text: '左右の移動ボタンとムチを追加。スマホは傾きでも左右に動かせます。' },
];

const WEEKDAY = ['日', '月', '火', '水', '木', '金', '土'];
/** The picture's address in full: a CSS variable's url() is resolved against the stylesheet, not the page (the base is relative). */
const img = (name: string) => new URL(`${import.meta.env.BASE_URL}assets/ui/${name}.jpg`, document.baseURI).href;

export function TitleScreen() {
  const go = useApp((s) => s.go);
  const last = useApp((s) => s.lastRace);
  const now = new Date();
  const mine = last?.result.runners.find((r) => r.external);
  return (
    <main className={page.page}>
      <section className={css.hero} aria-label="G1 JOCKEY WEB">
        <div className={css.photo} style={{ backgroundImage: `url(${img('hero')})` }} aria-hidden="true" />
        <div className={css.shade} aria-hidden="true" />
        <div className={css.frame} aria-hidden="true" />
        <div className={css.titleBlock}>
          <div className={css.kicker}>3D競馬騎手シミュレーション</div>
          <h1 className={css.title}>
            G1 Jockey<small>WEB</small>
          </h1>
          <p className={css.sub}>騎手の判断ひとつで、勝敗が変わる。ゲートが開く瞬間から、ゴール板まで。</p>
        </div>
        <div className={css.cta}>
          <Button variant="primary" size="lg" onClick={() => go('setup')}>
            <Icon name="horseshoe" size={22} />
            レースに出る
          </Button>
          <Button variant="secondary" size="lg" onClick={() => go('careerStart')} data-testid="to-career-mode">
            <Icon name="trophy" size={22} />
            キャリアモード
          </Button>
        </div>
        <div className={css.gateline} aria-hidden="true" />
      </section>

      <div className={css.grid}>
        <div className={css.cards}>
          <button className={css.photoCard} style={{ ['--img' as string]: `url(${img('card-horse')})` }} onClick={() => go('careerStart')}>
            <span className={css.arrow}>
              <Icon name="chevron" size={20} />
            </span>
            <strong>
              <Icon name="helmet" size={26} />
              新人騎手から、GⅠへ
            </strong>
            <span>条件戦から重賞へ。厩舎と馬主の信頼を積み重ねるキャリア。</span>
          </button>
          <button className={css.photoCard} style={{ ['--img' as string]: `url(${img('card-race')})`, minHeight: 190 }} onClick={() => go('world')} data-testid="to-world">
            <span className={css.arrow}>
              <Icon name="chevron" size={20} />
            </span>
            <strong>
              <Icon name="globe" size={26} />
              競馬の世界（2000–2026）
            </strong>
            <span>名馬と重賞の歴史を、毎年の勝ち馬で眺める。</span>
          </button>
        </div>
        <div className={css.cards}>
          <Panel tone="feature" title="お知らせ" i={1}>
            <ul className={css.news}>
              {NEWS.map((n) => (
                <li key={n.text}>
                  <time>{n.date}</time>
                  <span>{n.text}</span>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel tone="quiet" i={2}>
            <p className={css.dateLine}>
              {now.getFullYear()}年{now.getMonth() + 1}月{now.getDate()}日（{WEEKDAY[now.getDay()]}）
            </p>
            <p className={page.note} style={{ margin: '6px 0 0' }}>
              コースと馬を選べば、すぐ騎乗できます。
            </p>
          </Panel>
          {last && mine && (
            <Panel title="前回のレース" i={3} actions={<Button variant="secondary" size="sm" onClick={() => go('result')}>前回のレース結果</Button>}>
              <div className={css.last}>
                <Stat label="着順" value={mine.place} unit="着" size="lg" tone="gold" />
                <Stat label="タイム" value={`${Math.floor(mine.time / 60)}:${(mine.time % 60).toFixed(1).padStart(4, '0')}`} size="lg" />
                <Stat label="着差" value={mine.margin || '—'} size="lg" />
              </div>
            </Panel>
          )}
        </div>
      </div>

      <button className={css.devLink} onClick={() => go('dev')}>
        <Icon name="wrench" size={16} />
        開発用ツール
      </button>
      <p className={css.fine}>開発中のバージョンです。馬・騎手・コースはすべて架空の開発用サンプルデータ、3Dモデルは仮のものです。</p>
      <p className={css.fine} data-testid="credits">
        馬の3Dモデル: “Horse Rig” by CreativeMachine（<a href="https://sketchfab.com/3d-models/bd71883bad9845389ef4ec2801004801" target="_blank" rel="noreferrer">Sketchfab</a>、
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>）を本ゲームの骨格に合わせて改変。
        フォント: Cormorant Garamond・Barlow Condensed（SIL Open Font License）。
      </p>
    </main>
  );
}
