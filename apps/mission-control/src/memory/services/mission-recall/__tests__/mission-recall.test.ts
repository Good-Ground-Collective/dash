import { beforeEach, describe, expect, it } from 'vitest';

import { noteIds } from '#src/memory/__tests__/support/mission-note-fixtures.ts';

import {
  RecallWorld,
  recallNodes as node,
  recallScopes as scope,
} from '#src/memory/__tests__/support/recall-world.ts';

const placed = RecallWorld.placed;

let world: RecallWorld;

beforeEach(() => {
  world = new RecallWorld();
});

describe('recalling for an epic', () => {
  it('an epic recalls its notes and its initiatives’ notes', async () => {
    await world.tracker.read({
      epics: [node.epic],
      initiatives: [node.initiative],
      placements: [placed('i5', 'e979')],
    });
    const handoff = await world.file('handoff', scope.epic);
    const problem = await world.file('problem', scope.epic);
    const observation = await world.file('observation', scope.initiative);
    const decision = await world.file('decision', scope.initiative);

    expect(await world.recalled(scope.epic)).toEqual([
      handoff,
      decision,
      problem,
      observation,
    ]);
  });

  it('an epic in two Projects recalls both initiatives', async () => {
    await world.tracker.read({
      epics: [node.epic],
      initiatives: [node.initiative, node.otherInitiative],
      placements: [placed('i5', 'e979'), placed('i6', 'e979')],
    });
    const first = await world.file('decision', scope.initiative);
    const second = await world.file('decision', scope.otherInitiative);

    expect((await world.recalled(scope.epic)).toSorted()).toEqual(
      [first, second].toSorted(),
    );
  });

  it('puts the mission’s own notes first within a kind, newest first', async () => {
    await world.tracker.read({
      epics: [node.epic],
      initiatives: [node.initiative],
      placements: [placed('i5', 'e979')],
    });
    const inherited = await world.file('decision', scope.initiative, {
      writtenAt: new Date('2026-12-09T10:00:00Z'),
    });
    const older = await world.file('decision', scope.epic, {
      writtenAt: new Date('2026-12-05T10:00:00Z'),
    });
    const newer = await world.file('decision', scope.epic, {
      writtenAt: new Date('2026-12-06T10:00:00Z'),
    });

    expect(await world.recalled(scope.epic)).toEqual([newer, older, inherited]);
  });
});

describe('recalling for an initiative', () => {
  it('an initiative recalls its epics’ decisions and open problems only', async () => {
    await world.tracker.read({
      epics: [node.epic, node.siblingEpic],
      initiatives: [node.initiative],
      placements: [placed('i5', 'e979'), placed('i5', 'e980')],
    });
    const own = await world.file('observation', scope.initiative);
    const ownHandoff = await world.file('handoff', scope.initiative);
    const decision = await world.file('decision', scope.epic);
    const problem = await world.file('problem', scope.siblingEpic);
    await world.file('observation', scope.epic);
    await world.file('handoff', scope.siblingEpic);

    expect((await world.recalled(scope.initiative)).toSorted()).toEqual(
      [own, ownHandoff, decision, problem].toSorted(),
    );
  });
});

describe('leaving notes out', () => {
  it('never returns another workspace’s notes or a scope outside the rules', async () => {
    await world.tracker.read({
      epics: [node.epic, node.siblingEpic],
      initiatives: [node.initiative],
      placements: [placed('i5', 'e979')],
    });
    const mine = await world.file('decision', scope.epic);
    const elsewhere = { workspaceId: noteIds.otherWorkspace };
    await world.file('decision', scope.epic, elsewhere);
    await world.file('decision', scope.initiative, elsewhere);
    await world.file('decision', scope.siblingEpic);
    await world.file('decision', scope.otherInitiative);

    expect(await world.recalled(scope.epic)).toEqual([mine]);
  });

  it('leaves out replaced notes and fixed problems', async () => {
    const earlier = await world.file('decision', scope.epic);
    const current = await world.file('decision', scope.epic, {
      replaces: earlier,
    });
    await world.file('handoff', scope.epic);
    const handoff = await world.file('handoff', scope.epic);
    const open = await world.file('problem', scope.epic);
    await world.file('problem', scope.epic, {
      fields: {
        whatBroke: 'Fixed.',
        tried: 'Patch.',
        fixed: true,
        area: 'tooling',
      },
    });

    expect((await world.recalled(scope.epic)).toSorted()).toEqual(
      [current, handoff, open].toSorted(),
    );
  });
});

describe('closed and unknown missions', () => {
  it('a closed epic contributes nothing', async () => {
    await world.tracker.read({ epics: [{ ...node.epic, closed: true }] });
    await world.file('handoff', scope.epic);

    expect(await world.recalled(scope.epic)).toEqual([]);
  });

  it('a closed initiative contributes nothing to its epics or itself', async () => {
    await world.tracker.read({
      epics: [node.epic],
      initiatives: [{ ...node.initiative, closed: true }],
      placements: [placed('i5', 'e979')],
    });
    const own = await world.file('handoff', scope.epic);
    await world.file('decision', scope.initiative);

    expect(await world.recalled(scope.epic)).toEqual([own]);
    expect(await world.recalled(scope.initiative)).toEqual([]);
  });

  it('a closed epic contributes nothing to its initiative', async () => {
    await world.tracker.read({
      epics: [{ ...node.epic, closed: true }, node.siblingEpic],
      initiatives: [node.initiative],
      placements: [placed('i5', 'e979'), placed('i5', 'e980')],
    });
    await world.file('decision', scope.epic);
    const open = await world.file('decision', scope.siblingEpic);

    expect(await world.recalled(scope.initiative)).toEqual([open]);
  });

  it('a reopened epic is recalled again', async () => {
    await world.tracker.read({ epics: [{ ...node.epic, closed: true }] });
    const note = await world.file('handoff', scope.epic);
    expect(await world.recalled(scope.epic)).toEqual([]);

    await world.tracker.read({ epics: [node.epic] });

    expect(await world.recalled(scope.epic)).toEqual([note]);
  });

  it('a scope with no record counts as open', async () => {
    const note = await world.file('handoff', scope.epic);

    expect(await world.recalled(scope.epic)).toEqual([note]);
  });
});
