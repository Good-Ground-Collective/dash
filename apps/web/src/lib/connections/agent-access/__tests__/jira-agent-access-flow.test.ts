import { describe, expect, it } from 'vitest';
import { HttpJiraAgentAccess } from '#lib/api/jira-agent-access/jira-agent-access.ts';
import { JiraAgentAccessFlow } from '#lib/connections/agent-access/jira-agent-access-flow.ts';

const site = 'example.atlassian.net';
const empty = { sites: [], installUrl: null };

/** A flow over a Mission Control that answers each request through `answer`. */
class FlowScene {
  static over(answer: (method: string) => Response): JiraAgentAccessFlow {
    return new JiraAgentAccessFlow({
      access: new HttpJiraAgentAccess({
        baseUrl: 'https://api.example.test',
        fetch: async (_input, init) => answer(init?.method ?? 'GET'),
      }),
    });
  }

  static refusal(
    status: number,
    code: string,
    message = 'Said by them.',
  ): Response {
    return Response.json({ code, message }, { status });
  }

  static async add(flow: JiraAgentAccessFlow) {
    return flow.addServiceAccount({ site, clientId: 'c', clientSecret: 's' });
  }
}

describe('JiraAgentAccessFlow.read', () => {
  it.each([
    [404, 'absent'],
    [401, 'signed-out'],
    [500, 'failed'],
  ])('reads a %s as %s', async (status, kind) => {
    const flow = FlowScene.over(() => FlowScene.refusal(status, 'X'));

    await expect(flow.read()).resolves.toMatchObject({ kind });
  });

  it('answers the list', async () => {
    const flow = FlowScene.over(() => Response.json(empty));

    await expect(flow.read()).resolves.toEqual({ kind: 'listed', list: empty });
  });
});

describe('JiraAgentAccessFlow changes', () => {
  it('reads the list again after a change to the service account', async () => {
    const flow = FlowScene.over((method) =>
      Response.json(method === 'GET' ? empty : { account: null }),
    );

    await expect(FlowScene.add(flow)).resolves.toEqual({
      kind: 'changed',
      list: empty,
    });
  });

  it('still says changed when the list can’t be read afterwards', async () => {
    const flow = FlowScene.over((method) =>
      method === 'GET'
        ? FlowScene.refusal(500, 'X')
        : Response.json({ account: null }),
    );

    await expect(FlowScene.add(flow)).resolves.toEqual({
      kind: 'changed',
      list: null,
    });
  });

  it.each([
    [403, 'JIRA_SITE_ADMIN_REQUIRED'],
    [429, 'JIRA_SITE_RATE_LIMITED'],
    [422, 'JIRA_SERVICE_ACCOUNT_REFUSED'],
    [502, 'JIRA_APP_UNAVAILABLE'],
  ])('shows Mission Control’s message for %s %s', async (status, code) => {
    const flow = FlowScene.over(() => FlowScene.refusal(status, code));

    await expect(FlowScene.add(flow)).resolves.toEqual({
      kind: 'refused',
      message: 'Said by them.',
    });
  });

  it('says its own sentence for a code these routes don’t document', async () => {
    const flow = FlowScene.over(() =>
      FlowScene.refusal(500, 'INTERNAL', 'stack trace'),
    );

    await expect(flow.connectApp({ site })).resolves.toEqual({
      kind: 'refused',
      message: 'Dash couldn’t connect the app.',
    });
  });

  it('says when the session is gone', async () => {
    const flow = FlowScene.over(() => FlowScene.refusal(401, 'UNAUTHORIZED'));

    await expect(flow.disconnectApp({ site })).resolves.toEqual({
      kind: 'signed-out',
    });
  });
});
