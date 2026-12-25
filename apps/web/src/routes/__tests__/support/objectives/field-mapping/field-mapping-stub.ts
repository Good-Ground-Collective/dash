import { z } from 'zod';
import {
  acmeConnectionId,
  jiraConnectionId,
} from '#support/objectives/objectives-items.ts';
import { StubFieldCatalog, type StubScope } from './stub-field-catalog.ts';

const kindSchema = z.enum(['priority', 'due_date']);
const priorityChoiceSchema = z.enum(['P1', 'P2', 'P3', 'none']);
const scopeFields = {
  connectionId: z.uuid(),
  scopeNodeId: z.string().min(1),
};
const fieldTargetSchema = z.object({
  setting: z.literal('field'),
  ...scopeFields,
  kind: kindSchema,
});
const valueTargetSchema = z.object({
  setting: z.literal('value'),
  ...scopeFields,
  fieldId: z.string().min(1),
  rawValue: z.string().min(1),
});
const changeSchema = z.discriminatedUnion('setting', [
  fieldTargetSchema.extend({
    field: z.object({ id: z.string().min(1), name: z.string().min(1) }),
  }),
  valueTargetSchema.extend({ priority: priorityChoiceSchema }),
]);
const targetSchema = z.discriminatedUnion('setting', [
  fieldTargetSchema,
  valueTargetSchema,
]);

type Change = z.infer<typeof changeSchema>;
type Target = z.infer<typeof targetSchema>;

interface StubJson {
  status: number;
  body: object;
}

const path = '/objectives/field-mapping';

const fieldMappingStubPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

/**
 * Mission Control’s `GET /objectives/field-mapping/fields` and `GET`, `PUT` and `DELETE
 * /objectives/field-mapping` for the objectives stub. Every value of a chosen priority field
 * counts as seen. A change tells browsers with the `objectives.synced` live event.
 */
export class FieldMappingStub {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private fields = new Map<string, { id: string; name: string }>();
  private priorities = new Map<string, z.infer<typeof priorityChoiceSchema>>();
  private failing = false;
  private failingFields = false;

  constructor(props: z.input<typeof fieldMappingStubPropsSchema>) {
    this.publish = fieldMappingStubPropsSchema.parse(props).publish;
  }

  reset(): void {
    this.fields = new Map();
    this.priorities = new Map();
    this.failing = false;
    this.failingFields = false;
  }

  /**
   * `POST /objectives/__stub/fail-field-mapping-change` makes the next change answer 500,
   * `POST /objectives/__stub/fail-field-mapping-fields` makes the next fields read answer 422, and
   * `POST /objectives/__stub/clear-field-mapping` forgets every choice.
   */
  hook(url: URL): StubJson | null {
    if (url.pathname === '/objectives/__stub/clear-field-mapping') {
      this.reset();
      return { status: 200, body: { cleared: true } };
    }
    if (url.pathname === '/objectives/__stub/fail-field-mapping-fields') {
      this.failingFields = true;
      return { status: 200, body: { failing: true } };
    }
    if (url.pathname !== '/objectives/__stub/fail-field-mapping-change') {
      return null;
    }
    this.failing = true;
    return { status: 200, body: { failing: true } };
  }

  answer(props: {
    method: string;
    url: URL;
    body: string;
    scenario: string;
  }): StubJson {
    const scopes = StubFieldCatalog.scopes({
      scenario: props.scenario,
      githubConnectionId: acmeConnectionId,
      jiraConnectionId,
    });
    if (props.url.pathname === `${path}/fields`) {
      return this.listFields({ url: props.url, scopes });
    }
    if (props.method === 'GET') {
      return { status: 200, body: this.mappings(scopes) };
    }
    if (this.failing) {
      this.failing = false;
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }

    const change =
      props.method === 'PUT'
        ? changeSchema.parse(JSON.parse(props.body || '{}'))
        : targetSchema.parse(Object.fromEntries(props.url.searchParams));
    return this.change({ change, scopes });
  }

  private listFields(props: {
    url: URL;
    scopes: readonly StubScope[];
  }): StubJson {
    if (this.failingFields) {
      this.failingFields = false;
      return {
        status: 422,
        body: {
          code: 'FIELD_MAPPING_PROJECTS_TOKEN',
          message: 'Add a Projects token for this account to list its fields.',
        },
      };
    }

    const scope = FieldMappingStub.find(
      props.scopes,
      Object.fromEntries(props.url.searchParams),
    );
    return scope === undefined
      ? { status: 404, body: { code: 'FIELD_MAPPING_SCOPE_NOT_FOUND' } }
      : { status: 200, body: { fields: scope.fields } };
  }

  private change(props: {
    change: Change | Target;
    scopes: readonly StubScope[];
  }): StubJson {
    const { change, scopes } = props;
    if (FieldMappingStub.find(scopes, change) === undefined) {
      return { status: 404, body: { code: 'FIELD_MAPPING_NOT_FOUND' } };
    }

    if (change.setting === 'field') {
      const key = FieldMappingStub.key(change, change.kind);
      if ('field' in change) this.fields.set(key, change.field);
      else this.fields.delete(key);
    } else {
      const key = FieldMappingStub.key(change, change.fieldId, change.rawValue);
      if ('priority' in change) this.priorities.set(key, change.priority);
      else this.priorities.delete(key);
    }
    this.publish({
      type: 'objectives.synced',
      data: { connectionId: change.connectionId },
    });
    return { status: 200, body: this.mappings(scopes) };
  }

  private mappings(scopes: readonly StubScope[]) {
    return {
      mappings: scopes.map(({ fields, ...scope }) => {
        const chosen = (kind: z.infer<typeof kindSchema>) =>
          this.fields.get(FieldMappingStub.key(scope, kind)) ?? null;
        const priorityField = chosen('priority');
        const options =
          fields.find(({ id }) => id === priorityField?.id)?.options ?? [];

        return {
          ...scope,
          priorityField,
          dueDateField: chosen('due_date'),
          values: options.map((rawValue) => ({
            rawValue,
            defaultPriority: StubFieldCatalog.defaultPriority(rawValue),
            overridePriority:
              this.priorities.get(
                FieldMappingStub.key(scope, priorityField?.id ?? '', rawValue),
              ) ?? null,
          })),
        };
      }),
    };
  }

  static handles(pathname: string): boolean {
    return pathname === path || pathname === `${path}/fields`;
  }

  private static find(
    scopes: readonly StubScope[],
    target: { connectionId?: string; scopeNodeId?: string },
  ): StubScope | undefined {
    return scopes.find(
      (scope) =>
        scope.connectionId === target.connectionId &&
        scope.scopeNodeId === target.scopeNodeId,
    );
  }

  private static key(
    scope: { connectionId: string; scopeNodeId: string },
    ...rest: string[]
  ): string {
    return JSON.stringify([scope.connectionId, scope.scopeNodeId, ...rest]);
  }
}
