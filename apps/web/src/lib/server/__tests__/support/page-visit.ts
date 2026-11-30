import type { RecoveryCodeStatus, Viewer } from '#lib/api/mission-control.ts';
import type { AddressedPageLoadEvent } from '#lib/server/auth-page-loader.ts';

export const ada: Viewer = {
  id: 'u1',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  theme: 'characters',
  colorMode: null,
  timeZone: 'America/New_York',
};

export class PageVisit {
  readonly requested: string[] = [];
  private readonly viewer: Viewer | null;
  private readonly recoveryCodes: RecoveryCodeStatus | null;
  private readonly answers: Map<string, () => Response>;
  private readonly url: URL;

  constructor(props: {
    viewer: Viewer | null;
    recoveryCodes?: RecoveryCodeStatus | null;
    answers?: Record<string, () => Response>;
    address?: string;
  }) {
    this.viewer = props.viewer;
    this.recoveryCodes = props.recoveryCodes ?? null;
    this.answers = new Map(Object.entries(props.answers ?? {}));
    this.url = new URL(props.address ?? '/', 'http://dash.test');
  }

  get event(): AddressedPageLoadEvent {
    return {
      url: this.url,
      parent: async () => ({
        viewer: this.viewer,
        recoveryCodes: this.recoveryCodes,
      }),
      fetch: async (input) => {
        const path = new URL(String(input)).pathname;
        this.requested.push(path);
        const answer = this.answers.get(path);
        return answer === undefined
          ? new Response('down', { status: 503 })
          : answer();
      },
    };
  }
}
