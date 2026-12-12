import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import ObjectiveDetailHeader from '#lib/objectives-ui/ObjectiveDetailHeader.svelte';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';

describe('ObjectiveDetailHeader engineer row', () => {
  const objective = SampleObjectives.epic();
  const html = (
    profile: ConstructorParameters<typeof ObjectiveDetail>[0]['profile'],
  ) =>
    render(ObjectiveDetailHeader, {
      props: {
        detail: new ObjectiveDetail({ objective, profile }),
        titleId: 'title',
      },
    }).body;

  it('renders no engineer element when the detail read failed, yet still renders the header', () => {
    const body = html(null);

    expect(body).not.toContain('data-part="objective-engineer"');
    expect(body).not.toContain('No engineer');
    expect(body).toContain('data-part="objective-source"');
  });

  it('says No engineer when the read succeeded with none', () => {
    const body = html({ description: null, engineer: null });

    expect(body).toContain('data-part="objective-engineer"');
    expect(body).toContain('No engineer');
  });
});
