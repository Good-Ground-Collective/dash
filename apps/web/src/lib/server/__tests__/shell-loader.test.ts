import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  confirmedCodes,
  CountingFetch,
  unconfirmedCodes,
} from '#lib/server/__tests__/support/counting-fetch.ts';
import { RedirectCatcher } from '#lib/server/__tests__/support/redirect-catcher.ts';
import { MissionControlShellLoader } from '#lib/server/shell-loader.ts';
import {
  ada,
  build,
  lightCharacters,
  shellLoader,
  ShellVisit,
  shellWithoutViewer,
  waitingItem,
} from '#lib/server/__tests__/support/shell-visit.ts';
import { RecordingCookies } from '#lib/theme/__tests__/support/recording-cookies.ts';

describe('ShellLoader', () => {
  it('skips Mission Control when the visitor has no session cookie', async () => {
    const counter = new CountingFetch({ response: () => Response.json(null) });

    await expect(
      shellLoader.load(
        ShellVisit.event({ fetch: counter.fetch, hasSessionCookie: false }),
      ),
    ).resolves.toEqual(shellWithoutViewer);
    expect(counter.calls).toBe(0);
  });

  it('returns the viewer Mission Control reports', async () => {
    const viewer = { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' };
    const counter = new CountingFetch({
      response: () => Response.json({ user: viewer }),
    });

    await expect(ShellVisit.loadSignedIn(counter)).resolves.toEqual({
      viewer: {
        ...viewer,
        theme: 'characters',
        colorMode: null,
        timeZone: 'America/New_York',
      },
      workspaces: { workspaces: [], activeWorkspaceId: null },
      recoveryCodes: confirmedCodes,
      needsYou: [],
      appearance: lightCharacters,
      sidebar: 'collapsed',
      build,
    });
  });
});

describe('ShellLoader sidebar', () => {
  it('renders the sidebar the browser last chose', async () => {
    const counter = new CountingFetch({ response: () => Response.json(null) });
    const cookies = new RecordingCookies({
      values: { 'dash-sidebar': 'expanded' },
    });

    await expect(
      shellLoader.load(
        ShellVisit.event({
          fetch: counter.fetch,
          hasSessionCookie: false,
          cookies,
        }),
      ),
    ).resolves.toMatchObject({ sidebar: 'expanded' });
  });
});

describe('ShellLoader appearance', () => {
  it('renders in the viewer’s saved mode and mirrors it into the cookie', async () => {
    const counter = new CountingFetch({
      response: () =>
        Response.json({
          user: {
            id: 'u1',
            name: 'Ada',
            email: 'ada@example.com',
            theme: 'characters',
            colorMode: 'dark',
          },
        }),
    });
    const cookies = new RecordingCookies({ values: { 'dash-mode': 'light' } });
    const event = ShellVisit.event({
      fetch: counter.fetch,
      hasSessionCookie: true,
      cookies,
    });

    const data = await shellLoader.load(event);

    expect(data.appearance).toEqual({ theme: 'characters', mode: 'dark' });
    expect(event.locals.themePreference).toEqual(data.appearance);
    expect(cookies.written).toEqual(
      new Map([
        ['dash-theme', 'characters'],
        ['dash-mode', 'dark'],
      ]),
    );
  });
});

describe('ShellLoader failures', () => {
  it('falls back to no viewer when Mission Control fails', async () => {
    const counter = new CountingFetch({
      response: () => new Response('down', { status: 503 }),
    });

    await expect(ShellVisit.loadSignedIn(counter)).resolves.toEqual(
      shellWithoutViewer,
    );
    expect(counter.calls).toBe(4);
  });

  it('refuses an API base URL that is not a URL', () => {
    expect(
      () => new MissionControlShellLoader({ apiBaseUrl: 'not a url', build }),
    ).toThrow();
  });
});

describe('ShellLoader recovery codes', () => {
  it('sends a viewer without confirmed codes to the codes step', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      recoveryCodes: () => Response.json(unconfirmedCodes),
    });

    await expect(
      RedirectCatcher.location(
        ShellVisit.loadSignedIn(counter, { pathname: '/settings' }),
      ),
    ).resolves.toBe('/setup/recovery-codes');
  });

  it('sends a viewer without confirmed codes to the codes step on a data request too', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      recoveryCodes: () => Response.json(unconfirmedCodes),
    });

    await expect(
      RedirectCatcher.location(
        ShellVisit.loadSignedIn(counter, {
          pathname: '/settings',
          isDataRequest: true,
        }),
      ),
    ).resolves.toBe('/setup/recovery-codes');
  });

  it('renders the codes step itself for that viewer', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      recoveryCodes: () => Response.json(unconfirmedCodes),
    });

    const data = await ShellVisit.loadSignedIn(counter, {
      pathname: '/setup/recovery-codes',
    });

    expect(data.recoveryCodes).toEqual(unconfirmedCodes);
  });
});

