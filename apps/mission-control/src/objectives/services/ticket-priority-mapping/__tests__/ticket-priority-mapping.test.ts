import { describe, expect, it } from 'vitest';

import { launchProject } from '#src/connections/__tests__/support/github-project-follow-support.ts';
import { GithubSeverityReads } from '#src/objectives/__tests__/support/field-mappings/github-severity-reads.ts';
import { JiraReconciling } from '#src/objectives/__tests__/support/jira-reconciling.ts';
import { Reconciling } from '#src/objectives/__tests__/support/reconciling.ts';
import {
  jiraSeverity,
  nbnd,
} from '#src/objectives/__tests__/support/field-mappings/jira-severity.ts';
import {
  adaId,
  ObjectivesFixtures,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { SeverityReads } from '#src/objectives/services/ticket-priority-mapping/__tests__/support/severity-reads.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const founding = { workspaceId: foundingWorkspaceId };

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

    const [mapping] = await jira.fieldMappings.listFor({
      userId: adaId,
      ...founding,
    });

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

describe('StoredTicketPriorityMapping on a GitHub read', () => {
  it('maps and records each value under the login that owns the epic’s first Project', async () => {
    const github = new Reconciling();
    github.tracker.snapshot = GithubSeverityReads.of({
      T1: ['acme'],
      T2: ['globex', 'acme'],
    });
    await github.fieldMappings.setChoice({
      userId: adaId,
      ...founding,
      connectionId: ownedId,
      scopeNodeId: 'acme',
      setting: 'field',
      kind: 'priority',
      field: { id: 'Severity', name: 'Severity' },
    });
    await github.sync();
    await github.fieldMappings.setValue({
      userId: adaId,
      ...founding,
      connectionId: ownedId,
      scopeNodeId: 'acme',
      setting: 'value',
      fieldId: 'Severity',
      rawValue: 'High',
      priority: 'P3',
    });

    await github.sync();

    expect(
      github
        .stored()
        ?.records.tickets.map(({ nodeId, priority }) => [nodeId, priority]),
    ).toEqual([
      ['T1', 'P3'],
      ['T2', 'P1'],
    ]);
    const [mapping] = await github.fieldMappings.listFor({
      userId: adaId,
      ...founding,
    });
    expect(mapping?.values).toEqual([
      { rawValue: 'High', defaultPriority: 'P1', overridePriority: 'P3' },
    ]);
  });
});

describe('StoredTicketPriorityMapping on a personal GitHub account’s read', () => {
  it('maps the ticket under the login in its /users/ Project address', async () => {
    const github = new Reconciling({
      target: ObjectivesFixtures.target({
        account: { login: 'ada', kind: 'user' },
      }),
      tokens: new Map([[ownedId, 'fake-projects-token']]),
      follows: [{ ...launchProject, owner: 'ada' }],
    });
    github.tracker.snapshot = GithubSeverityReads.of({ T1: ['ada'] }, 'users');
    const scope = {
      userId: adaId,
      ...founding,
      connectionId: ownedId,
      scopeNodeId: 'ada',
    };
    const chosen = await github.fieldMappings.setChoice({
      ...scope,
      setting: 'field',
      kind: 'priority',
      field: { id: 'Severity', name: 'Severity' },
    });
    await github.sync();
    const overridden = await github.fieldMappings.setValue({
      ...scope,
      setting: 'value',
      fieldId: 'Severity',
      rawValue: 'High',
      priority: 'P2',
    });

    await github.sync();

    expect([chosen, overridden]).toEqual([
      { workspaceId: foundingWorkspaceId },
      { workspaceId: foundingWorkspaceId },
    ]);
    expect(
      github
        .stored()
        ?.records.tickets.map(({ nodeId, priority }) => [nodeId, priority]),
    ).toEqual([['T1', 'P2']]);
  });
});
