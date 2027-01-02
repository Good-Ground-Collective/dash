import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserRepositoryMemory } from '#lib/repository-picker/browser-repository-memory.ts';

const listed = ['orchard/app', 'orchard/sync'];

class Memory {
  static of(workspaceId: string): BrowserRepositoryMemory {
    return new BrowserRepositoryMemory({ workspaceId });
  }
}

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BrowserRepositoryMemory', () => {
  it('recalls the last choice of its own workspace', () => {
    Memory.of('one').remember('orchard/app');
    Memory.of('one').remember('orchard/sync');

    expect(Memory.of('one').recall(listed)).toBe('orchard/sync');
    expect(Memory.of('two').recall(listed)).toBe('');
  });

  it('recalls a choice only while it is listed', () => {
    Memory.of('one').remember('orchard/gone');

    expect(Memory.of('one').recall(listed)).toBe('');
  });
});
