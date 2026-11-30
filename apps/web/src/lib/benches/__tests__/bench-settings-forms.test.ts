import { describe, expect, it } from 'vitest';
import { BenchSettingsForms } from '#lib/benches/bench-settings-forms.ts';

class Posted {
  static form(fields: Record<string, string>): FormData {
    const data = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      data.set(name, value);
    }
    return data;
  }
}

describe('BenchSettingsForms change', () => {
  it.each([
    ['add', { kind: 'add', name: 'ollama' }],
    ['remove', { kind: 'remove', name: 'ollama' }],
    ['restore', { kind: 'restore', name: 'ollama' }],
  ])('reads a %s, trimming the name', (intent, edit) => {
    expect(
      BenchSettingsForms.change(
        Posted.form({ benchId: 'studio-mac', intent, name: '  ollama ' }),
      ),
    ).toEqual({ benchId: 'studio-mac', edit });
  });

  it('reads a reset', () => {
    expect(
      BenchSettingsForms.change(
        Posted.form({ benchId: 'studio-mac', intent: 'reset' }),
      ),
    ).toEqual({ benchId: 'studio-mac', edit: { kind: 'reset' } });
  });

  it.each([
    ['45', 45],
    [' 3600 ', 3600],
    ['', null],
  ])('reads the interval %j as %s', (seconds, expected) => {
    expect(
      BenchSettingsForms.change(
        Posted.form({ benchId: 'studio-mac', intent: 'interval', seconds }),
      ),
    ).toEqual({
      benchId: 'studio-mac',
      edit: { kind: 'interval', seconds: expected },
    });
  });

  it.each([
    ['an interval of 0', { intent: 'interval', seconds: '0' }],
    ['an interval over an hour', { intent: 'interval', seconds: '3601' }],
    ['a fractional interval', { intent: 'interval', seconds: '1.5' }],
    ['a word for an interval', { intent: 'interval', seconds: 'soon' }],
    ['an empty name', { intent: 'add', name: '   ' }],
    ['a name over 256 characters', { intent: 'add', name: 'x'.repeat(257) }],
    ['an unknown intent', { intent: 'delete-everything' }],
  ])('refuses %s', (_label, fields) => {
    expect(
      BenchSettingsForms.change(
        Posted.form({ benchId: 'studio-mac', ...fields }),
      ),
    ).toBeNull();
  });

  it('refuses a form with no bench', () => {
    expect(
      BenchSettingsForms.change(Posted.form({ intent: 'reset' })),
    ).toBeNull();
  });
});
