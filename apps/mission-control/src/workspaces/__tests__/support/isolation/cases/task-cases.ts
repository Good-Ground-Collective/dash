import { AgentArrangements } from '#src/workspaces/__tests__/support/isolation/arrangements/agent-arrangements.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';

/** Tasks, chats and research threads. */
export class TaskCases {
  static reads(): RouteCase[] {
    return [
      {
        route: 'GET /api/tasks/:taskId',
        call: (t) => ({ url: TaskCases.task(t.id(32)) }),
      },
      {
        route: 'GET /api/tasks/:taskId/commands',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/commands` }),
      },
      {
        route: 'GET /api/tasks/:taskId/transcript',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/transcript` }),
      },
      {
        route: 'GET /api/tasks/:taskId/images/:sha256',
        ownEmpty: 'an image holds no text',
        arrange: (stage) => AgentArrangements.storedImage(stage),
        call: (t) => ({
          url: `${TaskCases.task(t.id(32))}/images/${AgentArrangements.IMAGE_SHA}`,
        }),
      },
      {
        route: 'GET /api/tasks/settings',
        list: true,
        ownEmpty: 'settings hold ids only',
        call: () => ({ url: '/api/tasks/settings' }),
      },
      {
        route: 'GET /api/tasks/benches',
        list: true,
        call: () => ({ url: '/api/tasks/benches' }),
      },
      {
        route: 'GET /api/tasks/threads',
        list: true,
        call: () => ({ url: '/api/tasks/threads' }),
      },
      {
        route: 'GET /api/tasks/threads/:threadId',
        call: (t) => ({ url: TaskCases.thread(t.id(31)) }),
      },
    ];
  }

  static writes(): RouteCase[] {
    return [...TaskCases.chats(), ...TaskCases.threads()];
  }

  private static chats(): RouteCase[] {
    return [
      {
        route: 'POST /api/tasks/:taskId/messages',
        call: (t) => ({
          url: `${TaskCases.task(t.id(32))}/messages`,
          payload: { text: 'go on' },
        }),
      },
      {
        route: 'PATCH /api/tasks/:taskId/messages/:seq',
        call: (t) => ({
          url: `${TaskCases.task(t.id(32))}/messages/1`,
          payload: { text: 'changed' },
        }),
      },
      {
        route: 'POST /api/tasks/:taskId/interrupt',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/interrupt` }),
      },
      {
        route: 'PUT /api/tasks/:taskId/images/:sha256',
        call: (t) => ({
          url: `${TaskCases.task(t.id(32))}/images/${AgentArrangements.IMAGE_SHA}`,
          payload: AgentArrangements.IMAGE,
          headers: { 'content-type': 'image/png' },
        }),
      },
      {
        route: 'POST /api/tasks/:taskId/cancel',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/cancel` }),
      },
      {
        route: 'POST /api/tasks/:taskId/stop',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/stop` }),
      },
      {
        route: 'POST /api/tasks/:taskId/pause',
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/pause` }),
      },
      {
        route: 'POST /api/tasks/:taskId/resume',
        arrange: (stage) => AgentArrangements.pausedTask(stage),
        call: (t) => ({ url: `${TaskCases.task(t.id(32))}/resume` }),
      },
      {
        route: 'POST /api/tasks/:taskId/retry',
        call: (t) => ({
          url: `${TaskCases.task(t.id(35))}/retry`,
          payload: {},
        }),
      },
    ];
  }

  private static threads(): RouteCase[] {
    return [
      {
        route: 'PUT /api/tasks/settings',
        call: (t) => ({
          url: '/api/tasks/settings',
          payload: { defaultBenchId: t.id(14), benches: [] },
        }),
      },
      {
        route: 'POST /api/tasks',
        call: (t) => ({
          url: '/api/tasks',
          payload: {
            kind: 'research',
            question: 'what now?',
            benchId: t.id(14),
          },
        }),
      },
      {
        route: 'POST /api/tasks/threads/:threadId/follow-ups',
        call: (t) => ({
          url: `${TaskCases.thread(t.id(34))}/follow-ups`,
          payload: { question: 'and then?', benchId: t.id(14) },
        }),
      },
      {
        route: 'POST /api/tasks/threads/:threadId/answered',
        call: (t) => ({ url: `${TaskCases.thread(t.id(34))}/answered` }),
      },
    ];
  }

  private static task(id: string): string {
    return `/api/tasks/${id}`;
  }

  private static thread(id: string): string {
    return `/api/tasks/threads/${id}`;
  }
}
