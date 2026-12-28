// Stands in for the runner in a real container. It works through what a run
// does with the daemon, and reports what it saw as its answer.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const say = (line) => process.stdout.write(`${JSON.stringify(line)}\n`);
const { env } = process;

const until = async (read) => {
  for (;;) {
    const found = read();
    if (found !== undefined) return found;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
};
const digest = (path) =>
  createHash('sha256').update(readFileSync(path)).digest('hex');
const fileAt = (path) => () =>
  existsSync(path) ? readFileSync(path, 'utf8') : undefined;

let started = false;
let delivered;
const message = new Promise((resolve) => (delivered = resolve));

async function work() {
  say({ type: 'ready', protocol: 1 });
  writeFileSync(`${env.DASH_STATE_DIR}/heartbeat-seen`, env.DASH_TASK_ID);

  writeFileSync(`${env.AGENTIC_STATE_DIR}/question-seen`, 'which one?');
  const answer = await until(fileAt(`${env.AGENTIC_STATE_DIR}/answer-given`));

  say({
    type: 'artifact',
    artifactId: 'artifact-1',
    version: 1,
    verdict: 'accepted',
  });

  const tokenFile = env.FLIGHT_RULES_GITHUB_APP_TOKEN_FILE;
  const first = digest(tokenFile);
  writeFileSync(`${env.AGENTIC_STATE_DIR}/token-read`, first);
  await until(() => (digest(tokenFile) === first ? undefined : true));

  const probes = JSON.parse(
    readFileSync(`${env.AGENTIC_STATE_DIR}/probes.json`, 'utf8'),
  );
  const reached = probes.filter((path) => existsSync(path));

  writeFileSync('/workspace/made.txt', 'made in the box');
  writeFileSync(`/opt/dash/pnpm-store/${env.DASH_TASK_ID}`, 'stored');

  say({ type: 'messages.wanted', mode: 'idle', askId: 0 });
  const received = await message;
  say({ type: 'message.ack', id: received.id });
  say({ type: 'text', text: `you said ${received.text}` });
  const seen = {
    cwd: process.cwd(),
    uid: process.getuid(),
    answer,
    names: Object.keys(env).sort(),
    probed: probes.length,
    reached,
  };
  say({ type: 'result', outcome: 'done', answer: JSON.stringify(seen) });
  process.exit(0);
}

createInterface({ input: process.stdin }).on('line', (raw) => {
  const line = JSON.parse(raw);
  if (!started) {
    started = true;
    void work();
    return;
  }
  if (line.type === 'message') delivered(line);
});
