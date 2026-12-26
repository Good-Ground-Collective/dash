import { EnvironmentBuildStamp } from '#lib/build/build-stamp.ts';
import type { CountingFetch } from '#lib/server/__tests__/support/counting-fetch.ts';
import {
  MissionControlShellLoader,
  type ShellLoadEvent,
} from '#lib/server/shell-loader.ts';
import type { ThemePreference } from '#lib/theme/theme-preference-reader.ts';
import { RecordingCookies } from '#lib/theme/__tests__/support/recording-cookies.ts';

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

export const shellWithoutViewer = {
  viewer: null,
  workspaces: null,
  recoveryCodes: null,
  needsYou: [],
  appearance: lightCharacters,
  sidebar: 'collapsed',
  build,
};

export class ShellVisit {
  /** Loads the shell for a visitor holding a session cookie. */
  static loadSignedIn(
    counter: CountingFetch,
    visit: { pathname?: string; path?: string; isDataRequest?: boolean } = {},
  ) {
    return shellLoader.load(
      ShellVisit.event({
        ...visit,
        fetch: counter.fetch,
        hasSessionCookie: true,
      }),
    );
  }

  static event(props: {
    fetch: typeof fetch;
    hasSessionCookie: boolean;
    cookies?: RecordingCookies;
    pathname?: string;
    isDataRequest?: boolean;
    /** The path and query asked for, when more than `pathname` matters. */
    path?: string;
    method?: string;
    headers?: Record<string, string>;
  }): ShellLoadEvent {
    return {
      fetch: props.fetch,
      url: new URL(
        `https://dash.example.test${props.path ?? props.pathname ?? '/'}`,
      ),
      request: new Request('https://dash.example.test/', {
        method: props.method ?? 'GET',
        headers: props.headers ?? {},
      }),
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
