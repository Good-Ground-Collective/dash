import { beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { HttpFieldMapping } from '#lib/api/field-mapping/field-mapping.ts';
import { FieldMappingFlow } from '#lib/field-mapping/field-mapping-flow.ts';
import { FieldMappingWording } from '#lib/field-mapping/field-mapping-wording.ts';

const connectionId = '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0003';
const scope = { connectionId, scopeNodeId: 'NBND' };
const mappings = [
  {
    connectionId,
    provider: 'jira',
    scopeNodeId: 'NBND',
    title: 'acme.atlassian.net',
    account: 'Ada Example',
    priorityField: { id: 'priority', name: 'Priority' },
    dueDateField: null,
    values: [
      { rawValue: 'Highest', defaultPriority: 'P1', overridePriority: null },
    ],
  },
];

interface Sent {
  url: string;
  method: string | undefined;
  body: string;
}

const harnessPropsSchema = z.object({
  answer: z.custom<() => Response>((value) => value instanceof Function),
});

/** A flow over a Mission Control that answers every call with `answer`. */
class Harness {
  readonly sent: Sent[] = [];
  readonly flow: FieldMappingFlow;

  constructor(props: z.input<typeof harnessPropsSchema>) {
    const { answer } = harnessPropsSchema.parse(props);
    this.flow = new FieldMappingFlow({
      client: new HttpFieldMapping({
        baseUrl: 'https://api.example.test',
        fetch: async (input, init) => {
          this.sent.push({
            url: String(input),
            method: init?.method,
            body: String(init?.body ?? ''),
          });
          return answer();
        },
      }),
    });
  }

  static mappings(): Response {
    return Response.json({ mappings });
  }

  static failure(body: {
    status: number;
    code: string;
    message?: string;
  }): () => Response {
    const { status, ...rest } = body;
    return () => Response.json(rest, { status });
  }
}

const base = 'https://api.example.test/objectives/field-mapping';

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});

describe('FieldMappingFlow reading and changing', () => {
  it('lists the mapping of each organization and space', async () => {
    const harness = new Harness({ answer: Harness.mappings });

    expect(await harness.flow.load()).toEqual({ kind: 'mappings', mappings });
    expect(harness.sent).toEqual([{ url: base, method: 'GET', body: '' }]);
  });

  it('chooses a field with a PUT of the scope, kind and field', async () => {
    const harness = new Harness({ answer: Harness.mappings });
    const choice = {
      ...scope,
      kind: 'due_date' as const,
      field: { id: 'duedate', name: 'Due date' },
    };

    await harness.flow.setChoice(choice);

    expect(harness.sent[0]?.method).toBe('PUT');
    expect(JSON.parse(harness.sent[0]?.body ?? '')).toEqual({
      setting: 'field',
      ...choice,
    });
  });

  it('maps a value with a PUT of the field, value and priority', async () => {
    const harness = new Harness({ answer: Harness.mappings });
    const override = {
      ...scope,
      fieldId: 'priority',
      rawValue: 'Highest',
      priority: 'none' as const,
    };

    await harness.flow.setValue(override);

    expect(JSON.parse(harness.sent[0]?.body ?? '')).toEqual({
      setting: 'value',
      ...override,
    });
  });

  it('clears a choice with a DELETE naming it', async () => {
    const harness = new Harness({ answer: Harness.mappings });

    await harness.flow.reset({ ...scope, setting: 'field', kind: 'priority' });

    expect(harness.sent).toEqual([
      {
        url: `${base}?connectionId=${connectionId}&scopeNodeId=NBND&setting=field&kind=priority`,
        method: 'DELETE',
        body: '',
      },
    ]);
  });

  it('lists a scope’s mappable fields', async () => {
    const fields = [
      { id: 'duedate', name: 'Due date', kind: 'date', options: [] },
    ];
    const harness = new Harness({ answer: () => Response.json({ fields }) });

    expect(await harness.flow.fields(scope)).toEqual({
      kind: 'fields',
      fields,
    });
    expect(harness.sent[0]?.url).toBe(
      `${base}/fields?connectionId=${connectionId}&scopeNodeId=NBND`,
    );
  });
});

describe('FieldMappingFlow failures', () => {
  it('answers a problem to show when a save is refused', async () => {
    const harness = new Harness({
      answer: Harness.failure({ status: 500, code: 'UNAVAILABLE' }),
    });

    expect(
      await harness.flow.reset({
        ...scope,
        setting: 'field',
        kind: 'priority',
      }),
    ).toEqual({ kind: 'problem', message: FieldMappingWording.RESET_FAILED });
  });

  it('says the session ended when Mission Control answers 401', async () => {
    const harness = new Harness({
      answer: Harness.failure({ status: 401, code: 'SIGN_IN_REQUIRED' }),
    });

    expect(await harness.flow.load()).toEqual({
      kind: 'problem',
      message: FieldMappingWording.SIGNED_OUT,
    });
  });

  it('repeats Mission Control’s reason for not listing fields', async () => {
    const message = 'Add a Projects token for this account to list its fields.';
    const harness = new Harness({
      answer: Harness.failure({
        status: 422,
        code: 'FIELD_MAPPING_PROJECTS_TOKEN',
        message,
      }),
    });

    expect(await harness.flow.fields(scope)).toEqual({
      kind: 'problem',
      message,
    });
  });

  it('keeps its own wording for a refusal that gives no reason', async () => {
    const harness = new Harness({
      answer: Harness.failure({
        status: 404,
        code: 'FIELD_MAPPING_SCOPE_NOT_FOUND',
      }),
    });

    expect(await harness.flow.fields(scope)).toEqual({
      kind: 'problem',
      message: FieldMappingWording.FIELDS_FAILED,
    });
  });

  it('keeps its own wording for any other fields failure', async () => {
    const harness = new Harness({
      answer: Harness.failure({ status: 500, code: 'UNAVAILABLE' }),
    });

    expect(await harness.flow.fields(scope)).toEqual({
      kind: 'problem',
      message: FieldMappingWording.FIELDS_FAILED,
    });
  });
});
