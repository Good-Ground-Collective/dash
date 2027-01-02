import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';

const site = 'example.atlassian.net';
const base = 'https://api.example.test/mc/api/jira/agent-access';

/** A client whose requests are written down and answered with an empty list and account. */
class Recording {
  readonly requests: string[] = [];
  readonly access = new HttpJiraAgentAccess({
    baseUrl: 'https://api.example.test/mc',
    fetch: async (input, init) => {
      const sent = z.string().default('').parse(init?.body);
      this.requests.push(`${init?.method} ${String(input)} ${sent}`.trim());
      return Response.json({ sites: [], account: null });
    },
  });
}

describe('HttpJiraAgentAccess', () => {
  it('connects and disconnects the app with no body', async () => {
    const { access, requests } = new Recording();

    await access.connectApp({ site });
    await access.disconnectApp({ site });

    expect(requests).toEqual([
      `PUT ${base}/${site}/app`,
      `DELETE ${base}/${site}/app`,
    ]);
  });

  it('sends the secret in the body of the add alone', async () => {
    const { access, requests } = new Recording();

    await access.addServiceAccount({
      site,
      clientId: 'client',
      clientSecret: 'synthetic-secret',
    });
    await access.checkServiceAccount({ site });
    await access.removeServiceAccount({ site });

    expect(requests).toEqual([
      `PUT ${base}/${site}/service-account {"clientId":"client","clientSecret":"synthetic-secret"}`,
      `POST ${base}/${site}/service-account/check`,
      `DELETE ${base}/${site}/service-account`,
    ]);
  });

  it.each(['..', 'a/b', 'a?b', ''])(
    'asks nothing for the site address "%s"',
    async (address) => {
      const { access, requests } = new Recording();

      await expect(access.connectApp({ site: address })).rejects.toThrow();
      expect(requests).toEqual([]);
    },
  );
});
