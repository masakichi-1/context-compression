import { buildVenue, type BuiltCourse, type OfficialVenue, type ProfileData, type VenueSpec } from '../racing/VenueLayout';
import { browserFetchJson, type FetchJson } from './DataRepository';
import { parseCourse } from './Validation';

/**
 * JRA venues (Phase 9) at run time: `racecourses/index.json` lists the venue files; a venue is
 * built (fitted) the first time it is asked for, from its file, the official table and the
 * digitised elevation profiles, and kept.
 */
interface VenueIndex {
  official: string;
  profiles: string;
  venues: { id: string; name: string; file: string }[];
}

export class JraVenues {
  private readonly built = new Map<string, Promise<BuiltCourse[]>>();
  private readonly specs = new Map<string, Promise<VenueSpec>>();
  private shared: Promise<{ official: Record<string, OfficialVenue>; profiles: Record<string, Record<string, ProfileData>> }> | null = null;

  private constructor(
    private readonly baseUrl: string,
    readonly index: VenueIndex,
    private readonly fetchJson: FetchJson,
  ) {}

  static async load(baseUrl: string, fetchJson: FetchJson = browserFetchJson): Promise<JraVenues> {
    const index = (await fetchJson(`${baseUrl}racecourses/index.json`)) as VenueIndex;
    return new JraVenues(baseUrl, index, fetchJson);
  }

  /** All courses (every variant) of a venue, validated. */
  venue(id: string): Promise<BuiltCourse[]> {
    let p = this.built.get(id);
    if (!p) {
      const entry = this.index.venues.find((v) => v.id === id);
      if (!entry) return Promise.reject(new Error(`JraVenues: no venue ${id}`));
      this.shared ??= Promise.all([
        this.fetchJson(this.baseUrl + this.index.official),
        this.fetchJson(this.baseUrl + this.index.profiles),
      ]).then(([o, pr]) => ({
        official: (o as { venues: Record<string, OfficialVenue> }).venues,
        profiles: (pr as { venues: Record<string, Record<string, ProfileData>> }).venues,
      }));
      const spec = this.fetchJson(this.baseUrl + entry.file).then((x) => x as VenueSpec);
      this.specs.set(id, spec);
      p = Promise.all([this.shared, spec]).then(([sh, sp]) =>
        buildVenue(sp, sh.official[id]!, sh.profiles[id]!).map((b) => ({ ...b, data: parseCourse(b.data) })),
      );
      this.built.set(id, p);
    }
    return p;
  }

  /** The venue file (facilities and estimated shape data). */
  async spec(id: string): Promise<VenueSpec> {
    await this.venue(id);
    return this.specs.get(id)!;
  }
}
