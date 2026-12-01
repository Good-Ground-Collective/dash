import { vi } from 'vitest';

export const dueWorkCredentials = {
  site: 'example.atlassian.net',
  email: 'ada@example.com',
  token: 'synthetic-token',
};

export interface DueWorkIssue {
  id: string;
  key: string;
  fields: {
    summary: string;
    issuetype: { name: string };
    status: { name: string; statusCategory: { key: string } };
    assignee: { displayName: string } | null;
    priority: { name: string } | null;
    duedate: string | null;
    updated: string;
  };
}

export interface DueWorkAnswer {
  issues: DueWorkIssue[];
  nextPageToken?: string;
  isLast?: boolean;
}

/** Synthetic search answers for the assigned-and-due read, served to a stubbed `fetch`. */
export class DueWorkJira {
  static issue(props: {
    id: number;
    key: string;
    dueDate: string | null;
  }): DueWorkIssue {
    return {
      id: String(props.id),
      key: props.key,
      fields: {
        summary: `Synthetic task ${props.key}`,
        issuetype: { name: 'Task' },
        status: {
          name: 'In Progress',
          statusCategory: { key: 'indeterminate' },
        },
        assignee: { displayName: 'Ada Example' },
        priority: null,
        duedate: props.dueDate,
        updated: '2026-11-30T09:00:00.000+0000',
      },
    };
  }

  static answering(answer: DueWorkAnswer, init: ResponseInit = {}) {
    return vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify(answer), {
          status: 200,
          headers: { 'content-type': 'application/json' },
          ...init,
        }),
    );
  }
}
