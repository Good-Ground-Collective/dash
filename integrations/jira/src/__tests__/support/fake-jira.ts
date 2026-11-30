import { createServer, type Server } from 'node:http';

import { z } from 'zod';

/** A synthetic Jira issue, as the fake serves it. */
export interface FakeJiraIssue {
  key: string;
  summary: string;
  issuetype: 'Idea' | 'Epic' | 'Task';
  statusCategory?: 'new' | 'indeterminate' | 'done';
  assignee?: string;
  priority?: string;
  duedate?: string;
  updated?: string;
  parent?: string;
  implementedBy?: readonly string[];
}

/** A refusal the fake sends instead of an answer. */
export interface FakeJiraRefusal {
  status: number;
  headers?: Record<string, string>;
}

const searchBodySchema = z.object({
  jql: z.string(),
  fields: z.array(z.string()),
  maxResults: z.number(),
  nextPageToken: z.string().optional(),
});

const addressSchema = z.object({ port: z.number() });

export type FakeJiraSearchBody = z.infer<typeof searchBodySchema>;

export interface FakeJiraRequest {
  authorization: string | undefined;
  body: FakeJiraSearchBody;
}

const keyList = /\(([^)]*)\)/u;

/** A local HTTP server that answers `POST /rest/api/3/search/jql` for the three JQL shapes Dash sends, paging by `nextPageToken`. */
export class FakeJira {
  readonly requests: FakeJiraRequest[] = [];
  refusal: FakeJiraRefusal | undefined;
  private readonly issues: FakeJiraIssue[];
  private readonly server: Server;

  constructor(issues: readonly FakeJiraIssue[]) {
    this.issues = [...issues];
    this.server = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        const body = searchBodySchema.parse(
          JSON.parse(Buffer.concat(chunks).toString('utf8')),
        );
        this.requests.push({
          authorization: request.headers.authorization,
          body,
        });
        if (this.refusal !== undefined) {
          response.writeHead(this.refusal.status, this.refusal.headers);
          response.end('{}');
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(this.page(body)));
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
    const { port } = addressSchema.parse(this.server.address());
    return (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      return fetch(`http://127.0.0.1:${String(port)}${url.pathname}`, init);
    };
  }

  jqls(): string[] {
    return this.requests.map(({ body }) => body.jql);
  }

  private page(body: FakeJiraSearchBody) {
    const matches = this.matching(body.jql);
    const start = Number(body.nextPageToken ?? 0);
    const end = start + Math.min(body.maxResults, 100);
    const last = end >= matches.length;
    return {
      issues: matches.slice(start, end).map((issue) => FakeJira.wire(issue)),
      isLast: last,
      nextPageToken: last ? undefined : String(end),
    };
  }

  private matching(jql: string): FakeJiraIssue[] {
    const listed = (keyList.exec(jql)?.[1] ?? '')
      .split(',')
      .map((key) => key.trim());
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

  private static wire(issue: FakeJiraIssue) {
    return {
      id: `1${issue.key.replace(/\D/gu, '')}`,
      key: issue.key,
      fields: {
        summary: issue.summary,
        issuetype: { name: issue.issuetype },
        status: {
          statusCategory: { key: issue.statusCategory ?? 'new' },
        },
        assignee:
          issue.assignee === undefined ? null : { displayName: issue.assignee },
        priority:
          issue.priority === undefined ? null : { name: issue.priority },
        duedate: issue.duedate ?? null,
        updated: issue.updated ?? '2026-11-01T08:00:00.000+0000',
        parent: issue.parent === undefined ? null : { key: issue.parent },
      },
    };
  }
}
