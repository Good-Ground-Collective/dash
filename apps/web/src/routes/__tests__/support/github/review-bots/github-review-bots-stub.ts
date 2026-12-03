import { z } from 'zod';
import { ReviewBotEntries } from '#lib/review-bots/review-bot-entries.ts';

interface StubJson {
  status: number;
  body: object;
}

const listBodySchema = z.object({ logins: z.array(z.string()) });
const githubLoginPattern = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9])){0,38}$/u;
const reviewBotsPath = /\/connections\/([^/]+)\/review-bots$/u;

/**
 * Mission Control's `GET` and `PUT /integrations/github/connections/:connectionId/review-bots`
 * for `GithubStub`, in memory. A connection with no saved list reads as `acme-review-bot`,
 * standing in for the deployment's default bot.
 */
export class GithubReviewBotsStub {
  private readonly lists = new Map<string, string[]>();

  reset(): void {
    this.lists.clear();
  }

  /** Answers a `…/review-bots` request, or `null` when the path is not one. */
  reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): StubJson | null {
    const connectionId = reviewBotsPath.exec(props.pathname)?.[1];
    if (connectionId === undefined) {
      return null;
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'PUT') {
      return this.replace({ connectionId, body: props.body });
    }
    return this.read(connectionId);
  }

  private read(connectionId: string): StubJson {
    const saved = this.lists.get(connectionId);
    return {
      status: 200,
      body: {
        logins: saved ?? ['acme-review-bot'],
        saved: saved !== undefined,
      },
    };
  }

  private replace(props: { connectionId: string; body: string }): StubJson {
    const parsed = listBodySchema.safeParse(JSON.parse(props.body || '{}'));
    const logins = parsed.success
      ? [...new Set(parsed.data.logins.map(ReviewBotEntries.normalize))]
      : [];
    if (
      !parsed.success ||
      logins.some((login) => !githubLoginPattern.test(login))
    ) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    this.lists.set(props.connectionId, logins);
    return { status: 200, body: { logins, saved: true } };
  }
}
