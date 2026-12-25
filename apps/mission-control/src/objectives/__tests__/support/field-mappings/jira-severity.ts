import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

/** The custom field a Jira site keeps priority in. */
export const jiraSeverity = { id: 'customfield_1', name: 'Severity' };

/** Ada's NBND space of the Jira site. */
export const nbnd = {
  userId: adaId,
  connectionId: jiraSiteId,
  scopeNodeId: 'NBND',
};
