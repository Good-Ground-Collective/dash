import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';

/** Artifacts and their comments, Needs you items and agent questions. */
export class ArtifactCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/artifacts',
        list: true,
        call: () => ({ url: '/api/artifacts' }),
      },
      {
        route: 'GET /api/artifacts/:artifactId',
        call: (t) => ({ url: ArtifactCases.artifact(t.id(50)) }),
      },
      {
        route: 'GET /api/artifacts/:artifactId/comments',
        call: (t) => ({ url: `${ArtifactCases.artifact(t.id(50))}/comments` }),
      },
      {
        route: 'GET /api/needs-you',
        list: true,
        call: () => ({ url: '/api/needs-you' }),
      },
      {
        route: 'GET /api/needs-you/:id/question',
        ownEmpty: 'the state of a question names nobody',
        call: (t) => ({ url: `${ArtifactCases.item(t.id(42))}/question` }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [
      {
        route: 'POST /api/artifacts/:artifactId/comments',
        call: (t) => ({
          url: `${ArtifactCases.artifact(t.id(50))}/comments`,
          payload: { version: 1, variantKey: 'a', body: 'note' },
        }),
      },
      {
        route: 'POST /api/artifacts/:artifactId/comments/:commentId/resolve',
        call: (t) => ({
          url: `${ArtifactCases.artifact(t.id(50))}/comments/${t.id(52)}/resolve`,
        }),
      },
      {
        route: 'POST /api/needs-you/:id/dismiss',
        call: (t) => ({ url: `${ArtifactCases.item(t.id(56))}/dismiss` }),
      },
      {
        route: 'POST /api/needs-you/:id/answer',
        call: (t) => ({
          url: `${ArtifactCases.item(t.id(54))}/answer`,
          payload: {
            questionId: t.id(42),
            answers: [{ selected: ['yes'] }],
          },
        }),
      },
    ];
  }

  private static artifact(id: string): string {
    return `/api/artifacts/${id}`;
  }

  private static item(id: string): string {
    return `/api/needs-you/${id}`;
  }
}
