import { z } from 'zod';
import {
  type TrackerMapping,
  trackerValueSourceSchema,
  type WorkItemStage,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

const changeSchema = z.object({
  values: z.array(z.string()).optional(),
  source: trackerValueSourceSchema.optional(),
  field: z.object({ id: z.string(), name: z.string() }).nullable().optional(),
});

/** Mission Control's mapping routes over one mapping, refusing changes with `refusal`. */
export class ServedMapping {
  refusal: number | null = null;
  readonly changes: object[] = [];
  private readonly mapping = ServedMapping.seeded();

  /** Places a value as someone else would. */
  claim(stage: WorkItemStage, value: string): void {
    const row = this.mapping.stages.find((held) => held.stage === stage);
    if (row !== undefined) {
      row.source = 'label';
      row.values = [value];
    }
  }

  readonly fetch: typeof fetch = async (input, init) => {
    if (init?.method !== 'PUT') return Response.json(this.mapping);
    if (this.refusal !== null) {
      return Response.json({ code: 'REFUSED' }, { status: this.refusal });
    }

    const path = new URL(z.instanceof(URL).parse(input)).pathname;
    const [, target = ''] = path.split(`${this.mapping.id}/`);
    const change = changeSchema.parse(JSON.parse(z.string().parse(init.body)));
    this.changes.push({ target, ...change });
    this.apply(target, change);
    return Response.json(this.mapping);
  };

  private apply(target: string, change: z.output<typeof changeSchema>): void {
    const [kind, row] = target.split('/');
    const values = change.values ?? [];
    if (kind === 'stages') {
      const held = this.mapping.stages.find(({ stage }) => stage === row);
      if (held !== undefined) {
        held.values = values;
        held.source = values.length > 0 ? (change.source ?? null) : null;
      }
    } else if (kind === 'due-date') {
      this.mapping.dueDateField = change.field ?? null;
    } else if (row === undefined) {
      this.mapping.priority.field = change.field ?? null;
      for (const held of this.mapping.priority.rows) held.values = [];
    } else {
      const held = this.mapping.priority.rows.find(
        ({ priority }) => priority === row,
      );
      if (held !== undefined) held.values = values;
    }
  }

  static seeded(): TrackerMapping {
    return {
      id: '0b7d6a1e-2222-4c1a-9a51-2f1f6a3c0001',
      provider: 'github',
      scopeKey: 'github:acme',
      title: 'acme',
      name: null,
      site: null,
      stages: [
        { stage: 'doing', source: 'label', values: ['in-progress'] },
        { stage: 'review', source: null, values: [] },
        { stage: 'done', source: null, values: [] },
      ],
      values: [
        { source: 'label', value: 'in-progress', ticketCount: 2 },
        { source: 'label', value: 'in-review', ticketCount: 1 },
        { source: 'project_status', value: 'Shipped', ticketCount: 4 },
      ],
      priority: {
        field: { id: 'Severity', name: 'Severity' },
        rows: [
          { priority: 'P1', values: ['High'] },
          { priority: 'P2', values: [] },
          { priority: 'P3', values: [] },
        ],
        values: [
          { value: 'High', ticketCount: 3 },
          { value: 'Someday', ticketCount: 1 },
        ],
      },
      dueDateField: null,
      fields: [
        {
          id: 'Severity',
          name: 'Severity',
          kind: 'choice',
          options: ['High', 'Low'],
        },
        { id: 'Ship date', name: 'Ship date', kind: 'date', options: [] },
      ],
      fieldsError: null,
    };
  }

  /** A Jira space reading a custom priority field that came back with `options`. */
  static seededSpace(options: string[]): TrackerMapping {
    const field = { id: 'customfield_10040', name: 'Severity' };
    return {
      ...ServedMapping.seeded(),
      provider: 'jira',
      scopeKey: 'jira:acme.atlassian.net/OPS',
      title: 'OPS',
      name: 'Operations',
      site: 'acme.atlassian.net',
      priority: {
        field,
        rows: [
          { priority: 'P1', values: [] },
          { priority: 'P2', values: [] },
          { priority: 'P3', values: [] },
        ],
        values: [
          { value: 'Sev 1', ticketCount: 3 },
          { value: 'Blocker', ticketCount: 1 },
        ],
      },
      fields: [{ ...field, kind: 'choice', options }],
    };
  }
}
