import { z } from 'zod';

interface StubJson {
  status: number;
  body: object;
}

interface StubRule {
  id: string;
  prefix: string;
  urlTemplate: string;
}

const draftSchema = z.object({
  prefix: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]+$/u),
  urlTemplate: z
    .string()
    .trim()
    .refine(
      (template) =>
        template.startsWith('https://') && template.split('<num>').length === 2,
    ),
});
const connectionPath = /\/connections\/([^/]+)\/ticket-links(?:\/([^/]+))?$/u;

/**
 * Mission Control's `GET`, `POST` and `DELETE /integrations/github/connections/:connectionId/ticket-links`
 * for `GithubStub`, in memory. A connection starts with no rules.
 */
export class GithubTicketLinksStub {
  private readonly rules = new Map<string, StubRule[]>();
  private issued = 0;

  reset(): void {
    this.rules.clear();
    this.issued = 0;
  }

  /** Answers a `…/ticket-links` request, or `null` when the path is not one. */
  reply(props: {
    method: string;
    pathname: string;
    body: string;
    signedIn: boolean;
  }): StubJson | null {
    const match = connectionPath.exec(props.pathname);
    const connectionId = match?.[1];
    if (connectionId === undefined) {
      return null;
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (props.method === 'POST') {
      return this.add({ connectionId, body: props.body });
    }
    if (props.method === 'DELETE') {
      return this.remove({ connectionId, ruleId: match?.[2] ?? '' });
    }
    return this.list(connectionId);
  }

  private list(connectionId: string): StubJson {
    return { status: 200, body: { rules: this.rules.get(connectionId) ?? [] } };
  }

  private add(props: { connectionId: string; body: string }): StubJson {
    const parsed = draftSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    const existing = this.rules.get(props.connectionId) ?? [];
    const prefix = parsed.data.prefix.toLowerCase();
    if (existing.some((rule) => rule.prefix.toLowerCase() === prefix)) {
      return { status: 409, body: { code: 'TICKET_LINK_PREFIX_TAKEN' } };
    }
    this.issued += 1;
    this.rules.set(props.connectionId, [
      ...existing,
      {
        id: `20000000-0000-4000-8000-${String(this.issued).padStart(12, '0')}`,
        ...parsed.data,
      },
    ]);
    return { ...this.list(props.connectionId), status: 201 };
  }

  private remove(props: { connectionId: string; ruleId: string }): StubJson {
    const existing = this.rules.get(props.connectionId) ?? [];
    const kept = existing.filter((rule) => rule.id !== props.ruleId);
    if (kept.length === existing.length) {
      return { status: 404, body: { code: 'TICKET_LINK_RULE_NOT_FOUND' } };
    }
    this.rules.set(props.connectionId, kept);
    return this.list(props.connectionId);
  }
}
