import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { ObjectiveDetail } from '#lib/objectives/objective-detail.ts';
import { ObjectiveProfileView } from '#lib/objectives/profile/objective-profile-view.ts';
import ObjectiveDetailHeader from '#lib/objectives-ui/ObjectiveDetailHeader.svelte';
import ObjectiveDescription from '#lib/objectives-ui/ObjectiveDescription.svelte';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';

const engineer = {
  name: 'Grace Hopper',
  avatarUrl: 'https://avatars.example.test/grace.png',
  source: 'jira-epic',
  inherited: false,
} as const;

describe('ObjectiveProfileView engineer', () => {
  it('names the engineer, flagging one taken from the idea', () => {
    expect(
      ObjectiveProfileView.engineer({ description: null, engineer }),
    ).toEqual({
      name: 'Grace Hopper',
      avatarUrl: 'https://avatars.example.test/grace.png',
      fromIdea: false,
    });
    expect(
      ObjectiveProfileView.engineer({
        description: null,
        engineer: { ...engineer, inherited: true },
      })?.fromIdea,
    ).toBe(true);
  });

  it('has no engineer when the tracker names none', () => {
    expect(
      ObjectiveProfileView.engineer({ description: null, engineer: null }),
    ).toBeNull();
  });
});

describe('ObjectiveProfileView description', () => {
  it('keeps the Markdown as stored', () => {
    expect(
      ObjectiveProfileView.description({
        description: '# Why\n\nBecause.',
        engineer: null,
      }),
    ).toBe('# Why\n\nBecause.');
  });

  it('treats a missing or blank description as none', () => {
    expect(
      ObjectiveProfileView.description({ description: null, engineer: null }),
    ).toBeNull();
    expect(
      ObjectiveProfileView.description({
        description: '  \n ',
        engineer: null,
      }),
    ).toBeNull();
  });
});

describe('ObjectiveDetail profile', () => {
  it('carries the stored engineer and description to the page', () => {
    const detail = new ObjectiveDetail({
      objective: SampleObjectives.epic(),
      profile: { description: 'Why', engineer },
    });

    expect(detail.engineer?.name).toBe('Grace Hopper');
    expect(detail.description).toBe('Why');
  });

  it('shows neither before a profile is read', () => {
    const detail = new ObjectiveDetail({ objective: SampleObjectives.epic() });

    expect(detail.engineer).toBeNull();
    expect(detail.description).toBeNull();
  });
});

describe('ObjectiveDescription', () => {
  const html = (source: string): string =>
    render(ObjectiveDescription, { props: { source } }).body;

  it('keeps raw HTML and script URLs as literal text', () => {
    const rendered = html(
      '<script>alert(1)</script>\n\n[go](javascript:alert(1))',
    );

    expect(rendered).toContain('&lt;script>alert(1)&lt;/script>');
    expect(rendered).not.toContain('<script>');
    expect(rendered).not.toContain('href="javascript:');
  });

  it('marks itself as the objective description', () => {
    expect(html('Why we build it')).toContain(
      'data-part="objective-description"',
    );
  });
});

describe('ObjectiveDetail profile read', () => {
  const objective = SampleObjectives.epic();

  it('treats a failed detail read as unread, showing no engineer row and no description', () => {
    const detail = new ObjectiveDetail({ objective, profile: null });

    expect(detail.profileRead).toBe(false);
    expect(detail.engineer).toBeNull();
    expect(detail.description).toBeNull();
  });

  it('treats a read with no engineer as read, so the header says No engineer', () => {
    const detail = new ObjectiveDetail({
      objective,
      profile: { description: null, engineer: null },
    });

    expect(detail.profileRead).toBe(true);
    expect(detail.engineer).toBeNull();
  });
});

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
