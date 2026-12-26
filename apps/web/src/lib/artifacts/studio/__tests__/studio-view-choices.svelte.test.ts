import { describe, expect, it } from 'vitest';
import { StudioViewChoicesSvelte } from '#lib/artifacts/studio/studio-view-choices.svelte.ts';

describe('StudioViewChoicesSvelte', () => {
  it('announces a newer version while following the newest, until a new choice', () => {
    const choices = new StudioViewChoicesSvelte({ latest: 2 });

    choices.follow(2);
    expect(choices.updatedTo).toBeNull();
    choices.follow(3);
    expect(choices.updatedTo).toBe(3);
    choices.showWidth('wide');
    expect(choices.updatedTo).toBeNull();
    expect(choices.width).toBe('wide');
  });

  it('announces nothing while an earlier version is on show', () => {
    const choices = new StudioViewChoicesSvelte({ latest: 2 });

    choices.showVersion(1);
    choices.follow(3);

    expect(choices.viewing).toBe(1);
    expect(choices.updatedTo).toBeNull();
  });
});
