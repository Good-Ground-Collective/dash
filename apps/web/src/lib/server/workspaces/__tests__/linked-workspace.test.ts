import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MyWorkspaces } from '#lib/api/workspaces/workspace-contracts.ts';
import {
  confirmedCodes,
  CountingFetch,
} from '#lib/server/__tests__/support/counting-fetch.ts';
import { RedirectCatcher } from '#lib/server/__tests__/support/redirect-catcher.ts';
import {
  ada,
  shellLoader,
  ShellVisit,
} from '#lib/server/__tests__/support/shell-visit.ts';
import {
  type LinkedWorkspaceLoadEvent,
  MissionControlLinkedWorkspace,
} from '#lib/server/workspaces/linked-workspace.ts';

const activeId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const strangerId = '33333333-3333-4333-8333-333333333333';

const workspaces: MyWorkspaces = {
  workspaces: [
    { id: activeId, name: 'First', role: 'owner', permissions: [] },
    { id: otherId, name: 'Second', role: 'member', permissions: [] },
  ],
  activeWorkspaceId: activeId,
};

class Visit {
  static of(props: {
    path: string;
    answer?: () => Response;
    isDataRequest?: boolean;
    method?: string;
    headers?: Record<string, string>;
  }): LinkedWorkspaceLoadEvent & { posted: unknown[] } {
    const posted: unknown[] = [];
    return {
      posted,
      url: new URL(`https://dash.example.test${props.path}`),
      isDataRequest: props.isDataRequest ?? false,
      request: new Request('https://dash.example.test/', {
        method: props.method ?? 'GET',
        headers: props.headers ?? {},
      }),
      fetch: async (input, init) => {
        posted.push({
          path: new URL(String(input)).pathname,
          method: init?.method,
          body: JSON.parse(String(init?.body)),
        });
        return props.answer?.() ?? new Response(null, { status: 204 });
      },
    };
  }

  static switchTo(workspaceId: string) {
    return {
      path: '/api/workspaces/active',
      method: 'POST',
      body: { workspaceId },
    };
  }
}

const linked = new MissionControlLinkedWorkspace({
  apiBaseUrl: 'https://api.example.test',
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('MissionControlLinkedWorkspace', () => {
  it('switches to the person’s other workspace and drops the name', async () => {
    const event = Visit.of({
      path: `/agents?session=s1&workspace=${otherId}&needsYou=open`,
    });

    await expect(
      RedirectCatcher.location(linked.open({ event, workspaces })),
    ).resolves.toBe('/agents?session=s1&needsYou=open');
    expect(event.posted).toEqual([Visit.switchTo(otherId)]);
  });

  it('switches someone acting in none of their workspaces', async () => {
    const event = Visit.of({ path: `/?workspace=${activeId}` });

    await RedirectCatcher.location(
      linked.open({
        event,
        workspaces: { ...workspaces, activeWorkspaceId: null },
      }),
    );

    expect(event.posted).toEqual([Visit.switchTo(activeId)]);
  });

  it.each([
    ['the active workspace', activeId],
    ['another person’s workspace', strangerId],
    ['no workspace at all', 'not-an-id'],
    ['an empty name', ''],
  ])(
    'drops the name of %s without switching or saying why',
    async (_of, id) => {
      const warned = vi.spyOn(console, 'warn');
      const event = Visit.of({ path: `/agents?workspace=${id}` });

      await expect(
        RedirectCatcher.location(linked.open({ event, workspaces })),
      ).resolves.toBe('/agents');
      expect(event.posted).toEqual([]);
      expect(warned).not.toHaveBeenCalled();
    },
  );

  it('drops the name when the switch fails, and warns', async () => {
    const warned = vi
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const event = Visit.of({
      path: `/?workspace=${otherId}`,
      answer: () => Response.json({ code: 'NOT_FOUND' }, { status: 404 }),
    });

    await expect(
      RedirectCatcher.location(linked.open({ event, workspaces })),
    ).resolves.toBe('/');
    expect(warned).toHaveBeenCalledOnce();
  });
});

describe('MissionControlLinkedWorkspace leaving the address as it is', () => {
  it.each([
    ['a client navigation or hover preload', { isDataRequest: true }],
    ['a form post', { method: 'POST' }],
    ['a prefetch', { headers: { 'sec-purpose': 'prefetch' } }],
    ['a prerender', { headers: { 'sec-purpose': 'prefetch;prerender' } }],
  ])('leaves %s alone', async (_what, visit) => {
    const event = Visit.of({ path: `/?workspace=${otherId}`, ...visit });

    await expect(linked.open({ event, workspaces })).resolves.toBeUndefined();
    expect(event.posted).toEqual([]);
  });

  it('keeps the name while the person’s workspaces are unknown', async () => {
    const event = Visit.of({ path: `/?workspace=${otherId}` });

    await expect(
      linked.open({ event, workspaces: null }),
    ).resolves.toBeUndefined();
    expect(event.posted).toEqual([]);
  });

  it('leaves an address naming no workspace alone', async () => {
    const event = Visit.of({ path: '/agents?needsYou=open' });

    await expect(linked.open({ event, workspaces })).resolves.toBeUndefined();
    expect(event.posted).toEqual([]);
  });
});

describe('MissionControlLinkedWorkspace in the shell load', () => {
  const second = '22222222-2222-4222-8222-222222222222';

  class Linked {
    static fetch(codes: { confirmed: boolean; remaining: number }) {
      return new CountingFetch({
        response: () => Response.json(ada),
        recoveryCodes: () => Response.json(codes),
        workspaces: () =>
          Response.json({
            workspaces: [{ id: second, name: 'Second', role: 'member' }],
            activeWorkspaceId: null,
          }),
      });
    }
  }

  it('switches before sending someone without codes to the codes step', async () => {
    const counter = Linked.fetch({ confirmed: false, remaining: 0 });

    const location = await RedirectCatcher.location(
      shellLoader.load(
        ShellVisit.event({
          fetch: counter.fetch,
          hasSessionCookie: true,
          path: `/agents?workspace=${second}`,
        }),
      ),
    );

    expect(location).toBe('/agents');
    expect(counter.paths).toContain('/api/workspaces/active');
  });

  it('redirects a path starting with // without leaving the site', async () => {
    const counter = Linked.fetch(confirmedCodes);

    await expect(
      RedirectCatcher.location(
        shellLoader.load(
          ShellVisit.event({
            fetch: counter.fetch,
            hasSessionCookie: true,
            path: '//evil.example/x?workspace=unknown',
          }),
        ),
      ),
    ).resolves.toBe('/.//evil.example/x');
  });

  it('keeps the name in the address for a signed-out visitor', async () => {
    const counter = Linked.fetch(confirmedCodes);

    await expect(
      shellLoader.load(
        ShellVisit.event({
          fetch: counter.fetch,
          hasSessionCookie: false,
          path: `/?workspace=${second}`,
        }),
      ),
    ).resolves.toMatchObject({ viewer: null });
    expect(counter.calls).toBe(0);
  });
});
