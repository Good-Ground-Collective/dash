import { z } from 'zod';

const deliveriesSchema = z.enum(['recent', 'none']);
const webhookPath = '/api/github/webhook';
const switchPath = `${webhookPath}/__stub`;
const appUrl = 'https://github.com/apps/dash-synthetic';
const fiveMinutes = 5 * 60 * 1000;

interface StubJson {
  status: number;
  body: object | null;
}

/**
 * Mission Control's `GET /api/github/webhook`. The App's last delivery is five minutes old until
 * `/api/github/webhook/__stub?name=none` empties it.
 */
export class GithubWebhookStub {
  private deliveries: z.infer<typeof deliveriesSchema> = 'recent';

  reset(): void {
    this.deliveries = 'recent';
  }

  serve(call: {
    pathname: string;
    query: URLSearchParams;
    signedIn: boolean;
  }): StubJson {
    if (call.pathname === switchPath) {
      this.deliveries = deliveriesSchema.parse(call.query.get('name'));
      return { status: 204, body: null };
    }
    if (!call.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const delivered = this.deliveries === 'recent';
    return {
      status: 200,
      body: {
        appUrl,
        lastDeliveryAt: delivered
          ? new Date(Date.now() - fiveMinutes).toISOString()
          : null,
        lastEvent: delivered ? 'pull_request' : null,
      },
    };
  }

  static handles(pathname: string): boolean {
    return pathname === webhookPath || pathname === switchPath;
  }
}
