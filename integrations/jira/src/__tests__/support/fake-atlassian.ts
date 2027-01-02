import { z } from 'zod';

import { AtlassianOauth } from '#src/services/atlassian-oauth/atlassian-oauth.ts';

const fakeAtlassianPropsSchema = z.object({
  reply: z.custom<(init: RequestInit) => Promise<Response>>(
    (value) => value instanceof Function,
  ),
  timeoutMs: z.number().optional(),
});

/** Stands in for `auth.atlassian.com`: it keeps every request and answers each with `reply`. */
export class FakeAtlassian {
  readonly requests: { address: string; init: RequestInit }[] = [];
  readonly oauth: AtlassianOauth;

  constructor(props: z.input<typeof fakeAtlassianPropsSchema>) {
    const { reply, timeoutMs } = fakeAtlassianPropsSchema.parse(props);
    this.oauth = new AtlassianOauth({
      ...FakeAtlassian.APP,
      timeoutMs,
      fetch: async (address, init = {}) => {
        this.requests.push({ address: String(address), init });
        return reply(init);
      },
    });
  }

  /** The parsed JSON body of the first request. */
  get sentBody() {
    return JSON.parse(String(this.requests[0]?.init.body));
  }

  static readonly APP = {
    clientId: 'the-client-id',
    clientSecret: 'the-client-secret',
    redirectUri: 'https://dash.example/jira/callback',
  };

  /** One that answers every request with this JSON body. */
  static answering(
    body: Readonly<Record<string, string | number | undefined>>,
  ): FakeAtlassian {
    return new FakeAtlassian({ reply: async () => Response.json(body) });
  }
}
