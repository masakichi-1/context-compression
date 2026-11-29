import { LENGTH_M, marginLabel } from './FinishJudge';
import type { RunnerResult } from './RaceResult';

/** A finish this close between two of the first three is sent to the 写真判定: up to アタマ差 (0.2 length). */
export const PHOTO_FINISH_LENGTHS = 0.2;

/** Is it a photo finish: a margin under アタマ差 between the first and second, or the second and third? */
export function isPhotoFinish(runners: readonly Pick<RunnerResult, 'place' | 'marginLengths' | 'time'>[]): boolean {
  return runners.some((r) => (r.place === 2 || r.place === 3) && Number.isFinite(r.time) && r.marginLengths < PHOTO_FINISH_LENGTHS);
}

export interface PhotoEntry {
  place: number;
  gate: number;
  name: string;
  /** How far the nose is behind the winner's at the line (m); 0 for the winner. */
  behind: number;
  /** Mean lane over the race (m from the rail), for the row the horse is drawn on. */
  lane: number;
  external: boolean;
}

export interface PhotoFrame {
  entries: PhotoEntry[];
  /** 着差 between the first and the second, e.g. ハナ. */
  label: string;
}

/** The horses of the finish photo: those within 6 m of the winner (at most six), with where their noses are. */
export function photoFrame(runners: readonly RunnerResult[]): PhotoFrame {
  const sorted = [...runners].filter((r) => Number.isFinite(r.time)).sort((a, b) => a.place - b.place);
  let behind = 0;
  const entries: PhotoEntry[] = [];
  for (const r of sorted) {
    behind += r.marginLengths * LENGTH_M;
    if (entries.length >= 6 || (entries.length > 0 && behind > 6)) break;
    entries.push({ place: r.place, gate: r.gate, name: r.horseName, behind, lane: r.meanLane, external: r.external });
  }
  const second = sorted[1];
  return { entries, label: second ? marginLabel(second.marginLengths) : '' };
}
