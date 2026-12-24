import { describe, expect, it } from 'vitest';
import { taskSettingsFormSchema } from '#lib/tasks/task-settings-forms.ts';

const attic = '30000000-0000-4000-8000-000000000002';
const desk = '30000000-0000-4000-8000-000000000004';

/** The form as posted: two benches at sensible limits, with `overrides` replacing posted fields. */
class Posted {
  static form(
    overrides: {
      defaultBenchId?: string;
      benchId?: string[];
      limits?: Partial<Record<string, string[]>>;
      loaded?: Partial<Record<string, string[]>>;
      maxSlots?: string[];
      loadedMaxSlots?: string[];
    } = {},
  ) {
    return {
      defaultBenchId: overrides.defaultBenchId ?? attic,
      benchId: overrides.benchId ?? [attic, desk],
      limits: {
        taskTimeLimitMinutes: ['30', '45'],
        chatSilenceLimitMinutes: ['60', '90'],
        chatIdleTimeoutMinutes: ['15', '5'],
        ...overrides.limits,
      },
      loaded: {
        taskTimeLimitMinutes: ['30', '30'],
        chatSilenceLimitMinutes: ['60', '60'],
        chatIdleTimeoutMinutes: ['15', '15'],
        ...overrides.loaded,
      },
      maxSlots: overrides.maxSlots ?? ['', '4'],
      loadedMaxSlots: overrides.loadedMaxSlots ?? ['', '4'],
    };
  }
}

describe('taskSettingsFormSchema', () => {
  it('turns the posted limits of each edited bench into whole minutes, leaving out benches left as loaded', () => {
    expect(taskSettingsFormSchema.parse(Posted.form())).toEqual({
      defaultBenchId: attic,
      benches: [
        {
          benchId: desk,
          taskTimeLimitMinutes: 45,
          chatSilenceLimitMinutes: 90,
          chatIdleTimeoutMinutes: 5,
        },
      ],
    });
  });

  it('reads None as no default bench', () => {
    const parsed = taskSettingsFormSchema.parse(
      Posted.form({ defaultBenchId: '' }),
    );

    expect(parsed.defaultBenchId).toBeNull();
  });

  it('accepts the ends of each range', () => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({
        limits: {
          taskTimeLimitMinutes: ['5', '480'],
          chatSilenceLimitMinutes: ['5', '480'],
          chatIdleTimeoutMinutes: ['1', '120'],
        },
      }),
    );

    expect(parsed.success).toBe(true);
  });
});

describe('taskSettingsFormSchema unchanged limits', () => {
  it('leaves out every bench whose limits are as loaded', () => {
    const parsed = taskSettingsFormSchema.parse(
      Posted.form({
        limits: {
          taskTimeLimitMinutes: ['30', '30'],
          chatSilenceLimitMinutes: ['60', '60'],
          chatIdleTimeoutMinutes: ['15', '15'],
        },
      }),
    );

    expect(parsed.benches).toEqual([]);
  });
});

describe('taskSettingsFormSchema refusals', () => {
  it.each([
    ['taskTimeLimitMinutes', '4'],
    ['taskTimeLimitMinutes', '481'],
    ['chatSilenceLimitMinutes', '4'],
    ['chatSilenceLimitMinutes', '481'],
    ['chatIdleTimeoutMinutes', '0'],
    ['chatIdleTimeoutMinutes', '121'],
    ['chatIdleTimeoutMinutes', '1.5'],
    ['chatIdleTimeoutMinutes', ''],
  ])('refuses %s of “%s”', (field, value) => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({ limits: { [field]: [value, value] } }),
    );

    expect(parsed.success).toBe(false);
  });

  it('refuses a bench that is missing a limit', () => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({ limits: { chatIdleTimeoutMinutes: ['15'] } }),
    );

    expect(parsed.success).toBe(false);
  });

  it('refuses a bench that is missing a loaded limit', () => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({ loaded: { chatIdleTimeoutMinutes: ['15'] } }),
    );

    expect(parsed.success).toBe(false);
  });

  it.each([['abc'], [''], ['1.5']])(
    'refuses a loaded limit of “%s”',
    (value) => {
      const parsed = taskSettingsFormSchema.safeParse(
        Posted.form({ loaded: { taskTimeLimitMinutes: [value, value] } }),
      );

      expect(parsed.success).toBe(false);
    },
  );

  it('refuses a default bench that is not a bench id', () => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({ defaultBenchId: 'not-a-bench' }),
    );

    expect(parsed.success).toBe(false);
  });
});

describe('taskSettingsFormSchema slots', () => {
  const asLoaded = {
    taskTimeLimitMinutes: ['30', '30'],
    chatSilenceLimitMinutes: ['60', '60'],
    chatIdleTimeoutMinutes: ['15', '15'],
  };

  it.each([
    ['a number for slots chosen', ['', '4'], ['6', '4'], 6],
    ['null for slots cleared', ['4', ''], ['', ''], null],
    [
      'one out of range, for Mission Control to refuse',
      ['', ''],
      ['33', ''],
      33,
    ],
  ])('sends %s', (_name, loadedMaxSlots, maxSlots, sent) => {
    const parsed = taskSettingsFormSchema.parse(
      Posted.form({ limits: asLoaded, maxSlots, loadedMaxSlots }),
    );

    expect(parsed.benches).toMatchObject([{ benchId: attic, maxSlots: sent }]);
  });

  it('leaves slots out of a bench whose limits alone were edited', () => {
    const parsed = taskSettingsFormSchema.parse(Posted.form());

    expect(parsed.benches[0]).not.toHaveProperty('maxSlots');
  });

  it('refuses a bench that is missing its slots', () => {
    const parsed = taskSettingsFormSchema.safeParse(
      Posted.form({ maxSlots: [''] }),
    );

    expect(parsed.success).toBe(false);
  });
});
