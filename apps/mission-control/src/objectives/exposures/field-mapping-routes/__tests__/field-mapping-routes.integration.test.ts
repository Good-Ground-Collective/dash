import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { graceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import {
  acmeScope,
  highValue,
  priorityField,
  ServedFieldMappingSettings,
  severity,
} from '#src/objectives/exposures/field-mapping-routes/__tests__/support/served-field-mapping-settings.ts';

let served: ServedFieldMappingSettings;

beforeEach(async () => {
  served = new ServedFieldMappingSettings();
  await served.seeHigh();
});

afterEach(async () => {
  await served.stop();
});

describe('/objectives/field-mapping', () => {
  it('lists each organization with nothing chosen', async () => {
    const response = await served.send({ method: 'GET' });

    expect(response.json()).toEqual({
      mappings: [
        {
          ...acmeScope,
          provider: 'github',
          title: 'acme',
          account: 'acme',
          priorityField: null,
          dueDateField: null,
          values: [],
        },
      ],
    });
  });

  it('chooses a field and a value’s priority, then resets the value', async () => {
    await served.send({
      method: 'PUT',
      payload: { ...priorityField, field: severity },
    });
    await served.send({
      method: 'PUT',
      payload: { ...highValue, priority: 'P2' },
    });

    expect(await served.firstMapping()).toMatchObject({
      priorityField: severity,
      values: [
        { rawValue: 'High', defaultPriority: 'P1', overridePriority: 'P2' },
      ],
    });

    const reset = await served.send({ method: 'DELETE', query: highValue });

    expect(reset.statusCode).toBe(200);
    expect(await served.firstMapping()).toMatchObject({
      values: [{ overridePriority: null }],
    });
  });
});

describe('refusals on /objectives/field-mapping', () => {
  it('needs a signed-in person', async () => {
    const response = await served.send({ method: 'GET' }, null);

    expect(response.statusCode).toBe(401);
  });

  it('answers 404 to another person’s change and reset', async () => {
    const change = await served.send(
      { method: 'PUT', payload: { ...priorityField, field: severity } },
      graceId,
    );
    const reset = await served.send(
      { method: 'DELETE', query: priorityField },
      graceId,
    );

    expect([change.statusCode, reset.statusCode]).toEqual([404, 404]);
    expect(change.json()).toMatchObject({ code: 'FIELD_MAPPING_NOT_FOUND' });
    expect(await served.firstMapping()).toMatchObject({ priorityField: null });
  });

  it.each([
    { ...highValue, priority: 'P4' },
    { ...priorityField, kind: 'status', field: severity },
  ])('answers 400 to %o', async (payload) => {
    const response = await served.send({ method: 'PUT', payload });

    expect(response.statusCode).toBe(400);
  });
});
