import { randomUUID } from 'node:crypto';
import { z } from 'zod';

const guestBodySchema = z.object({
  organization: z.string().min(1),
  token: z.string().min(1),
});

interface HeldGuest {
  id: string;
  organization: string;
  lastFour: string;
  fineGrained: boolean;
  reviewAccess: 'unknown' | 'granted' | 'missing';
  warning: string | null;
  expiresAt: string | null;
  checkedAt: string;
  connectedAt: string;
}

interface GuestsAnswer {
  status: number;
  body: object;
}

const guestsPath = '/api/github/guests';
const guestPathPattern = /^\/api\/github\/guests\/(?<id>[\w-]+)$/u;
const sentPath = '/__stub/github-guests';
const dayMs = 24 * 60 * 60 * 1000;

/**
 * Mission Control's `/api/github/guests` for the e2e tests, in memory. A token containing
 * `revoked` is refused as rejected by GitHub, a `github_pat_` token as fine-grained,
 * `noscope` as lacking `read:org`, `sso` as not authorized for single sign-on, `elsewhere` as
 * reaching no private repository, and `down` as GitHub not answering. A token containing
 * `broad` is kept with a warning about extra scopes, and `legacy` is kept as a fine-grained
 * token added before guest connections took classic ones. A token containing `noreviews` is kept
 * as one Dash has learned can't post reviews, and `granted` as one it has learned can. A token containing `soon` is kept with 9 days left and `lapsed` with none; any other is kept
 * with 120 days left, on the synthetic account `ada-example`. `GET /__stub/github-guests`
 * lists the tokens browsers sent, so a test can prove what reached Mission Control.
 */
export class GithubGuestsStub {
  private held: HeldGuest[] = [];
  private posts: string[] = [];

  reset(): void {
    this.held = [];
    this.posts = [];
  }

  /** The answer to a request for a path the stub handles, or null for any other. */
  reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): GuestsAnswer | null {
    if (!GithubGuestsStub.handles(props.pathname)) {
      return null;
    }
    if (props.pathname === sentPath) {
      return { status: 200, body: { tokens: this.posts } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'POST') {
      return this.add(props.body);
    }
    if (props.method === 'DELETE') {
      const id = guestPathPattern.exec(props.pathname)?.groups?.['id'];
      this.held = this.held.filter((guest) => guest.id !== id);
    }
    return {
      status: 200,
      body: { guests: this.held.map(GithubGuestsStub.shown) },
    };
  }

  private add(body: string): GuestsAnswer {
    const parsed = guestBodySchema.safeParse(JSON.parse(body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'VALIDATION' } };
    }
    const { organization, token } = parsed.data;
    this.posts.push(token);
    const refusal = GithubGuestsStub.refusalFor(token);
    if (refusal !== null) {
      return refusal;
    }

    const now = new Date();
    const days = token.includes('soon')
      ? 9
      : token.includes('lapsed')
        ? 0
        : 120;
    const added: HeldGuest = {
      id: randomUUID(),
      organization,
      lastFour: token.slice(-4),
      fineGrained: token.includes('legacy'),
      reviewAccess: GithubGuestsStub.reviewAccessFor(token),
      warning: token.includes('broad')
        ? 'This token also carries workflow, which Dash doesn’t need. Make a token with only repo and read:org to give it less.'
        : null,
      expiresAt: new Date(now.getTime() + days * dayMs - 1000).toISOString(),
      checkedAt: now.toISOString(),
      connectedAt: now.toISOString(),
    };
    this.held.push(added);
    return {
      status: 201,
      body: { ...GithubGuestsStub.shown(added), warning: added.warning },
    };
  }

  /** Whether the stub answers `pathname`. */
  static handles(pathname: string): boolean {
    return (
      pathname === guestsPath ||
      guestPathPattern.test(pathname) ||
      pathname === sentPath
    );
  }

  /** The refusal a token is named for, or null for one that is kept. */
  private static refusalFor(token: string): GuestsAnswer | null {
    if (token.includes('revoked')) {
      return GithubGuestsStub.refused(
        'GitHub rejected that token. Check that you copied all of it and that it hasn’t expired or been revoked.',
      );
    }
    if (token.startsWith('github_pat_') && !token.includes('legacy')) {
      return GithubGuestsStub.refused(
        'Dash needs a classic personal access token. GitHub gives fine-grained tokens no way to read check results, so pull requests would never show their CI state.',
      );
    }
    if (token.includes('noscope')) {
      return GithubGuestsStub.refused(
        'That token lacks the read:org scope. Dash needs repo, to read private repositories and their checks, and read:org, to read team review requests. Make a new token with both.',
      );
    }
    if (token.includes('sso')) {
      return GithubGuestsStub.refused(
        'Authorize this token for acme-widgets single sign-on on GitHub at https://github.com/orgs/acme-widgets/sso?authorization_request=fake, then add it again.',
      );
    }
    if (token.includes('elsewhere')) {
      return GithubGuestsStub.refused(
        'That token doesn’t reach private repositories of acme-widgets. Use a token from an account that is a member of acme-widgets and can see its repositories.',
      );
    }
    if (token.includes('down')) {
      return {
        status: 502,
        body: {
          code: 'GITHUB_GUEST_UNAVAILABLE',
          message:
            'GitHub didn’t answer. Nothing was saved; try again in a moment.',
        },
      };
    }
    return null;
  }

  private static reviewAccessFor(token: string): HeldGuest['reviewAccess'] {
    if (token.includes('noreviews')) {
      return 'missing';
    }
    return token.includes('granted') ? 'granted' : 'unknown';
  }

  private static shown(guest: HeldGuest) {
    return {
      id: guest.id,
      organization: guest.organization,
      viewerLogin: 'ada-example',
      token: {
        set: true,
        lastFour: guest.lastFour,
        fineGrained: guest.fineGrained,
      },
      reviewAccess: guest.reviewAccess,
      expiresAt: guest.expiresAt,
      checkedAt: guest.checkedAt,
      connectedAt: guest.connectedAt,
    };
  }

  private static refused(message: string): GuestsAnswer {
    return { status: 422, body: { code: 'GITHUB_GUEST_REFUSED', message } };
  }
}
