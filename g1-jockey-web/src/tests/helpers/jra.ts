import official from '../../../public/data/racecourses/jra-official.json';
import profiles from '../../../public/data/racecourses/profiles.json';
import tokyo from '../../../public/data/racecourses/tokyo.json';
import nakayama from '../../../public/data/racecourses/nakayama.json';
import niigata from '../../../public/data/racecourses/niigata.json';
import kyoto from '../../../public/data/racecourses/kyoto.json';
import hanshin from '../../../public/data/racecourses/hanshin.json';
import chukyo from '../../../public/data/racecourses/chukyo.json';
import sapporo from '../../../public/data/racecourses/sapporo.json';
import hakodate from '../../../public/data/racecourses/hakodate.json';
import fukushima from '../../../public/data/racecourses/fukushima.json';
import kokura from '../../../public/data/racecourses/kokura.json';
import { buildVenue, type BuiltCourse, type OfficialVenue, type ProfileData, type VenueSpec } from '../../racing/VenueLayout';

/** All ten JRA venues. */
export const VENUE_SPECS = [tokyo, nakayama, niigata, kyoto, hanshin, chukyo, sapporo, hakodate, fukushima, kokura] as unknown as VenueSpec[];
export const OFFICIAL = official.venues as unknown as Record<string, OfficialVenue>;
export const PROFILES = profiles.venues as unknown as Record<string, Record<string, ProfileData>>;

const cache = new Map<string, BuiltCourse[]>();
export function builtVenue(id: string): BuiltCourse[] {
  let b = cache.get(id);
  if (!b) {
    const spec = VENUE_SPECS.find((v) => v.id === id);
    if (!spec) throw new Error(`no venue ${id}`);
    b = buildVenue(spec, OFFICIAL[id]!, PROFILES[id]!);
    cache.set(id, b);
  }
  return b;
}
