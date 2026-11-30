import { useEffect, useState } from 'react';
import type { DataRepository } from '../../data/DataRepository';
import { useApp } from '../appStore';
import { Button, Panel, ScreenHeader, Stat } from '../ds';
import css from '../screens.module.css';
import local from './career.module.css';
import { TRAINER_PROFILES } from '../../career/CareerWorld';
import { CENTER_LABEL, TRAINER_STYLE } from '../../career/CareerTypes';
import { CAREER_SLOT, continueCareer, saveManager, startCareer } from './careerSession';
import type { SaveListing } from '../../save/SaveManager';

/** The stables offered first: three 育てる人 (美浦 and 栗東). */
const RECOMMENDED_MASTERS = ['tr-1', 'tr-4', 'tr-6'];

export function CareerStart({ repo }: { repo: DataRepository }) {
  const { go, setCareer, touchCareer } = useApp();
  const [name, setName] = useState('新人騎手');
  // the first season on the real programme (2000–2026); 0 = the sample courses
  const [startYear, setStartYear] = useState(2026);
  const [master, setMaster] = useState('tr-1');
  const [allMasters, setAllMasters] = useState(false);
  const [existing, setExisting] = useState<SaveListing | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    saveManager()
      .list()
      .then((l) => setExisting(l.find((x) => x.slot === CAREER_SLOT) ?? null))
      .catch((e: unknown) => setError(`セーブデータを確認できません: ${e instanceof Error ? e.message : String(e)}`));
  }, []);

  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className={css.page}>
      <ScreenHeader
       
        title="キャリアモード"
        sub="新人騎手として、条件戦から重賞・GⅠを目指す。まずは所属厩舎の馬に乗ってデビュー。勝って名前を上げると、ほかの厩舎からも依頼が来て、強い馬に乗れるようになる。"
        actions={<Button variant="ghost" onClick={() => go('title')}>タイトルへ</Button>}
      />
      <div className={local.cols}>
        {existing && (
          <Panel tone="feature" title="続きから" i={0}>
            <div className={local.stats}>
              <Stat label="騎手" value={existing.playerName} size="lg" />
              <Stat label="時期" value={`第${Math.floor(existing.week / 52) + 1}年 ${(existing.week % 52) + 1}週`} size="lg" />
              <Stat label="通算" value={`${existing.rides}戦${existing.wins}勝`} size="lg" tone="gold" />
            </div>
            <div style={{ marginTop: 20 }}>
              <Button
                variant="primary"
                size="lg"
                disabled={busy}
                data-testid="career-continue"
                onClick={() =>
                  run(async () => {
                    const r = await continueCareer(repo);
                    if (!r) throw new Error('セーブデータが見つかりません');
                    setCareer(r.cm);
                    touchCareer(r.note);
                    go('career');
                  })
                }
              >
                続きから
              </Button>
            </div>
          </Panel>
        )}
        <Panel title="新しく始める" i={1}>
          <div className={css.formGrid}>
            <label className={css.field}>
              騎手名
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} data-testid="career-name" />
            </label>
            <label className={css.field}>
              開始年（JRA の実在 10 競馬場・2026 年の番組をその年に当てはめて開催）
              <select value={startYear} onChange={(e) => setStartYear(Number(e.target.value))} data-testid="career-year">
                {Array.from({ length: 27 }, (_, i) => 2026 - i).map((y) => (
                  <option key={y} value={y}>
                    {y}年
                  </option>
                ))}
                <option value={0}>サンプルコース（旧カレンダー）</option>
              </select>
            </label>
          </div>
          <fieldset className={local.masters} data-testid="career-master">
            <legend>師匠（所属厩舎）を選ぶ　デビューはここの馬から。あとから変えられません。</legend>
            <div className={local.masterRow}>
              {(allMasters ? [] : TRAINER_PROFILES.filter((t) => RECOMMENDED_MASTERS.includes(t.id))).map((t) => (
                <label key={t.id} className={`${local.master} ${local.masterWide} ${master === t.id ? local.picked : ''}`}>
                  <input type="radio" name="master" value={t.id} checked={master === t.id} onChange={() => setMaster(t.id)} />
                  <span>
                    <b>{t.name}</b> <em className={local.centerTag}>{CENTER_LABEL[t.center]}</em> <em>{TRAINER_STYLE[t.style].label}</em>
                    <small>{TRAINER_STYLE[t.style].blurb}</small>
                  </span>
                </label>
              ))}
            </div>
            {!allMasters && <p className={css.note}>はじめての人には「育てる人」がおすすめです。</p>}
            <Button type="button" size="sm" variant="ghost" onClick={() => setAllMasters((v) => !v)} data-testid="career-master-all">
              {allMasters ? 'おすすめだけにする' : `25人すべてから選ぶ（現在: ${TRAINER_PROFILES.find((t) => t.id === master)?.name ?? ''}）`}
            </Button>
            {allMasters &&
              (Object.keys(TRAINER_STYLE) as (keyof typeof TRAINER_STYLE)[]).map((style) => (
                <div key={style} className={local.masterGroup}>
                  <h3 className={local.h3}>{TRAINER_STYLE[style].label}　<span className={css.note}>{TRAINER_STYLE[style].blurb}</span></h3>
                  <div className={local.masterRow}>
                    {TRAINER_PROFILES.filter((t) => t.style === style).map((t) => (
                      <label key={t.id} className={`${local.master} ${master === t.id ? local.picked : ''}`}>
                        <input type="radio" name="master" value={t.id} checked={master === t.id} onChange={() => setMaster(t.id)} />
                        <b>{t.name}</b>
                        <em className={local.centerTag}>{CENTER_LABEL[t.center]}</em>
                      </label>
                    ))}
                  </div>
                </div>
              ))}
          </fieldset>
          <p className={css.note}>GⅠ ではその年の実際の勝ち馬（史実馬）が出走します。史実馬は強さ・毛色などだけを引き継ぎ、厩舎・馬主は架空です。</p>
          {existing && <p className={css.note}>新しく始めると、今のキャリアのセーブは上書きされます。</p>}
          <div style={{ marginTop: 16 }}>
            <Button
              variant={existing ? 'secondary' : 'primary'}
              size="lg"
              disabled={busy || !name.trim()}
              data-testid="career-new"
              onClick={() =>
                run(async () => {
                  setCareer(await startCareer(repo, name.trim(), startYear || undefined, master));
                  touchCareer('新しいキャリアを保存しました');
                  go('career');
                })
              }
            >
              新しく始める
            </Button>
          </div>
        </Panel>
      </div>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
