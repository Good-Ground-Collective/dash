import { describe, expect, it } from 'vitest';

import {
  type MissionCommandAction,
  MissionCommand,
} from '#src/services/mission-scope/mission-command.js';

const context = { cwd: '/session/start', home: '/home/dev' };
const startEpic: MissionCommandAction = {
  verb: 'start',
  kind: 'epic',
  id: '662',
  directory: context.cwd,
};
const stop: MissionCommandAction = { verb: 'stop' };
const fr = 'flight-rules mission start epic 662';

describe('MissionCommand accepts', () => {
  it.each<[string, MissionCommandAction]>([
    [fr, startEpic],
    [
      'flight-rules mission start initiative launch-plan',
      { ...startEpic, kind: 'initiative', id: 'launch-plan' },
    ],
    [`${fr} --json`, startEpic],
    [`  flight-rules   mission  start  epic  662  `, startEpic],
    [`/usr/local/bin/${fr}`, startEpic],
    [`./node_modules/.bin/${fr}`, startEpic],
    [`FLIGHT_RULES_DEBUG=1 ${fr}`, startEpic],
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
    [
      'pnpm dlx @good-ground-collective/flight-rules@1.2.3 mission start epic 662',
      startEpic,
    ],
    [`"flight-rules" mission start epic 662`, startEpic],
    ['flight-rules mission stop', stop],
    ['npx @good-ground-collective/flight-rules mission stop', stop],
    ['cd /work/dash && flight-rules mission stop', stop],
  ])('reads %j', (command, expected) => {
    expect(MissionCommand.parse(command, context)).toEqual(expected);
  });
});

describe('MissionCommand accepts one leading cd', () => {
  it.each<[string, string]>([
    ['cd /work/dash', '/work/dash'],
    ['cd "/work/my repo"', '/work/my repo'],
    ["cd '/work/my repo'", '/work/my repo'],
    ['cd ~', '/home/dev'],
    ['cd ~/dash', '/home/dev/dash'],
    ['cd dash', '/session/start/dash'],
    ['cd ../dash', '/session/dash'],
    ['cd -- /work', '/work'],
    ['cd -', context.cwd],
    ['cd', context.cwd],
    ['cd $REPO', context.cwd],
    ['cd "$HOME/dash"', context.cwd],
  ])('starts a mission after %j in %j', (cd, directory) => {
    expect(MissionCommand.parse(`${cd} && ${fr}`, context)).toEqual({
      ...startEpic,
      directory,
    });
  });

  it('starts through npx after the cd', () => {
    expect(
      MissionCommand.parse(
        'cd /work && npx @good-ground-collective/flight-rules mission start epic 662',
        context,
      ),
    ).toEqual({ ...startEpic, directory: '/work' });
  });
});

describe('MissionCommand rejects', () => {
  it.each<string>([
    'flight-rules mission start epic 1 || flight-rules mission stop',
    'false && flight-rules mission start epic 1',
    'flight-rules mission start epic 1 && true',
    'flight-rules mission start epic 662 && cd /work',
    'cd /a && cd /b && flight-rules mission start epic 1',
    'cd /a && true && flight-rules mission start epic 1',
    'cd /a b && flight-rules mission start epic 1',
    'echo hi && flight-rules mission start epic 1',
    'cd /a; flight-rules mission start epic 1',
    'flight-rules mission stop; flight-rules mission start epic 2',
    'flight-rules mission start epic 662 | tee log',
    'flight-rules mission start epic 662 &',
    'flight-rules mission start epic 662 &> out',
    'flight-rules mission start epic 662 > out',
    'flight-rules mission start epic 1\nflight-rules mission stop',
    '# note; flight-rules mission stop',
    'flight-rules mission stop # done',
    'flight-rules mission start epic #662',
    'cat <<EOF\nflight-rules mission stop\nEOF',
    "cat <<'EOF'\nflight-rules mission start epic 1\nEOF",
    'echo "<<EOF"\nflight-rules mission start epic 1',
    'cat <<<x flight-rules mission stop',
    '$(flight-rules mission stop)',
    'echo $(flight-rules mission stop)',
    '`flight-rules mission stop`',
    '(flight-rules mission stop)',
    'flight-rules mission start epic $(date)',
    'flight-rules mission status epic 1',
    'flight-rules mission start',
    'flight-rules mission start epic',
    'flight-rules mission start story 662',
    'flight-rules ticket create --title mission',
    'flight-rules charter',
    'npx some-other-package mission start epic 662',
    'npx cowsay @good-ground-collective/flight-rules mission stop',
    'my-flight-rules mission start epic 662',
    'echo flight-rules mission start epic 662',
    'echo "done && flight-rules mission start epic 662"',
    "git commit -m 'flight-rules mission stop'",
    '',
  ])('reads nothing from %j', (command) => {
    expect(MissionCommand.parse(command, context)).toBeUndefined();
  });

  it('reads nothing from a missing command', () => {
    expect(MissionCommand.parse(undefined, context)).toBeUndefined();
  });
});
