import { jiraSiteId } from '#src/objectives/__tests__/support/jira-reconciling.ts';

/** The custom field a Jira site keeps priority in. */
export const jiraSeverity = { id: 'customfield_1', name: 'Severity' };

/** The NBND space of the Jira site. */
export const nbnd = {
  connectionId: jiraSiteId,
  scopeNodeId: 'NBND',
};
