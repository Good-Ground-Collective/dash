import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  graceId,
  linusId,
  ownedId,
  personalId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { SeededTrackerMappings } from '#src/objectives/__tests__/support/tracker-mappings/seeded-tracker-mappings.ts';
import { MappingRequests } from '#src/objectives/exposures/tracker-mapping-routes/__tests__/support/mapping-requests.ts';

let seeded: SeededTrackerMappings;
let requests: MappingRequests;

beforeEach(async () => {
  seeded = await new SeededTrackerMappings().seed();
  requests = new MappingRequests({ harness: seeded.harness });
});

afterEach(async () => {
  await seeded.harness.stop();
});

describe('GET /objectives/mappings', () => {
  it('lists the workspace’s mappings with what is unmapped and covered', async () => {
    const response = await requests.send(
      { url: '/objectives/mappings' },
      linusId,
    );

    expect(response.json()).toEqual({
      mappings: [
        {
          id: seeded.acmeId,
          provider: 'github',
          scopeKey: 'github:acme',
          title: 'Acme',
          site: null,
          unmappedCount: 2,
          github: { projectCount: 2, repositoryCount: 4 },
        },
        {
          id: seeded.spaceId,
          provider: 'jira',
          scopeKey: 'jira:acme.atlassian.net/NBND',
          title: 'NBND',
          site: 'acme.atlassian.net',
          unmappedCount: 1,
          github: null,
        },
      ],
    });
  });

  it('lists none of another workspace’s', async () => {
    const response = await requests.send(
      { url: '/objectives/mappings' },
      graceId,
    );

    expect(response.json()).toEqual({ mappings: [] });
  });
});

describe('GET /objectives/mappings/:mappingId', () => {
  it('answers every stage row, the seen values and the priority rows', async () => {
    await requests.put(`${seeded.acmeId}/stages/doing`, {
      values: ['status:wip'],
      source: 'label',
    });

    const response = await requests.send({
      url: `/objectives/mappings/${seeded.acmeId}`,
    });

    expect(response.json()).toMatchObject({
      title: 'Acme',
      stages: [
        { stage: 'todo', source: null, values: [] },
        { stage: 'doing', source: 'label', values: ['status:wip'] },
        { stage: 'review', source: null, values: [] },
        { stage: 'verification', source: null, values: [] },
        { stage: 'done', source: null, values: [] },
        { stage: 'wont_do', source: null, values: [] },
      ],
      values: [
        {
          source: 'project_status',
          value: 'In Progress',
          ticketCount: 2,
          placed: false,
        },
        { source: 'label', value: 'status:wip', ticketCount: 3, placed: true },
      ],
      priority: { field: null, values: [] },
      dueDateField: null,
      fields: [],
      fieldsError: null,
    });
  });

  it('answers a space’s seen priority values beside its P rows', async () => {
    const response = await requests.send({
      url: `/objectives/mappings/${seeded.spaceId}`,
    });

    expect(response.json()).toMatchObject({
      values: [{ source: 'status', value: 'Blocked', placed: false }],
      priority: {
        rows: [
          { priority: 'P1', values: ['High'] },
          { priority: 'P2', values: [] },
          { priority: 'P3', values: [] },
        ],
        values: [
          { value: 'High', ticketCount: 5, placed: true },
          { value: 'Someday', ticketCount: 2, placed: false },
        ],
      },
    });
  });
});

describe('PUT /objectives/mappings/:mappingId/stages/:stage', () => {
  it('lets any member set a row, restages and tells each connection once', async () => {
    const response = await requests.put(
      `${seeded.acmeId}/stages/review`,
      { values: ['status:wip'], source: 'label' },
      linusId,
    );

    expect(response.statusCode).toBe(200);
    expect(seeded.stages()).toEqual(['review', 'review', 'review']);
    expect(seeded.syncedConnections()).toEqual([
      { connectionId: ownedId },
      { connectionId: personalId },
    ]);
  });

  it('changes a row’s source', async () => {
    const path = `${seeded.acmeId}/stages/doing`;
    await requests.put(path, {
      values: ['status:wip'],
      source: 'label',
    });

    const response = await requests.put(path, {
      values: ['In Progress'],
      source: 'project_status',
    });

    expect(response.json().stages[1]).toEqual({
      stage: 'doing',
      source: 'project_status',
      values: ['In Progress'],
    });
  });

  it('takes a Jira row’s statuses without a source', async () => {
    const response = await requests.put(`${seeded.spaceId}/stages/doing`, {
      values: ['Blocked'],
    });

    expect(response.json().stages[1]).toEqual({
      stage: 'doing',
      source: 'status',
      values: ['Blocked'],
    });
  });

  it.each([
    { id: () => seeded.spaceId, body: { values: ['x'], source: 'label' } },
    { id: () => seeded.acmeId, body: { values: ['x'] } },
  ])('answers 400 STAGE_SOURCE_INVALID to $body', async ({ id, body }) => {
    const response = await requests.put(`${id()}/stages/doing`, body);

    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({ code: 'STAGE_SOURCE_INVALID' });
  });
});

