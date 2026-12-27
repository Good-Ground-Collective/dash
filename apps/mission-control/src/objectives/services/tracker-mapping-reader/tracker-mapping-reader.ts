import { prioritySchema } from '@dash/integrations-core';
import { z } from 'zod';

import type {
  TrackerMappingSummaryView,
  TrackerMappingView,
} from '#src/objectives/contracts/tracker-mappings/tracker-mapping-settings.ts';
import {
  type SeenTrackerValue,
  trackerMappingStages,
  type TrackerStageValues,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';
import { FieldMappingScopes } from '#src/objectives/definitions/field-mapping-scopes/field-mapping-scopes.ts';
import {
  type TrackerScope,
  TrackerScopes,
} from '#src/objectives/definitions/tracker-scopes/tracker-scopes.ts';
import { TrackerMappingNotFoundError } from '#src/objectives/definitions/tracker-mappings/tracker-mapping-errors.ts';
import type { TrackerFieldMapping } from '#src/objectives/repositories/tracker-mappings/tracker-field-repository.ts';
import type { TrackerMappingRepository } from '#src/objectives/repositories/tracker-mappings/tracker-mapping-repository.ts';
import type {
  TrackerScopeCatalog,
  TrackerScopeCoverage,
} from '#src/objectives/repositories/tracker-scope-catalog/tracker-scope-catalog.ts';
import type { TrackerFieldLister } from '#src/objectives/services/tracker-mapping-reader/tracker-field-lister.ts';

/** The workspace's mappings as the settings pages show them. */
export interface TrackerMappingReader {
  list(props: { workspaceId: string }): Promise<TrackerMappingSummaryView[]>;
  /** A mapping of another workspace throws `TrackerMappingNotFoundError`. */
  read(props: {
    workspaceId: string;
    mappingId: string;
  }): Promise<TrackerMappingView>;
}

const storedTrackerMappingReaderPropsSchema = z.object({
  mappings: z.custom<TrackerMappingRepository>(),
  catalog: z.custom<TrackerScopeCatalog>(),
  fieldLister: z.custom<TrackerFieldLister>(),
});

export class StoredTrackerMappingReader implements TrackerMappingReader {
  private readonly props: z.output<
    typeof storedTrackerMappingReaderPropsSchema
  >;

  constructor(props: z.input<typeof storedTrackerMappingReaderPropsSchema>) {
    this.props = storedTrackerMappingReaderPropsSchema.parse(props);
  }

  async list(props: {
    workspaceId: string;
  }): Promise<TrackerMappingSummaryView[]> {
    const summaries = await this.props.mappings.list(props);
    const scoped = summaries.flatMap((summary) => {
      const scope = TrackerScopes.parse(summary.scopeKey);
      return scope === null ? [] : [{ summary, scope }];
    });
    const coverage = await this.props.catalog.describe({
      workspaceId: props.workspaceId,
      scopes: scoped.map(({ scope }) => scope),
    });

    return scoped.map(({ summary, scope }) => {
      const covered = coverage.get(scope.key);
      return {
        ...summary,
        ...StoredTrackerMappingReader.named(scope, covered),
        github:
          scope.provider === 'github'
            ? {
                projectCount: covered?.projectCount ?? 0,
                repositoryCount: covered?.repositoryCount ?? 0,
              }
            : null,
      };
    });
  }

  async read(props: {
    workspaceId: string;
    mappingId: string;
  }): Promise<TrackerMappingView> {
    const { mappingId, workspaceId } = props;
    const { mapping, scope } = await this.held(props);
    const rows = await this.props.mappings.stageValues({ mappingId });
    const seen = await this.props.mappings.seenValues({ mappingId });
    const covered = (
      await this.props.catalog.describe({ workspaceId, scopes: [scope] })
    ).get(scope.key);
    const options = await this.props.fieldLister.of({
      workspaceId,
      scope,
      connectionIds: covered?.connectionIds ?? [],
    });

    return {
      id: mapping.id,
      provider: mapping.provider,
      scopeKey: mapping.scopeKey,
      ...StoredTrackerMappingReader.named(scope, covered),
      stages: StoredTrackerMappingReader.stages(mapping, rows),
      values: StoredTrackerMappingReader.statusValues(rows, seen),
      priority: StoredTrackerMappingReader.priority(mapping, seen),
      dueDateField: StoredTrackerMappingReader.dueDate(mapping),
      ...options,
    };
  }

  private async held(props: {
    workspaceId: string;
    mappingId: string;
  }): Promise<{ mapping: TrackerFieldMapping; scope: TrackerScope }> {
    const held = await this.props.mappings.fieldMappings(props);
    const mapping = held.find(({ id }) => id === props.mappingId);
    const scope = TrackerScopes.parse(mapping?.scopeKey ?? '');
    if (mapping === undefined || scope === null) {
      throw new TrackerMappingNotFoundError({ mappingId: props.mappingId });
    }
    return { mapping, scope };
  }

  /** A space that chose nothing reads Jira’s own Due date, and one that chose none reads none. */
  private static dueDate(
    mapping: TrackerFieldMapping,
  ): TrackerMappingView['dueDateField'] {
    const { provider, dueDateField } = mapping;
    if (dueDateField?.id === FieldMappingScopes.NO_DUE_DATE.id) {
      return null;
    }
    return (
      dueDateField ??
      (FieldMappingScopes.isJiraSpace(provider)
        ? FieldMappingScopes.JIRA_DUE_DATE_FIELD
        : null)
    );
  }

  private static named(
    scope: TrackerScope,
    covered: TrackerScopeCoverage | undefined,
  ): { title: string; site: string | null } {
    return scope.provider === 'github'
      ? { title: covered?.title ?? scope.login, site: null }
      : { title: scope.spaceKey, site: scope.site };
  }

  private static stages(
    mapping: TrackerFieldMapping,
    rows: readonly TrackerStageValues[],
  ): TrackerMappingView['stages'] {
    const emptySource = mapping.provider === 'jira' ? 'status' : null;
    return trackerMappingStages.map((stage) => {
      const row = rows.find((held) => held.stage === stage);
      return {
        stage,
        source: row?.source ?? emptySource,
        values: row?.values ?? [],
      };
    });
  }

  private static statusValues(
    rows: readonly TrackerStageValues[],
    seen: readonly SeenTrackerValue[],
  ): TrackerMappingView['values'] {
    return seen.flatMap(({ kind, value, ticketCount }) => {
      if (kind === 'priority') {
        return [];
      }
      const placed = rows.some(
        (row) => row.source === kind && row.values.includes(value),
      );
      return [{ source: kind, value, ticketCount, placed }];
    });
  }

  private static priority(
    mapping: TrackerFieldMapping,
    seen: readonly SeenTrackerValue[],
  ): TrackerMappingView['priority'] {
    const placed = new Set(mapping.priorities.map(({ value }) => value));
    return {
      field: mapping.priorityField,
      rows: prioritySchema.options.map((priority) => ({
        priority,
        values: mapping.priorities
          .filter((row) => row.priority === priority)
          .map(({ value }) => value),
      })),
      values: seen
        .filter(({ kind }) => kind === 'priority')
        .map(({ value, ticketCount }) => ({
          value,
          ticketCount,
          placed: placed.has(value),
        })),
    };
  }
}
