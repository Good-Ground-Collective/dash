import { describe, expect, it } from 'vitest';
import { MissionControlError } from '#lib/api/mission-control-error.ts';
import { HttpTicketLinks } from '#lib/api/ticket-links/ticket-links.ts';

const connectionId = '10000000-0000-4000-8000-000000000001';
const ruleId = '20000000-0000-4000-8000-000000000001';
const rule = {
  id: ruleId,
  prefix: 'ABC-',
  urlTemplate: 'https://example.atlassian.net/browse/ABC-<num>',
};

class RecordingFetch {
  readonly calls: { url: string; init: RequestInit | undefined }[] = [];
  private readonly response: () => Response;

  constructor(props: { response: () => Response }) {
    this.response = props.response;
  }

  readonly fetch: typeof fetch = async (input, init) => {
    this.calls.push({ url: String(input), init });
    return this.response();
  };
}

class Clients {
  static answering(response: () => Response) {
    const recording = new RecordingFetch({ response });
    const client = new HttpTicketLinks({
      baseUrl: 'https://api.example.test/mc',
      fetch: recording.fetch,
    });
    return { recording, client };
  }
}

describe('HttpTicketLinks', () => {
  it('reads GET of the connection’s rules with credentials', async () => {
    const { recording, client } = Clients.answering(() =>
      Response.json({ rules: [rule] }),
    );

    await expect(client.read({ connectionId })).resolves.toEqual({
      rules: [rule],
    });

    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/integrations/github/connections/${connectionId}/ticket-links`,
    );
    expect(recording.calls[0]?.init?.credentials).toBe('include');
  });

  it('posts one rule and answers the whole list', async () => {
    const { recording, client } = Clients.answering(() =>
      Response.json({ rules: [rule] }, { status: 201 }),
    );

    const answered = await client.add({
      connectionId,
      prefix: rule.prefix,
      urlTemplate: rule.urlTemplate,
    });

    expect(answered.rules).toEqual([rule]);
    expect(recording.calls[0]?.init?.method).toBe('POST');
    expect(recording.calls[0]?.init?.body).toBe(
      JSON.stringify({ prefix: rule.prefix, urlTemplate: rule.urlTemplate }),
    );
  });

  it('deletes one rule by id', async () => {
    const { recording, client } = Clients.answering(() =>
      Response.json({ rules: [] }),
    );

    const answered = await client.remove({ connectionId, ruleId });

    expect(answered).toEqual({ rules: [] });
    expect(recording.calls[0]?.init?.method).toBe('DELETE');
    expect(recording.calls[0]?.url).toBe(
      `https://api.example.test/mc/integrations/github/connections/${connectionId}/ticket-links/${ruleId}`,
    );
  });

  it('rejects with Mission Control’s refusal', async () => {
    const { client } = Clients.answering(() =>
      Response.json({ code: 'TICKET_LINK_PREFIX_TAKEN' }, { status: 409 }),
    );

    await expect(
      client.add({
        connectionId,
        prefix: rule.prefix,
        urlTemplate: rule.urlTemplate,
      }),
    ).rejects.toMatchObject({
      constructor: MissionControlError,
      status: 409,
      code: 'TICKET_LINK_PREFIX_TAKEN',
    });
  });
});