describe('ShellLoader recovery code failures', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('drops the status quietly for an expired session cookie', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const counter = new CountingFetch({
      response: () => Response.json(null),
      recoveryCodes: () =>
        Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }),
    });

    const data = await ShellVisit.loadSignedIn(counter);

    expect(data.viewer).toBeNull();
    expect(data.recoveryCodes).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('lets the viewer through when Mission Control can’t report codes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      recoveryCodes: () => new Response('down', { status: 503 }),
    });

    const data = await ShellVisit.loadSignedIn(counter);

    expect(data.viewer?.name).toBe('Ada');
    expect(data.recoveryCodes).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe('ShellLoader needs you', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('loads the open items with the shell so the count is right on first paint', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      needsYou: () => Response.json({ items: [waitingItem] }),
    });

    const data = await ShellVisit.loadSignedIn(counter);

    expect(data.needsYou).toHaveLength(1);
    expect(counter.paths).not.toContain('/api/agents/sessions');
    expect(data.needsYou?.[0]).toMatchObject({
      where: { harness: 'claude-code', machine: 'studio-mini' },
      id: waitingItem.id,
      kind: 'needs_input',
      question: { text: 'Which outbox path?' },
      openedAt: new Date('2026-11-27T12:00:00.000Z'),
    });
  });

  it('shows nothing for a session cookie Mission Control no longer knows', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(null),
      needsYou: () => Response.json({ items: [waitingItem] }),
    });

    const data = await ShellVisit.loadSignedIn(counter);

    expect(data.needsYou).toEqual([]);
    expect(counter.paths).toContain('/api/needs-you');
  });
});

describe('ShellLoader GitHub feed', () => {
  it('does not read the GitHub feed, since nothing in the shell counts from it', async () => {
    const counter = new CountingFetch({ response: () => Response.json(ada) });

    await ShellVisit.loadSignedIn(counter);

    expect(counter.paths).not.toContain('/integrations/github/feed');
  });
});

describe('ShellLoader needs you on a data request', () => {
  it('makes no Needs you or sessions request on a data request, and says so with null', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(ada),
      needsYou: () => Response.json({ items: [waitingItem] }),
    });

    const data = await ShellVisit.loadSignedIn(counter, {
      isDataRequest: true,
    });

    expect(data.needsYou).toBeNull();
    expect(data.viewer?.name).toBe('Ada');
    expect(counter.paths).not.toContain('/api/needs-you');
    expect(counter.paths).not.toContain('/api/agents/sessions');
  });

  it('answers a signed-out data request with an empty list, not null, and no viewer', async () => {
    const counter = new CountingFetch({
      response: () => Response.json(null),
      needsYou: () => Response.json({ items: [waitingItem] }),
    });

    const data = await shellLoader.load(
      ShellVisit.event({
        fetch: counter.fetch,
        hasSessionCookie: false,
        isDataRequest: true,
      }),
    );

    expect(data.needsYou).toEqual([]);
    expect(data.viewer).toBeNull();
    expect(counter.paths).not.toContain('/api/needs-you');
    expect(counter.paths).not.toContain('/api/agents/sessions');
  });
});

describe('ShellLoader linked workspace', () => {
  const secondId = '22222222-2222-4222-8222-222222222222';

  class Linked {
    static fetch(codes: { confirmed: boolean; remaining: number }) {
      return new CountingFetch({
        response: () => Response.json(ada),
        recoveryCodes: () => Response.json(codes),
        workspaces: () =>
          Response.json({
            workspaces: [{ id: secondId, name: 'Second', role: 'member' }],
            activeWorkspaceId: null,
          }),
      });
    }
  }

  it('switches before sending someone without codes to the codes step', async () => {
    const counter = Linked.fetch(unconfirmedCodes);

    const location = await RedirectCatcher.location(
      ShellVisit.loadSignedIn(counter, {
        path: `/agents?workspace=${secondId}`,
      }),
    );

    expect(location).toBe('/agents');
    expect(counter.paths).toContain('/api/workspaces/active');
  });

  it('redirects a path starting with // without leaving the site', async () => {
    const counter = Linked.fetch(confirmedCodes);

    await expect(
      RedirectCatcher.location(
        ShellVisit.loadSignedIn(counter, {
          path: '//evil.example/x?workspace=unknown',
        }),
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
          path: `/?workspace=${secondId}`,
        }),
      ),
    ).resolves.toMatchObject({ viewer: null });
    expect(counter.calls).toBe(0);
  });
});
