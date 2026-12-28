import { z } from 'zod';
import {
  type TrackerMapping,
  trackerValueSourceSchema,
} from '#lib/api/tracker-mappings/tracker-mapping-contracts.ts';
import { workItemStageSchema } from '#lib/api/objectives-contracts.ts';
import { StubMappings } from '#support/objectives/tracker-mappings/stub-mappings.ts';

const changeSchema = z.object({
  values: z.array(z.string().min(1)),
  source: trackerValueSourceSchema.optional(),
});

const priorityChangeSchema = z.object({ values: z.array(z.string().min(1)) });

const fieldChangeSchema = z.object({
  field: z.object({ id: z.string(), name: z.string() }).nullable(),
});

const claimSchema = z.object({
  id: z.uuid(),
  stage: workItemStageSchema,
  source: trackerValueSourceSchema,
  value: z.string().min(1),
  publish: z.stringbool().default(false),
});

const stagePath =
  /^\/objectives\/mappings\/(?<id>[^/]+)\/stages\/(?<stage>[^/]+)$/u;

const fieldPath =
  /^\/objectives\/mappings\/(?<id>[^/]+)\/(?<kind>priority|due-date)(?:\/(?<priority>P[123]))?$/u;

const mappingsPath = /^\/objectives\/mappings(?:\/|$)/u;

export const trackerMappingsStubPropsSchema = z.object({
  publish: z.custom<(frame: { type: string; data: object }) => void>(
    (value) => value instanceof Function,
  ),
});

interface StubJson {
  status: number;
  body: object;
}

const notFound: StubJson = {
  status: 404,
  body: { code: 'TRACKER_MAPPING_NOT_FOUND' },
};

/**
 * Mission Control's `GET /objectives/mappings`, `GET /objectives/mappings/:id` and the stage row,
 * priority and due date `PUT`s for the objectives stub. None is listed while GitHub isn't
 * connected, and the Jira space only in the `with-jira` scenario. A change tells browsers with
 * `objectives.synced`, as Mission Control does, and a value another row holds answers 409.
 */
export class TrackerMappingsStub {
  private readonly publish: (frame: { type: string; data: object }) => void;
  private mappings = TrackerMappingsStub.seeded();

  constructor(props: z.input<typeof trackerMappingsStubPropsSchema>) {
    this.publish = trackerMappingsStubPropsSchema.parse(props).publish;
  }

  reset(): void {
    this.mappings = TrackerMappingsStub.seeded();
  }

  /**
   * `POST /objectives/__stub/claim-value?id&stage&source&value` places a value as someone else
   * would, telling browsers only with `publish=true`. `POST /objectives/__stub/fail-fields?id`
   * makes a mapping's fields unlistable.
   */
  hook(url: URL): StubJson | null {
    if (url.pathname === '/objectives/__stub/fail-fields') {
      return this.failFields(url.searchParams.get('id'));
    }
    if (url.pathname !== '/objectives/__stub/claim-value') return null;

    const claim = claimSchema.parse(Object.fromEntries(url.searchParams));
    const mapping = this.mappings.find(({ id }) => id === claim.id);
    const row = mapping?.stages.find(({ stage }) => stage === claim.stage);
    if (row === undefined) return notFound;

    row.source = claim.source;
    row.values = [...row.values, claim.value];
    if (claim.publish) this.changed();
    return { status: 200, body: { claimed: claim.value } };
  }

  answer(props: {
    method: string;
    pathname: string;
    body: string;
    scenario: string;
  }): StubJson {
    const listed = this.mappings.filter(
      ({ provider }) =>
        props.scenario !== 'not-connected' &&
        (provider === 'github' || props.scenario === 'with-jira'),
    );
    if (props.method === 'PUT') {
      return stagePath.test(props.pathname)
        ? this.setStage(listed, props)
        : this.setFields(listed, props);
    }
    if (props.pathname === '/objectives/mappings') {
      return {
        status: 200,
        body: {
          mappings: listed.map((mapping) =>
            TrackerMappingsStub.summary(mapping),
          ),
        },
      };
    }
    const mapping = listed.find(({ id }) => props.pathname.endsWith(`/${id}`));
    return mapping === undefined ? notFound : { status: 200, body: mapping };
  }

  private failFields(id: string | null): StubJson {
    const mapping = this.mappings.find((held) => held.id === id);
    if (mapping === undefined) return notFound;

    mapping.fields = [];
    mapping.fieldsError = 'GitHub’s fields could not be listed.';
    return { status: 200, body: mapping };
  }

  private setStage(
    listed: TrackerMapping[],
    props: { pathname: string; body: string },
  ): StubJson {
    const target = stagePath.exec(props.pathname)?.groups;
    const mapping = listed.find(({ id }) => id === target?.['id']);
    const row = mapping?.stages.find(
      ({ stage }) => stage === target?.['stage'],
    );
    if (mapping === undefined || row === undefined) return notFound;

    const change = changeSchema.parse(JSON.parse(props.body || '{}'));
    const source = change.source ?? 'status';
    const isTaken = mapping.stages.some(
      (other) =>
        other !== row &&
        other.source === source &&
        other.values.some((value) => change.values.includes(value)),
    );
    if (isTaken) {
      return { status: 409, body: { code: 'VALUE_ALREADY_MAPPED' } };
    }

    const isEmptyGithub =
      mapping.provider === 'github' && change.values.length === 0;
    row.source = isEmptyGithub ? null : source;
    row.values = change.values;
    this.changed();
    return { status: 200, body: mapping };
  }

  private setFields(
    listed: TrackerMapping[],
    props: { pathname: string; body: string },
  ): StubJson {
    const target = fieldPath.exec(props.pathname)?.groups;
    const mapping = listed.find(({ id }) => id === target?.['id']);
    if (mapping === undefined) return notFound;

    const body: unknown = JSON.parse(props.body || '{}');
    if (target?.['kind'] === 'due-date') {
      mapping.dueDateField = fieldChangeSchema.parse(body).field;
    } else if (target?.['priority'] === undefined) {
      mapping.priority.field = fieldChangeSchema.parse(body).field;
      mapping.priority.values = [];
      for (const row of mapping.priority.rows) row.values = [];
    } else {
      const { values } = priorityChangeSchema.parse(body);
      const row = mapping.priority.rows.find(
        ({ priority }) => priority === target['priority'],
      );
      if (row === undefined) return notFound;
      const isTaken = mapping.priority.rows.some(
        (other) =>
          other !== row && other.values.some((value) => values.includes(value)),
      );
      if (isTaken) {
        return { status: 409, body: { code: 'VALUE_ALREADY_MAPPED' } };
      }
      row.values = values;
    }
    this.changed();
    return { status: 200, body: mapping };
  }

  private changed(): void {
    this.publish({
      type: 'objectives.synced',
      data: { connectionId: '0b7d6a1e-1111-4c1a-9a51-2f1f6a3c0001' },
    });
  }

  static handles(pathname: string): boolean {
    return mappingsPath.test(pathname);
  }

  private static summary(mapping: TrackerMapping) {
    const { id, provider, scopeKey, title, name, site, stages, values } =
      mapping;
    const unmapped = values.filter(
      ({ source, value }) =>
        !stages.some(
          (row) => row.source === source && row.values.includes(value),
        ),
    );
    return {
      id,
      provider,
      scopeKey,
      title,
      name,
      site,
      unmappedCount: unmapped.length,
      github:
        provider === 'github' ? { projectCount: 3, repositoryCount: 1 } : null,
    };
  }

  private static seeded(): TrackerMapping[] {
    return [StubMappings.github(), StubMappings.jira()];
  }
}
