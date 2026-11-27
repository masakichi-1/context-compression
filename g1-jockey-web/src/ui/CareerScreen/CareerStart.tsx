import { useEffect, useState } from 'react';
import type { DataRepository } from '../../data/DataRepository';
import { useApp } from '../appStore';
import css from '../screens.module.css';
import { CAREER_SLOT, continueCareer, saveManager, startCareer } from './careerSession';
import type { SaveListing } from '../../save/SaveManager';

export function CareerStart({ repo }: { repo: DataRepository }) {
  const { go, setCareer, touchCareer } = useApp();
  const [name, setName] = useState('新人騎手');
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
      <h1>キャリアモード</h1>
      <p className={css.lead}>新人騎手として、条件戦から重賞・GⅠを目指す。所属厩舎の馬から乗り始め、結果と騎乗内容で信頼を得よう。</p>
      {existing && (
        <section className={css.panel}>
          <p>
            続きから: {existing.playerName} ・ 第{Math.floor(existing.week / 52) + 1}年 {(existing.week % 52) + 1}週 ・ {existing.rides}戦{existing.wins}勝
          </p>
          <button
            className={css.primary}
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
          </button>
        </section>
      )}
      <section className={css.panel}>
        <label className={css.field}>
          騎手名
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} data-testid="career-name" style={{ font: 'inherit', padding: 8 }} />
        </label>
        <p className={css.note}>{existing ? '新しく始めると、今のキャリアのセーブは上書きされます。' : ''}</p>
        <button
          className={css.primary}
          disabled={busy || !name.trim()}
          data-testid="career-new"
          onClick={() =>
            run(async () => {
              setCareer(await startCareer(repo, name.trim()));
              touchCareer('新しいキャリアを保存しました');
              go('career');
            })
          }
        >
          新しく始める
        </button>
      </section>
      {error && <p role="alert">{error}</p>}
      <button className={css.secondary} onClick={() => go('title')}>タイトルへ</button>
    </main>
  );
}
