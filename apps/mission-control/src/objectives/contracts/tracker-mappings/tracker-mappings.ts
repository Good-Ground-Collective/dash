import {
  type WorkItemStage,
  workItemStageSchema,
} from '@dash/integrations-core';

/** The Dash stages a mapping places tracker values in, furthest along last. */
export const trackerMappingStages = workItemStageSchema.options;

/** Where a placed value is read from: a GitHub label or Project Status, or a Jira status. */
export const trackerValueSources = [
  'label',
  'project_status',
  'status',
] as const;

export const trackerValueKinds = [...trackerValueSources, 'priority'] as const;

export const trackerMappingProviders = ['github', 'jira'] as const;

export type TrackerMappingStage = WorkItemStage;
export type TrackerValueSource = (typeof trackerValueSources)[number];
export type TrackerValueKind = (typeof trackerValueKinds)[number];
export type TrackerMappingProvider = (typeof trackerMappingProviders)[number];

/** The mapping a workspace holds for one GitHub organization or Jira space. */
export interface TrackerMapping {
  id: string;
  workspaceId: string;
  provider: TrackerMappingProvider;
  scopeKey: string;
}

export interface TrackerMappingSummary {
  id: string;
  provider: TrackerMappingProvider;
  scopeKey: string;
  /** What the tracker calls the scope, when its key is not its name. Null until a read meets it. */
  scopeName: string | null;
  /** Seen statuses, labels and Project Status options that no stage row holds. */
  unmappedCount: number;
}

export interface TrackerStageValues {
  stage: TrackerMappingStage;
  source: TrackerValueSource;
  values: string[];
}

/** A value a read met in a scope, with the number of tickets that carried it. */
export interface SeenTrackerValue {
  kind: TrackerValueKind;
  value: string;
  ticketCount: number;
}
