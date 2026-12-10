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

describe('MissionCommand accepts trailing shell plumbing', () => {
  it.each<[string, MissionCommandAction]>([
    ['flight-rules mission start epic 662 2>&1 | tail -3', startEpic],
    [
      'flight-rules mission start epic 662; flight-rules mission status epic 662 | head',
      startEpic,
    ],
    ['flight-rules mission stop; git status --porcelain', stop],
    [`${fr} | tee log`, startEpic],
    [`${fr} &> out`, startEpic],
    [`${fr} &>> out`, startEpic],
    [`${fr} >&2`, startEpic],
    [`${fr} > out`, startEpic],
    [`${fr} 2> err.log`, startEpic],
    [`${fr} && true`, startEpic],
    [`${fr} | tee log; echo done # x\necho more`, startEpic],
    [`${fr} && cd /work`, startEpic],
    [`${fr} "a|b;c&d#e"`, startEpic],
    ['flight-rules mission stop # done', stop],
    [`cd /work && ${fr} 2>&1 | tail -3`, { ...startEpic, directory: '/work' }],
    [`cd /work && ${fr}; echo done`, { ...startEpic, directory: '/work' }],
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

describe('MissionCommand accepts || and & outside the start list', () => {
  it.each<string>([
    'flight-rules mission start epic 1; a || b',
    'flight-rules mission start epic 1; sleep 1 &',
    'flight-rules mission start epic 1; echo a\necho b &',
    'flight-rules mission start epic 1 &> out && echo ok',
    'flight-rules mission start epic 1 2>&1 | tail >&2',
    'flight-rules mission start epic 1; echo if then done',
    'flight-rules mission start epic 1 | grep time',
    'flight-rules mission start epic 1 && echo ok\necho b &',
    'flight-rules mission start epic 1; echo env',
    'flight-rules mission start epic 1; envsubst < x',
    'flight-rules mission start epic 1; FOO=1 make',
  ])('starts a mission in %j', (command) => {
    expect(MissionCommand.parse(command, context)).toMatchObject({
      verb: 'start',
    });
  });
});

describe('MissionCommand rejects || and & in the start list', () => {
  it.each<string>([
    'flight-rules mission start epic 1 && echo ok || echo failed',
    'flight-rules mission start epic 1 | tail || true',
    'flight-rules mission start epic 1 2>&1 | tail -3 &',
    'flight-rules mission stop | tee log &',
    'flight-rules mission start epic 662 && echo done &',
    'flight-rules mission start epic 662 &&\necho done &',
    'flight-rules mission start epic 1 |\ntail ||\ntrue',
    'flight-rules mission start epic 1 && # c\necho ok || echo failed',
  ])('ignores %j', (command) => {
    expect(MissionCommand.parse(command, context)).toBeUndefined();
  });
});

describe('MissionCommand reads a number beside a redirection', () => {
  it.each<string>([
    'flight-rules mission start epic 662&>out',
    'flight-rules mission start epic "662">out',
    'flight-rules mission start epic 662 2>&1',
  ])('starts epic 662 in %j', (command) => {
    expect(MissionCommand.parse(command, context)).toEqual(startEpic);
  });
});

describe('MissionCommand rejects wrapped commands after the start', () => {
  it.each<string>(['command', 'builtin', 'exec', 'env', 'nohup', 'eval'])(
    'ignores a later %s',
    (wrapper) => {
      expect(
        MissionCommand.parse(
          `${fr}; ${wrapper} flight-rules mission stop`,
          context,
        ),
      ).toBeUndefined();
      expect(
        MissionCommand.parse(`${fr}; FOO=1 ${wrapper} true`, context),
      ).toBeUndefined();
    },
  );

  it.each<string>(['/usr/bin/env', '/usr/bin/nohup'])(
    'ignores a later %s given as a path',
    (wrapper) => {
      expect(
        MissionCommand.parse(
          `${fr}; ${wrapper} flight-rules mission stop`,
          context,
        ),
      ).toBeUndefined();
    },
  );
});

describe('MissionCommand rejects compound commands after the start', () => {
  it.each<string>([
    'flight-rules mission start epic 662 && { flight-rules mission stop; }',
    'flight-rules mission start epic 662; if true; then flight-rules mission stop; fi',
    `${fr}; FOO=1 while true; do x; done`,
    `${fr}; ! true`,
    `${fr}; time sleep 1`,
    `${fr}; [[ -f x ]]`,
  ])('ignores %j', (command) => {
    expect(MissionCommand.parse(command, context)).toBeUndefined();
  });
});

describe('MissionCommand rejects', () => {
  it.each<string>([
    'false && flight-rules mission start epic 1',
    'cd /a && cd /b && flight-rules mission start epic 1',
    'cd /a && true && flight-rules mission start epic 1',
    'cd /a b && flight-rules mission start epic 1',
    'echo hi && flight-rules mission start epic 1',
    'cd /a; flight-rules mission start epic 1',
    'echo x | flight-rules mission start epic 662',
    `${fr} || true`,
    `${fr} || flight-rules mission stop`,
    `${fr} &`,
    `${fr} & echo x`,
    'flight-rules mission stop; flight-rules mission start epic 2',
    'flight-rules mission start epic 1; flight-rules mission stop',
    'flight-rules mission start epic 1 && flight-rules mission start epic 2',
    'flight-rules mission stop # done\nflight-rules mission start epic 2',
    `${fr}; npx @good-ground-collective/flight-rules mission stop`,
    `${fr}; echo $(date)`,
    `${fr}; cat <<EOF\nflight-rules mission stop\nEOF`,
    'true && flight-rules mission start epic 662',
    'flight-rules mission start epic 1 <<EOF\nbody\nEOF',
    'flight-rules mission start epic 1\\; x',
    'flight-rules mission start epic "662',
    'flight-rules mission start epic "$(date)"',
    'echo "a;b" | flight-rules mission start epic 1',
    '# note\nflight-rules mission start epic 1',
    'flight-rules mission start epic 1\nflight-rules mission stop',
    '# note; flight-rules mission stop',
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
