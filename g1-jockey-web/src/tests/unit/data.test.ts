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
    const { readFileSync } = await import('node:fs');
    const fetchJson = async (url: string) => JSON.parse(readFileSync(`public/${url}`, 'utf8')) as unknown;
    const repo = await DataRepository.load('data/', fetchJson);
    const files = manifest as { horses: string[]; courses: string[]; jockeys: string[] };
    expect(files.horses.length + files.courses.length + files.jockeys.length).toBeGreaterThan(4);
    expect(repo.horses().length).toBe(3 + 18);
    expect(repo.course('sample-nishihama-dirt').direction).toBe('right');
    expect(() => repo.horse('nope')).toThrow(/unknown horse/);
    expect(repo.jockeys().map((j) => j.id).slice(0, 2)).toEqual(['sample-rookie', 'sample-veteran']);
    expect(repo.jockeys().length).toBe(2 + 160);
    expect(repo.jockeys().every((j) => j.dataStatus === 'sample')).toBe(true);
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
