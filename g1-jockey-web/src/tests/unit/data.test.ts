import { describe, expect, it } from 'vitest';
import horsesRaw from '../../../public/data/horses/sample-horses.json';
import toto from '../../../public/data/courses/sample-toto-turf.json';
import manifest from '../../../public/data/index.json';
import { DataRepository } from '../../data/DataRepository';
import { DataValidationError, parseCourse, parseHorse } from '../../data/Validation';

describe('Validation', () => {
  it('accepts the sample data', () => {
    for (const h of horsesRaw as unknown[]) expect(() => parseHorse(h)).not.toThrow();
    expect(parseCourse(toto).id).toBe('sample-toto-turf');
  });

  it('rejects out-of-range and missing fields with a readable path', () => {
    const bad = structuredClone((horsesRaw as unknown[])[0]) as Record<string, any>;
    bad.abilities.speed = 120;
    delete bad.name;
    try {
      parseHorse(bad);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(DataValidationError);
      const msg = (e as Error).message;
      expect(msg).toContain('abilities.speed');
      expect(msg).toContain('name');
    }
  });

  it('rejects a reversed distance range', () => {
    const bad = structuredClone((horsesRaw as unknown[])[0]) as Record<string, any>;
    bad.aptitudes.distance = { min: 3000, max: 1000 };
    expect(() => parseHorse(bad)).toThrow(DataValidationError);
  });
});

describe('DataRepository', () => {
  it('loads and validates every file in the manifest via an injected fetch', async () => {
    const files: Record<string, unknown> = {
      'data/index.json': manifest,
      'data/horses/sample-horses.json': horsesRaw,
      'data/courses/sample-toto-turf.json': toto,
      'data/courses/sample-nishihama-dirt.json': (await import('../../../public/data/courses/sample-nishihama-dirt.json')).default,
      'data/jockeys/sample-jockeys.json': (await import('../../../public/data/jockeys/sample-jockeys.json')).default,
    };
    const fetchJson = async (url: string) => {
      if (!(url in files)) throw new Error(`404 ${url}`);
      return files[url];
    };
    const repo = await DataRepository.load('data/', fetchJson);
    expect(repo.horses().length).toBe(3);
    expect(repo.course('sample-nishihama-dirt').direction).toBe('right');
    expect(() => repo.horse('nope')).toThrow(/unknown horse/);
    expect(repo.jockeys().map((j) => j.id)).toEqual(['sample-rookie', 'sample-veteran']);
  });

  it('propagates fetch and validation errors', async () => {
    await expect(DataRepository.load('data/', async () => { throw new Error('offline'); })).rejects.toThrow('offline');
    await expect(
      DataRepository.load('data/', async (u) => (u.endsWith('index.json') ? { horses: ['h.json'], courses: [] } : [{ id: 'x' }])),
    ).rejects.toThrow(DataValidationError);
  });

  it('rejects duplicate ids', async () => {
    const h = (horsesRaw as unknown[])[0];
    await expect(
      DataRepository.load('data/', async (u) => (u.endsWith('index.json') ? { horses: ['a.json', 'b.json'], courses: [] } : [h])),
    ).rejects.toThrow(/duplicate/);
  });
});
