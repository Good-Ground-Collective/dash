import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
  vi,
} from 'vitest';

import {
  BriefingWorkflowsFixture,
  settle,
} from '#src/briefing/__tests__/support/briefing-workflows-fixture.ts';
import { ScriptedWriter } from '#src/briefing/__tests__/support/workflows/scripted-writer.ts';
import { pricedModels } from '#src/briefing/__tests__/support/workflows/written-briefing.ts';
import { SampleSnapshot } from '#src/briefing/__tests__/support/sample-snapshot.ts';
import { PricedBriefingRunBudget } from '#src/briefing/services/briefing-run-budget/briefing-run-budget.ts';
import {
  adaId,
  otherWorkspaceId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { BudgetMonth } from '#src/spend/services/budget-month/budget-month.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const [standard, dear] = pricedModels;
const now = new Date('2026-12-15T12:00:00Z');
const databaseUrl = inject('databaseUrl');
const fixture = new BriefingWorkflowsFixture();
const ada = { userId: adaId, workspaceId: foundingWorkspaceId };
const { briefings, writer, workflows } = fixture;

beforeAll(async () => {
  if (databaseUrl !== null) {
    await fixture.launch({
      databaseUrl,
      database: 'dash_test_briefing_models',
    });
  }
});

beforeEach(() => {
  fixture.begin();
});

afterEach(async () => {
  fixture.end();
  if (databaseUrl !== null) {
    await fixture.untilSettled();
  }
});

afterAll(async () => {
  await fixture.stop();
});

class Budgets {
  static choosing(briefingModel: string): PricedBriefingRunBudget {
    return new PricedBriefingRunBudget({
      models: pricedModels,
      budget: {
        standing: async () => ({
          month: BudgetMonth.of({ now, timeZone: 'UTC' }),
          spentMicroUsd: 1,
          capMicroUsd: 2,
          briefingModel,
        }),
      },
    });
  }
}

describe('PricedBriefingRunBudget', () => {
  const asOf = { workspaceId: foundingWorkspaceId, now };

  it('prices the model the workspace chose', async () => {
    await expect(Budgets.choosing('gpt-other').of(asOf)).resolves.toEqual({
      spentMicroUsd: 1,
      capMicroUsd: 2,
      model: dear,
    });
  });

  it('takes the default for a model that is not offered', async () => {
    await expect(
      Budgets.choosing('gpt-retired').of(asOf),
    ).resolves.toMatchObject({ model: standard });
  });

  it('checks the worst case of the chosen model', async () => {
    const scripted = new ScriptedWriter();
    const budget = await Budgets.choosing('gpt-other').of(asOf);

    PricedBriefingRunBudget.affords({
      ...budget,
      writer: scripted,
      snapshot: SampleSnapshot.build(),
      attempts: 2,
    });

    expect(scripted.checked).toEqual(['gpt-other']);
  });
});

describe.skipIf(databaseUrl === null)(
  'a briefing model chosen per workspace',
  () => {
    it('records each workspace’s own model and prices for the same token counts', async () => {
      fixture.join(adaId, otherWorkspaceId);
      await fixture.choose(otherWorkspaceId, { briefingModel: 'gpt-other' });

      await workflows.regenerate({ ...ada, trigger: 'manual' });
      await workflows.regenerate({
        userId: adaId,
        workspaceId: otherWorkspaceId,
        trigger: 'manual',
      });

      await vi.waitFor(() => {
        expect(briefings.briefings).toHaveLength(2);
      }, settle);
      const [first, second] = briefings.briefings;
      expect(first?.run).toMatchObject({ model: standard.model });
      expect(second?.run).toMatchObject({ model: dear.model });
      expect([first?.run.prices, second?.run.prices]).toEqual([
        standard.prices,
        dear.prices,
      ]);
      expect([first?.costMicroUsd, second?.costMicroUsd]).toEqual([200, 2000]);
      expect(writer.checked).toEqual(['gpt-default', 'gpt-other']);
    }, 30_000);
  },
);
