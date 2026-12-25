import { describe, expect, it } from 'vitest';

import { JiraReconciling } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import {
  jiraSeverity,
  nbnd,
} from '#src/objectives/__tests__/support/field-mappings/jira-severity.ts';
import { adaId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { SeverityReads } from '#src/objectives/services/ticket-priority-mapping/__tests__/support/severity-reads.ts';

describe('StoredTicketPriorityMapping on a Jira read', () => {
  it('maps each value by its own space’s choice, and the rest by the default rule', async () => {
    const jira = new JiraReconciling();
    jira.tracker.snapshot = SeverityReads.of({
      'NBND-1': {
        priorityRaw: 'Sev 1',
        priorityFieldId: jiraSeverity.id,
      },
      'NBND-2': {
        priorityRaw: 'Cosmetic',
        priorityFieldId: jiraSeverity.id,
      },
      'NBND-3': { priorityRaw: null, priorityFieldId: jiraSeverity.id },
      'FRT-1': { priorityRaw: 'Urgent', priorityFieldId: 'priority' },
    });
    await jira.sync();
    await SeverityReads.choose(jira);
    await jira.fieldMappings.setValue({
      ...nbnd,
      setting: 'value',
      fieldId: jiraSeverity.id,
      rawValue: 'Sev 1',
      priority: 'P2',
    });

    await jira.sync();

    expect(SeverityReads.priorities(jira)).toEqual([
      ['NBND-1', 'P2'],
      ['NBND-2', null],
      ['NBND-3', null],
      ['FRT-1', 'P1'],
    ]);
  });

  it('ranks a value of a field the space no longer reads by the default rule', async () => {
    const jira = new JiraReconciling();
    jira.tracker.snapshot = SeverityReads.of({
      'NBND-1': { priorityRaw: 'Sev 1', priorityFieldId: jiraSeverity.id },
    });
    await jira.sync();
    await SeverityReads.choose(jira);
    await jira.fieldMappings.setValue({
      ...nbnd,
      setting: 'value',
      fieldId: jiraSeverity.id,
      rawValue: 'Sev 1',
      priority: 'P2',
    });
    jira.tracker.snapshot = SeverityReads.of({
      'NBND-1': { priorityRaw: 'Sev 1', priorityFieldId: 'priority' },
    });

    await jira.sync();

    expect(SeverityReads.priorities(jira)).toEqual([['NBND-1', null]]);
  });
});

describe('StoredTicketPriorityMapping recording a Jira read', () => {
  it('records every value read under its space and the field it came from', async () => {
    const jira = new JiraReconciling();
    jira.tracker.snapshot = SeverityReads.of({
      'NBND-1': {
        priorityRaw: 'Cosmetic',
        priorityFieldId: jiraSeverity.id,
      },
      'NBND-2': { priorityRaw: null, priorityFieldId: jiraSeverity.id },
    });
    await jira.sync();
    await SeverityReads.choose(jira);

    const [mapping] = await jira.fieldMappings.listFor({ userId: adaId });

    expect(mapping?.values).toEqual([
      { rawValue: 'Cosmetic', defaultPriority: null, overridePriority: null },
    ]);
  });

  it('keeps the priority of a ticket whose tracker reports no raw value', async () => {
    const jira = new JiraReconciling();
    jira.tracker.snapshot = SeverityReads.of({ 'NBND-1': {} });

    await jira.sync();

    expect(SeverityReads.priorities(jira)).toEqual([['NBND-1', 'P3']]);
  });
});