describe('the priority and due date writes', () => {
  const severity = { id: 'Severity', name: 'Severity' };

  it('choose each field', async () => {
    await requests.put(`${seeded.acmeId}/priority`, {
      field: severity,
    });
    const response = await requests.put(`${seeded.acmeId}/due-date`, {
      field: { id: 'Ship date', name: 'Ship date' },
    });

    expect(response.json()).toMatchObject({
      priority: { field: severity },
      dueDateField: { id: 'Ship date', name: 'Ship date' },
    });
    expect(seeded.syncedConnections()).toHaveLength(4);
  });

  it('turn a space’s due dates off and back to Jira’s own', async () => {
    const path = `${seeded.spaceId}/due-date`;
    const off = await requests.put(path, { field: null });
    const jiraOwn = { id: 'duedate', name: 'Due date' };
    const on = await requests.put(path, { field: jiraOwn });

    expect([off.json().dueDateField, on.json().dueDateField]).toEqual([
      null,
      jiraOwn,
    ]);
  });

  it('set a P row, restaging the priorities', async () => {
    const response = await requests.put(`${seeded.spaceId}/priority/P2`, {
      values: ['Someday'],
    });

    expect(response.json()).toMatchObject({
      priority: {
        field: { id: 'priority', name: 'Priority' },
        rows: [
          { priority: 'P1', values: ['High'] },
          { priority: 'P2', values: ['Someday'] },
          { priority: 'P3', values: [] },
        ],
      },
    });
    expect(seeded.harness.mappingChanges.restagedPriorities).toEqual([
      seeded.spaceId,
    ]);
  });

  it('refuse a P row of an organization with no priority field', async () => {
    const response = await requests.put(`${seeded.acmeId}/priority/P1`, {
      values: ['High'],
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({
      code: 'PRIORITY_FIELD_NOT_CHOSEN',
    });
  });
});

describe('a value another row holds', () => {
  it('answers 409 VALUE_ALREADY_MAPPED to a stage row and changes nothing', async () => {
    await requests.put(`${seeded.acmeId}/stages/doing`, {
      values: ['status:wip'],
      source: 'label',
    });
    seeded.events.length = 0;

    const response = await requests.put(`${seeded.acmeId}/stages/review`, {
      values: ['status:wip'],
      source: 'label',
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'VALUE_ALREADY_MAPPED' });
    expect(seeded.stages()).toEqual(['doing', 'doing', 'doing']);
    expect(seeded.events).toEqual([]);
  });

  it('answers 409 VALUE_ALREADY_MAPPED to a P row', async () => {
    const response = await requests.put(`${seeded.spaceId}/priority/P3`, {
      values: ['High'],
    });

    expect(response.statusCode).toBe(409);
    expect(response.json()).toMatchObject({ code: 'VALUE_ALREADY_MAPPED' });
  });
});

describe('refusals', () => {
  it('answer 404 to every route on another workspace’s mapping', async () => {
    const answers = await Promise.all(
      requests
        .each(seeded.acmeId)
        .map(async (call) => requests.send(call, graceId)),
    );

    expect(
      answers.map((answer) => [answer.statusCode, answer.json().code]),
    ).toEqual(
      Array.from({ length: 5 }, () => [404, 'TRACKER_MAPPING_NOT_FOUND']),
    );
    expect(seeded.events).toEqual([]);
  });

  it('answer 401 to a signed-out caller', async () => {
    const answers = await Promise.all(
      [{ url: '/objectives/mappings' }, ...requests.each(seeded.acmeId)].map(
        async (call) => requests.send(call, null),
      ),
    );

    expect(answers.map(({ statusCode }) => statusCode)).toEqual(
      Array.from({ length: 6 }, () => 401),
    );
  });
});
