import type { ObjectiveRecords } from '#src/objectives/contracts/objective-records.ts';

/** What a mapping reads of an initiative, epic or ticket to decide its stage. */
export type MappedItem = Pick<
  ObjectiveRecords['epics'][number],
  | 'state'
  | 'stage'
  | 'statusName'
  | 'statusCategory'
  | 'statusLabels'
  | 'projectStatus'
>;
