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
  it('restores the last choice of its own workspace', () => {
    Memory.of('one').remember('orchard/app');
    Memory.of('one').remember('orchard/sync');

    expect(Memory.of('one').restore({ repositories: listed, picked: '' })).toBe(
      'orchard/sync',
    );
    expect(Memory.of('two').restore({ repositories: listed, picked: '' })).toBe(
      '',
    );
  });

  it.each([
    { title: 'a listed choice', picked: 'orchard/app' },
    { title: 'a listed choice in another case', picked: 'Orchard/APP' },
  ])('keeps $title over the remembered one', ({ picked }) => {
    Memory.of('one').remember('orchard/sync');

    expect(Memory.of('one').restore({ repositories: listed, picked })).toBe(
      'orchard/app',
    );
  });

  it.each([
    { title: 'empty', picked: '' },
    { title: 'not listed', picked: 'orchard/gone' },
  ])(
    'falls back to the remembered one when the choice is $title',
    ({ picked }) => {
      Memory.of('one').remember('Orchard/Sync');

      expect(Memory.of('one').restore({ repositories: listed, picked })).toBe(
        'orchard/sync',
      );
    },
  );

  it('restores nothing when neither choice is listed', () => {
    Memory.of('one').remember('orchard/gone');

    expect(
      Memory.of('one').restore({
        repositories: listed,
        picked: 'orchard/old',
      }),
    ).toBe('');
  });
});
