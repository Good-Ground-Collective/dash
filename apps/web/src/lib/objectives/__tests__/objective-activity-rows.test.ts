import { describe, expect, it } from 'vitest';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';
import { ObjectiveActivityRows } from '#lib/objectives/objective-activity-rows.ts';
import { SampleActivity } from './support/sample-activity.ts';

describe('ObjectiveActivityRows.artifacts widths', () => {
  it('carries the declared widths, so a wide-only artifact is told from a compact one', () => {
    const rows = ObjectiveActivityRows.artifacts({
      artifacts: [
        SampleActivity.artifact({ widths: ['wide'] }),
        SampleActivity.artifact({ widths: ['compact'] }),
      ],
      waiting: [],
    });

    expect(rows.map((row) => row.widths)).toEqual([['wide'], ['compact']]);
    expect(
      rows.map((row) =>
        ArtifactsWording.opensInSheet({ artifacts: [row], phone: true }),
      ),
    ).toEqual([false, true]);
  });

  it('opens a wide-only document in the phone sheet, since a document reads at any width', () => {
    const [row] = ObjectiveActivityRows.artifacts({
      artifacts: [
        SampleActivity.artifact({ kind: 'document', widths: ['wide'] }),
      ],
      waiting: [],
    });

    expect(row?.kind).toBe('document');
    expect(
      ArtifactsWording.opensInSheet({ artifacts: [row!], phone: true }),
    ).toBe(true);
  });
});

describe('ObjectiveActivityRows.artifacts', () => {
  it('words each artifact as its title, agent, ticket, version and open comments', () => {
    const [row] = ObjectiveActivityRows.artifacts({
      artifacts: [SampleActivity.artifact()],
      waiting: [],
    });

    expect(row).toEqual({
      id: '10000000-0000-4000-8000-000000000001',
      title: 'Settings page',
      kind: 'html',
      meta: 'juniper · acme/app#11 · v2',
      thumbnailUrl: null,
      comments: '2 open',
      hasOpenComments: true,
      studioHref:
        '/questions/20000000-0000-4000-8000-000000000001?artifact=10000000-0000-4000-8000-000000000001',
      questionId: '20000000-0000-4000-8000-000000000001',
      variantKey: 'a',
      widths: ['compact', 'wide'],
    });
  });

  it('tells two artifacts of one question apart by their Studio links', () => {
    const rows = ObjectiveActivityRows.artifacts({
      artifacts: [
        SampleActivity.artifact(),
        SampleActivity.artifact({
          artifactId: '10000000-0000-4000-8000-000000000002',
        }),
      ],
      waiting: [],
    });

    expect(rows.map(({ studioHref }) => studioHref)).toEqual([
      '/questions/20000000-0000-4000-8000-000000000001?artifact=10000000-0000-4000-8000-000000000001',
      '/questions/20000000-0000-4000-8000-000000000001?artifact=10000000-0000-4000-8000-000000000002',
    ]);
  });

  it('says none are open for an artifact with no open comment', () => {
    const [row] = ObjectiveActivityRows.artifacts({
      artifacts: [SampleActivity.artifact({ openComments: 0 })],
      waiting: [],
    });

    expect(row?.comments).toBe('None open');
    expect(row?.hasOpenComments).toBe(false);
  });

  it('opens an artifact with no open question on its own page under Artifacts', () => {
    const [row] = ObjectiveActivityRows.artifacts({
      artifacts: [SampleActivity.artifact({ questionId: null })],
      waiting: [],
    });

    expect(row?.studioHref).toBe(
      '/artifacts/10000000-0000-4000-8000-000000000001',
    );
  });
});

describe('ObjectiveActivityRows.heading', () => {
  it('counts the artifacts and sums their open comments', () => {
    expect(ObjectiveActivityRows.heading(SampleActivity.of())).toEqual({
      count: 2,
      summary: '2 · 3 open comments',
    });
  });

  it('uses the singular for one open comment', () => {
    const heading = ObjectiveActivityRows.heading({
      artifacts: [SampleActivity.artifact({ openComments: 1 })],
      waiting: [],
    });

    expect(heading.summary).toBe('1 · 1 open comment');
  });
});

describe('ObjectiveActivityRows.waiting', () => {
  it('shows only the line that asks when a question carries detail', () => {
    const { waiting } = SampleActivity.of();
    const [row] = ObjectiveActivityRows.waiting({
      artifacts: [],
      waiting: waiting.map((question) => ({
        ...question,
        question: 'Call it x?\n\n- **Yes** works',
      })),
    });

    expect(row?.question).toBe('Call it x?');
  });

  it('carries the question, who asked it, its ticket and the card it opens', () => {
    expect(ObjectiveActivityRows.waiting(SampleActivity.of())).toEqual([
      {
        questionId: '20000000-0000-4000-8000-000000000001',
        needsYouItemId: '30000000-0000-4000-8000-000000000001',
        question: 'Tabs or sections?',
        agent: 'juniper',
        ticketLabel: 'acme/app#11',
        ticketUrl: 'https://github.com/acme/app/issues/11',
      },
    ]);
  });
});
