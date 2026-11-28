import { EnvironmentBuildStamp } from '#lib/build/build-stamp.ts';
import {
  MissionControlShellLoader,
  type ShellLoadEvent,
} from '#lib/server/shell-loader.ts';
import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';
import { RecordingCookies } from '#lib/theme/__tests__/support/recording-cookies.ts';

export const confirmedCodes = { confirmed: true, remaining: 10 };

/** Answers the session lookup with `response`, the recovery code status with `recoveryCodes` and the open Needs you items with `needsYou`. */
export class CountingFetch {
  calls = 0;
  readonly paths: string[] = [];
  private readonly response: () => Response;
  private readonly recoveryCodes: () => Response;
  private readonly needsYou: () => Response;

  constructor(props: {
    response: () => Response;
    recoveryCodes?: () => Response;
    needsYou?: () => Response;
  }) {
    this.response = props.response;
    this.recoveryCodes =
      props.recoveryCodes ?? (() => Response.json(confirmedCodes));
    this.needsYou = props.needsYou ?? (() => Response.json({ items: [] }));
  }

  readonly fetch: typeof fetch = async (input) => {
    this.calls += 1;
    const { pathname } = new URL(String(input));
    this.paths.push(pathname);
    if (pathname === '/api/auth/recovery-codes/status') {
      return this.recoveryCodes();
    }
    if (pathname === '/api/needs-you') return this.needsYou();
    return this.response();
  };
}

export const build = EnvironmentBuildStamp.from({
  version: 'v1.1.1',
  commit: '7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
});

export const lightCharacters: ThemePreference = {
  theme: 'characters',
  mode: 'light',
};

export const shellLoader = new MissionControlShellLoader({
  apiBaseUrl: 'https://api.example.test',
  build,
});

export class ShellVisit {
  static event(props: {
    fetch: typeof fetch;
    hasSessionCookie: boolean;
    cookies?: RecordingCookies;
    pathname?: string;
    isDataRequest?: boolean;
  }): ShellLoadEvent {
    return {
      fetch: props.fetch,
      url: { pathname: props.pathname ?? '/' },
      isDataRequest: props.isDataRequest ?? false,
      cookies: props.cookies ?? new RecordingCookies(),
      locals: {
        hasSessionCookie: props.hasSessionCookie,
        themePreference: lightCharacters,
      },
    };
  }
}

export const ada = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
};

export const waitingItem = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  reportedBy: '2f0f6d1e-0000-4c1a-9a51-2f1f6a3c0099',
  sessionId: 'session-1',
  agentId: 'hooks-builder',
  kind: 'needs_input',
  question: { text: 'Which outbox path?' },
  openedAt: '2026-11-27T12:00:00.000Z',
  where: {
    harness: 'claude-code',
    machine: 'studio-mini',
    benchId: 'studio-mini',
    reporterName: 'studio-mini',
  },
  resolvedAt: null,
};
