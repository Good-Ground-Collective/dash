import { describe, expect, it } from 'vitest';

import type { TaskMission } from '#src/tasks/contracts/task-mission.ts';
import { MissionPrompt } from '#src/tasks/missions/services/mission-prompt/mission-prompt.ts';

const mission: TaskMission = {
  objectiveId: 'I_epic',
  scopeKind: 'epic',
  scopeId: '1197',
  settings: {
    trustedLogins: ['octocat', 'coderabbitai[bot]'],
    baseBranch: 'main',
    ticketsInFlight: 3,
    sandbox: 'container',
  },
};

describe('MissionPrompt', () => {
  it('names the skill, the scope and the command that records the go-ahead', () => {
    expect(MissionPrompt.of(mission)).toBe(
      [
        'Use the flight-rules orchestrate skill to run the epic 1197 mission to the end.',
        'The owner started it from Dash, and that is the go-ahead. Start it with:',
        "flight-rules mission start epic 1197 --trust octocat --trust 'coderabbitai[bot]' --base main",
        "Don't ask for the go-ahead again. Ask every other question with ask_human.",
      ].join('\n'),
    );
  });

  it('ends with the notes it is given', () => {
    expect(
      MissionPrompt.of(mission, ['Name them in each ticket.'])
        .split('\n')
        .at(-1),
    ).toBe('Name them in each ticket.');
  });

  it('titles the thread after what the mission runs', () => {
    expect(MissionPrompt.title(mission)).toBe('Run the epic 1197 mission');
  });
});
