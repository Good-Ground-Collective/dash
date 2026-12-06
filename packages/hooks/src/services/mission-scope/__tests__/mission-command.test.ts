import { describe, expect, it } from 'vitest';

import {
  type MissionCommandAction,
  MissionCommand,
} from '#src/services/mission-scope/mission-command.js';

const startEpic: MissionCommandAction = {
  verb: 'start',
  kind: 'epic',
  id: '662',
};
const stop: MissionCommandAction = { verb: 'stop' };

describe('MissionCommand', () => {
  it.each<[string, MissionCommandAction | undefined]>([
    ['flight-rules mission start epic 662', startEpic],
    [
      'flight-rules mission start initiative launch-plan',
      { verb: 'start', kind: 'initiative', id: 'launch-plan' },
    ],
    ['flight-rules mission start epic #662', { ...startEpic, id: '#662' }],
    ['flight-rules mission start epic 662 --json', startEpic],
    ['  flight-rules   mission  start  epic  662  ', startEpic],
    ['/usr/local/bin/flight-rules mission start epic 662', startEpic],
    ['./node_modules/.bin/flight-rules mission start epic 662', startEpic],
    ['FLIGHT_RULES_DEBUG=1 flight-rules mission start epic 662', startEpic],
    [
      'npx @good-ground-collective/flight-rules mission start epic 662',
      startEpic,
    ],
    [
      'npx -y @good-ground-collective/flight-rules@latest mission start epic 662',
      startEpic,
    ],
    [
      'pnpm dlx @good-ground-collective/flight-rules mission start epic 662',
      startEpic,
    ],
    ['cd /work/dash && flight-rules mission start epic 662', startEpic],
    ['cd "/work/my repo" && flight-rules mission start epic 662', startEpic],
    ['cd /work/dash; flight-rules mission start epic 662 | tee log', startEpic],
    ['false || flight-rules mission start epic 662', startEpic],
    ['"flight-rules" mission start epic 662', startEpic],
    ['flight-rules mission stop', stop],
    ['cd /work/dash && flight-rules mission stop', stop],
    ['npx @good-ground-collective/flight-rules mission stop', stop],
    ['flight-rules mission status epic 662', undefined],
    ['flight-rules mission status initiative 3', undefined],
    ['flight-rules mission start', undefined],
    ['flight-rules mission start epic', undefined],
    ['flight-rules mission start story 662', undefined],
    ['flight-rules mission start epic $(date)', undefined],
    ['flight-rules ticket create --title mission', undefined],
    ['flight-rules charter', undefined],
    ['npx some-other-package mission start epic 662', undefined],
    ['npx cowsay @good-ground-collective/flight-rules mission stop', undefined],
    ['my-flight-rules mission start epic 662', undefined],
    ['echo flight-rules mission start epic 662', undefined],
    ['echo "done && flight-rules mission start epic 662"', undefined],
    ["git commit -m 'flight-rules mission stop'", undefined],
    ['', undefined],
  ])('reads %j', (command, expected) => {
    expect(MissionCommand.parse(command)).toEqual(expected);
  });

  it('reads nothing from a missing command', () => {
    expect(MissionCommand.parse(undefined)).toBeUndefined();
  });
});
