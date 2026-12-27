import { z } from 'zod';
import {
  type TrackerMapping,
  trackerValueSourceSchema,
  type WorkItemStage,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';

const changeSchema = z.object({
  values: z.array(z.string()),
  source: trackerValueSourceSchema.optional(),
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

    const stage = new URL(z.instanceof(URL).parse(input)).pathname
      .split('/')
      .at(-1);
    const change = changeSchema.parse(JSON.parse(z.string().parse(init.body)));
    this.changes.push({ stage, ...change });
    const row = this.mapping.stages.find((held) => held.stage === stage);
    if (row !== undefined) {
      row.values = change.values;
      row.source = change.values.length > 0 ? (change.source ?? null) : null;
    }
    return Response.json(this.mapping);
  };

  static seeded(): TrackerMapping {
    return {
      id: '0b7d6a1e-2222-4c1a-9a51-2f1f6a3c0001',
      provider: 'github',
      scopeKey: 'github:acme',
      title: 'acme',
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
    };
  }
}
