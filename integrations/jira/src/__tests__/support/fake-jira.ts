import { createServer, type Server, type ServerResponse } from 'node:http';

import type { z } from 'zod';

import {
  fakeJiraAddressSchema,
  type FakeJiraIssue,
  fakeJiraPropsSchema,
  type FakeJiraReply,
  type FakeJiraRequest,
  type FakeJiraSearchBody,
  fakeJiraSearchBodySchema,
} from '#src/__tests__/support/fake-jira-contracts.ts';

const keyList = /\(([^)]*)\)/u;

/** A local HTTP server that answers `POST /rest/api/3/search/jql` for the three JQL shapes Dash sends, paging by `nextPageToken`. Every issue gets a unique id, and a key-in search naming an unknown key is answered with Jira's 400. */
export class FakeJira {
  readonly requests: FakeJiraRequest[] = [];
  reply: FakeJiraReply | undefined;
  private readonly issues: FakeJiraIssue[];
  private readonly server: Server;

  constructor(props: z.input<typeof fakeJiraPropsSchema>) {
    this.issues = [...fakeJiraPropsSchema.parse(props).issues];
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const body = fakeJiraSearchBodySchema.parse(
          JSON.parse(Buffer.concat(chunks).toString('utf8')),
        );
        this.requests.push({
          authorization: request.headers.authorization,
          body,
        });
        this.answer(body, response);
      });
    });
  }

  async start(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', resolve);
    });
  }

  async stop(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise<void>((resolve) => {
      this.server.close(() => {
        resolve();
      });
    });
  }

  /** A `fetch` that sends whatever Dash addresses to the site to this server instead. */
  fetch(): typeof fetch {
    const { port } = fakeJiraAddressSchema.parse(this.server.address());
    return (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      return fetch(`http://127.0.0.1:${String(port)}${url.pathname}`, init);
    };
  }

  jqls(): string[] {
    return this.requests.map(({ body }) => body.jql);
  }

  private answer(body: FakeJiraSearchBody, response: ServerResponse): void {
    if (this.reply !== undefined) {
      response.writeHead(this.reply.status, this.reply.headers);
      response.end(this.reply.body ?? '{}');
      return;
    }
    const unknown = this.unknownKeys(body.jql);
    if (unknown.length > 0) {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          errorMessages: unknown.map(
            (key) =>
              `An issue with key '${key}' does not exist for field 'key'.`,
          ),
          errors: {},
        }),
      );
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(this.page(body)));
  }

  private page(body: FakeJiraSearchBody) {
    const matches = this.matching(body.jql);
    const start = Number(body.nextPageToken ?? 0);
    const end = start + Math.min(body.maxResults, 100);
    const last = end >= matches.length;
    return {
      issues: matches.slice(start, end).map((issue) => this.wire(issue)),
      isLast: last,
      nextPageToken: last ? undefined : String(end),
    };
  }

  private listed(jql: string): string[] {
    return (keyList.exec(jql)?.[1] ?? '').split(',').map((key) => key.trim());
  }

  private unknownKeys(jql: string): string[] {
    if (!jql.startsWith('key in')) {
      return [];
    }
    return this.listed(jql).filter(
      (listed) => !this.issues.some(({ key }) => key === listed),
    );
  }

  private matching(jql: string): FakeJiraIssue[] {
    const listed = this.listed(jql);
    if (jql.startsWith('key in')) {
      return this.issues.filter(({ key }) => listed.includes(key));
    }
    if (jql.startsWith('parent in')) {
      return this.issues.filter(
        ({ parent }) => parent !== undefined && listed.includes(parent),
      );
    }
    const idea = this.issues.find(({ key }) => key === listed[0]);
    return this.issues.filter(({ key }) => idea?.implementedBy?.includes(key));
  }

  private idOf(issue: FakeJiraIssue): string {
    return issue.id ?? String(50_000 + this.issues.indexOf(issue));
  }

  private wire(issue: FakeJiraIssue) {
    const parent = this.issues.find(({ key }) => key === issue.parent);
    return {
      id: this.idOf(issue),
      key: issue.key,
      fields: {
        summary: issue.summary,
        issuetype: { name: issue.issueType },
        status: {
          statusCategory: { key: issue.statusCategory ?? 'new' },
        },
        assignee:
          issue.assignee === undefined ? null : { displayName: issue.assignee },
        priority:
          issue.priority === undefined ? null : { name: issue.priority },
        duedate: issue.dueDate ?? null,
        updated: issue.updated ?? '2026-11-01T08:00:00.000+0000',
        parent:
          parent === undefined
            ? null
            : { id: this.idOf(parent), key: parent.key },
      },
    };
  }
}
