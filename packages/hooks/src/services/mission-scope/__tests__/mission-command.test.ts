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

describe('MissionCommand directory', () => {
  it.each<[string, string]>([
    ['cd /work/dash && flight-rules mission start epic 662', '/work/dash'],
    [
      'cd "/work/my repo" && flight-rules mission start epic 662',
      '/work/my repo',
    ],
    ['cd ~ && flight-rules mission start epic 662', '/home/dev'],
    ['cd ~/dash && flight-rules mission start epic 662', '/home/dev/dash'],
    ['cd dash && flight-rules mission start epic 662', '/session/start/dash'],
    ['cd ../dash && flight-rules mission start epic 662', '/session/dash'],
    ['cd /work && cd dash; flight-rules mission start epic 662', '/work/dash'],
    [
      'cd /work && cd ~/dash && flight-rules mission start epic 662',
      '/home/dev/dash',
    ],
    ['cd /work && cd - && flight-rules mission start epic 662', context.cwd],
    ['cd /work && cd && flight-rules mission start epic 662', context.cwd],
    ['cd $REPO && flight-rules mission start epic 662', context.cwd],
    ['cd "$HOME/dash" && flight-rules mission start epic 662', context.cwd],
    ['cd /work && flight-rules mission start epic 662', '/work'],
    ['flight-rules mission start epic 662 && cd /work', context.cwd],
  ])('starts a mission in the directory of %j', (command, directory) => {
    expect(MissionCommand.parse(command, context)).toEqual({
      ...startEpic,
      directory,
    });
  });
});

describe('MissionCommand', () => {
  it.each<[string, MissionCommandAction | undefined]>([
    ['flight-rules mission start epic 662', startEpic],
    [
      'flight-rules mission start initiative launch-plan',
      { ...startEpic, kind: 'initiative', id: 'launch-plan' },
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
    [
      'cd /work/dash; flight-rules mission start epic 662 | tee log',
      { ...startEpic, directory: '/work/dash' },
    ],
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
    expect(MissionCommand.parse(command, context)).toEqual(expected);
  });

  it('reads nothing from a missing command', () => {
    expect(MissionCommand.parse(undefined, context)).toBeUndefined();
  });
});

describe('MissionCommand stages', () => {
  it.each<[string, MissionCommandAction | undefined]>([
    [
      'flight-rules mission stop && flight-rules mission start epic 663',
      { ...startEpic, id: '663' },
    ],
    ['flight-rules mission start epic 663 && flight-rules mission stop', stop],
    [
      'flight-rules mission start epic 1 && flight-rules mission start epic 2',
      { ...startEpic, id: '2' },
    ],
    [
      'flight-rules mission stop; cd /w && flight-rules mission start epic 3',
      { ...startEpic, id: '3', directory: '/w' },
    ],
  ])('resolves %j to its last action', (command, expected) => {
    expect(MissionCommand.parse(command, context)).toEqual(expected);
  });

  it.each<[string, MissionCommandAction | undefined]>([
    ["cat <<'EOF'\nflight-rules mission stop\nEOF", undefined],
    ["cat <<'EOF'\nflight-rules mission start epic 1\nEOF", undefined],
    ['cat <<"EOF"\nflight-rules mission stop\nEOF', undefined],
    ['cat <<EOF\nflight-rules mission stop\nEOF', undefined],
    ['cat <<-EOF\n\tflight-rules mission stop\n\tEOF', undefined],
    [
      'cat <<EOF\nx\nEOF\nflight-rules mission start epic 5',
      { ...startEpic, id: '5' },
    ],
    [
      'cat <<EOF && flight-rules mission start epic 6\nx\nEOF',
      { ...startEpic, id: '6' },
    ],
    ['cat <<EOF\nflight-rules mission stop', undefined],
    ['cat <<<x\nflight-rules mission stop', stop],
  ])('treats heredoc bodies as text in %j', (command, expected) => {
    expect(MissionCommand.parse(command, context)).toEqual(expected);
  });
});
