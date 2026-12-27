import { stageMapping, type WorkItemStage } from '@dash/integrations-core';
import { z } from 'zod';

import type { MappedItem } from '#src/objectives/contracts/tracker-mappings/mapped-item.ts';
import {
  type TrackerMappingProvider,
  trackerMappingProviders,
  trackerMappingStages,
  type TrackerStageValues,
  type TrackerValueSource,
} from '#src/objectives/contracts/tracker-mappings/tracker-mappings.ts';

const mappedStageResolverPropsSchema = z.object({
  provider: z.enum(trackerMappingProviders),
  rows: z
    .custom<readonly TrackerStageValues[]>(Array.isArray)
    .describe('The stage rows of the item’s mapping.'),
});

export interface StageResolver {
  stageOf(item: MappedItem): WorkItemStage;
}

/**
 * The stage one mapping gives an item. A value matches only a row of its own source, and when
 * rows from several sources match, the furthest-along stage wins. A closed GitHub issue keeps
 * the stage its close reason gave it.
 */
export class MappedStageResolver implements StageResolver {
  private readonly provider: TrackerMappingProvider;
  private readonly rows: readonly TrackerStageValues[];

  constructor(props: z.input<typeof mappedStageResolverPropsSchema>) {
    const parsed = mappedStageResolverPropsSchema.parse(props);
    this.provider = parsed.provider;
    this.rows = parsed.rows;
  }

  stageOf(item: MappedItem): WorkItemStage {
    if (this.provider === 'github' && item.state === 'closed') {
      return item.stage;
    }
    return (
      this.mappedStage(item) ??
      (this.provider === 'github'
        ? this.githubDefault(item)
        : this.jiraDefault(item))
    );
  }

  private mappedStage(item: MappedItem): WorkItemStage | undefined {
    const carried = this.carriedValues(item);
    const matched = new Set(
      this.rows
        .filter(({ source, values }) =>
          values.some((value) => carried.get(source)?.includes(value)),
        )
        .map(({ stage }) => stage),
    );
    return trackerMappingStages.findLast((stage) => matched.has(stage));
  }

  private carriedValues(
    item: MappedItem,
  ): ReadonlyMap<TrackerValueSource, readonly string[]> {
    if (this.provider === 'jira') {
      return new Map([['status', [item.statusName]]]);
    }
    return new Map<TrackerValueSource, readonly string[]>([
      ['label', item.statusLabels ?? []],
      [
        'project_status',
        item.projectStatus === null ? [] : [item.projectStatus],
      ],
    ]);
  }

  private githubDefault(item: MappedItem): WorkItemStage {
    return stageMapping.stageOf({
      name: item.projectStatus ?? 'Open',
      category: null,
    });
  }

  private jiraDefault(item: MappedItem): WorkItemStage {
    return stageMapping.stageOf({
      name: item.statusName,
      category: item.statusCategory,
    });
  }
}
