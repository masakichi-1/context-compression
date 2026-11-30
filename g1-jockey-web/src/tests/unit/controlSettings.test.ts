import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTROLS, loadControls, saveControls } from '../../controller/ControlSettings';

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  (globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
});
afterEach(() => delete (globalThis as { localStorage?: unknown }).localStorage);

describe('control settings (Phase 10-E)', () => {
  it('defaults when nothing is saved, and keeps what was saved', () => {
    expect(loadControls()).toEqual(DEFAULT_CONTROLS);
    saveControls({ tiltAngle: 22, tiltInvert: true, tiltAuto: true, feedback: 'off', commentary: 'voice' });
    expect(loadControls()).toEqual({ tiltAngle: 22, tiltInvert: true, tiltAuto: true, feedback: 'off', commentary: 'voice' });
    // an older save with the on/off switch
    store.set('g1jw.controls', JSON.stringify({ vibration: false }));
    expect(loadControls().feedback).toBe('off');
    store.set('g1jw.controls', JSON.stringify({ feedback: 'auto' }));
    expect(loadControls().feedback).toBe('on');
  });
  it('broken or out-of-range data falls back safely; no storage never throws', () => {
    store.set('g1jw.controls', '{oops');
    expect(loadControls()).toEqual(DEFAULT_CONTROLS);
    store.set('g1jw.controls', JSON.stringify({ tiltAngle: 500, tiltInvert: 'yes' }));
    expect(loadControls()).toEqual({ tiltAngle: 30, tiltInvert: false, tiltAuto: false, feedback: 'on', commentary: 'text' });
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(loadControls()).toEqual(DEFAULT_CONTROLS);
    expect(() => saveControls(DEFAULT_CONTROLS)).not.toThrow();
  });
});
