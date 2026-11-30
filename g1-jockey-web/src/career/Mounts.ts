import type { CareerState, HorseClass, TrainerStyle, TrainingCenter } from './CareerTypes';

/**
 * お手馬: the horses the player rides regularly. A horse is one when the player is its 主戦 (the owner chose them) or
 * has ridden it at least twice. Worked out from the ride history and the horse list, so it needs no extra saved data.
 */
export interface Mount {
  horseId: string;
  name: string;
  horseClass: HorseClass;
  trainerName: string;
  style: TrainerStyle | null;
  center: TrainingCenter | null;
  /** The player is its 主戦. */
  main: boolean;
  rides: number;
  wins: number;
  places: number;
  /** Best finish with the player. */
  best: number | null;
  /** The race it runs in this week with the player, if any. */
  next: string | null;
  retired: boolean;
  /** 予後不良 */
  fatal: boolean;
}

export const REGULAR_RIDES = 2;

export function regularMounts(s: CareerState): Mount[] {
  const by = new Map<string, { rides: number; wins: number; places: number; best: number }>();
  for (const h of s.history) {
    const e = by.get(h.horseId) ?? { rides: 0, wins: 0, places: 0, best: 99 };
    e.rides++;
    if (h.place === 1) e.wins++;
    if (h.place <= 3) e.places++;
    e.best = Math.min(e.best, h.place);
    by.set(h.horseId, e);
  }
  const out: Mount[] = [];
  for (const h of s.horses) {
    const e = by.get(h.data.id);
    const main = h.mainJockeyId === s.playerId;
    if (!main && !(e && e.rides >= REGULAR_RIDES)) continue;
    if (h.retired && !e) continue;
    const t = s.trainers.find((x) => x.id === h.trainerId);
    const offer = s.offers.find((o) => o.horseId === h.data.id && o.status !== 'declined');
    out.push({
      horseId: h.data.id,
      name: h.data.name,
      horseClass: h.horseClass,
      trainerName: t?.name ?? '—',
      style: t?.style ?? null,
      center: t?.center ?? null,
      main,
      rides: e?.rides ?? 0,
      wins: e?.wins ?? 0,
      places: e?.places ?? 0,
      best: e ? e.best : null,
      next: offer ? s.races.find((r) => r.id === offer.raceId)?.name ?? null : null,
      retired: h.retired,
      fatal: h.fatal === true,
    });
  }
  // 主戦 first, then the most ridden; retired last
  return out.sort((a, b) => Number(a.retired) - Number(b.retired) || Number(b.main) - Number(a.main) || b.rides - a.rides || b.wins - a.wins);
}
