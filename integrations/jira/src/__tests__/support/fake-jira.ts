import { createServer, type Server, type ServerResponse } from 'node:http';

import type { z } from 'zod';

import {
  fakeJiraAddressSchema,
  fakeJiraPropsSchema,
  type FakeJiraReply,
  type FakeJiraRequest,
  type FakeJiraSearchBody,
  fakeJiraSearchBodySchema,
  type ServedFakeJiraIssue,
} from '#src/__tests__/support/fake-jira-contracts.ts';

const keyList = /\(([^)]*)\)/u;

const stockStatusNames = {
  new: 'To Do',
  indeterminate: 'In Progress',
  done: 'Done',
} as const;

/** A local HTTP server that answers `POST /rest/api/3/search/jql` for the three JQL shapes Dash sends, paging by `nextPageToken`. Every issue gets a unique id, and a key-in search naming an unknown key is answered with Jira's 400. */
export class FakeJira {
  readonly requests: FakeJiraRequest[] = [];
  /** How many times `GET /rest/api/3/field` was asked. */
  fieldRequests = 0;
  reply: FakeJiraReply | undefined;
  /** Answers `GET /rest/api/3/field` instead of the field list. */
  fieldReply: FakeJiraReply | undefined;
  /** Answers a search by its JQL, taking precedence over `reply` when it returns a reply. */
  replyTo: ((jql: string) => FakeJiraReply | undefined) | undefined;
  /** Which of Jira's wording for an unknown key the 400 uses. */
  missingKeyForm: 'issue-with-key' | 'value-for-field' = 'issue-with-key';
  /** Caps the issues on a page of a search that asks for descriptions, as Jira may. */
  describedPageSize = 100;
  /** Holds back the answer to the first request this long, in milliseconds. */
  firstRequestDelayMs = 0;
  private readonly issues: ServedFakeJiraIssue[];
  private readonly fields: z.output<typeof fakeJiraPropsSchema>['fields'];
  private readonly server: Server;

  constructor(props: z.input<typeof fakeJiraPropsSchema>) {
    const valid = fakeJiraPropsSchema.parse(props);
    this.issues = [...valid.issues];
    this.fields = valid.fields;
    this.server = createServer((request, response) => {
      if (request.method === 'GET' && request.url === '/rest/api/3/field') {
        this.fieldRequests += 1;
        if (this.fieldReply !== undefined) {
          response.writeHead(this.fieldReply.status, this.fieldReply.headers);
          response.end(this.fieldReply.body ?? '{}');
          return;
        }
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(this.fields));
        return;
      }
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
        const delay = this.requests.length === 1 ? this.firstRequestDelayMs : 0;
        setTimeout(() => {
          this.answer(body, response);
        }, delay);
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

  /** A `fetch` that sends whatever Dash addresses to Jira to this server instead, from `/rest/` on. Rejects a URL whose path has no `/rest/`. */
  fetch(): typeof fetch {
    const { port } = fakeJiraAddressSchema.parse(this.server.address());
    return async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      const rest = url.pathname.indexOf('/rest/');
      if (rest === -1) {
        throw new Error(`FakeJira serves only /rest/ paths, not ${url.href}`);
      }
      const path = url.pathname.slice(rest);
      return fetch(`http://127.0.0.1:${String(port)}${path}`, init);
    };
  }

  jqls(): string[] {
    return this.requests.map(({ body }) => body.jql);
  }

  private answer(body: FakeJiraSearchBody, response: ServerResponse): void {
    const reply = this.replyTo?.(body.jql) ?? this.reply;
    if (reply !== undefined) {
      response.writeHead(reply.status, reply.headers);
      response.end(reply.body ?? '{}');
      return;
    }
    const unknown = this.unknownKeys(body.jql);
    if (unknown.length > 0) {
      response.writeHead(400, { 'content-type': 'application/json' });
      response.end(
        JSON.stringify({
          errorMessages: unknown.map((key) => this.missingMessage(key)),
          errors: {},
        }),
      );
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(this.page(body)));
  }

  private missingMessage(key: string): string {
    return this.missingKeyForm === 'issue-with-key'
      ? `An issue with key '${key}' does not exist for field 'key'.`
      : `The value '${key}' does not exist for the field 'key'.`;
  }

  private page(body: FakeJiraSearchBody) {
    const matches = this.matching(body.jql);
    const start = Number(body.nextPageToken ?? 0);
    const cap = body.fields.includes('description')
      ? this.describedPageSize
      : 100;
    const end = start + Math.min(body.maxResults, cap);
    const last = end >= matches.length;
    return {
      issues: matches
        .slice(start, end)
        .map((issue) => this.wire({ issue, asked: body.fields })),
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

  private matching(jql: string): ServedFakeJiraIssue[] {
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

  private linksOf(issue: ServedFakeJiraIssue) {
    return (issue.links ?? []).flatMap((link) => {
      const { type, key, inward, outward, direction } = link;
      const linked = this.issues.find((candidate) => candidate.key === key);
      if (linked === undefined) {
        return [];
      }

      const end = {
        id: this.idOf(linked),
        key,
        fields: { issuetype: { name: linked.issueType } },
      };

      return [
        {
          type: { name: type, inward, outward },
          ...(direction === 'inward'
            ? { inwardIssue: end }
            : { outwardIssue: end }),
        },
      ];
    });
  }

  private idOf(issue: ServedFakeJiraIssue): string {
    return issue.id ?? String(50_000 + this.issues.indexOf(issue));
  }

  private wire(props: {
    issue: ServedFakeJiraIssue;
    asked: readonly string[];
  }) {
    const { issue, asked } = props;
    const parent = this.issues.find(({ key }) => key === issue.parent);
    return {
      id: this.idOf(issue),
      key: issue.key,
      fields: {
        summary: issue.summary,
        issuetype: { name: issue.issueType },
        status: {
          name:
            issue.statusName ?? stockStatusNames[issue.statusCategory ?? 'new'],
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
        project:
          asked.includes('project') && issue.projectName !== undefined
            ? { name: issue.projectName }
            : undefined,
        description: asked.includes('description')
          ? (issue.description ?? null)
          : undefined,
        issuelinks: asked.includes('issuelinks')
          ? this.linksOf(issue)
          : undefined,
        ...Object.fromEntries(
          Object.entries(issue.customFields ?? {}).filter(([id]) =>
            asked.includes(id),
          ),
        ),
      },
    };
  }
}
