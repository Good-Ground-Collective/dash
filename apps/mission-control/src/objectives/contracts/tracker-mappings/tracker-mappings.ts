/** The Dash stages a mapping places tracker values in, furthest along last. */
export const trackerMappingStages = [
  'todo',
  'doing',
  'review',
  'verification',
  'done',
  'wont_do',
] as const;

/** Where a placed value is read from: a GitHub label or Project Status, or a Jira status. */
export const trackerValueSources = [
  'label',
  'project_status',
  'status',
] as const;

export const trackerValueKinds = [...trackerValueSources, 'priority'] as const;

export const trackerMappingProviders = ['github', 'jira'] as const;

export type TrackerMappingStage = (typeof trackerMappingStages)[number];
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
  /** Seen statuses, labels and Project Status options that no stage row holds. */
  unmappedCount: number;
}

/** One stage row of a mapping. */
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
