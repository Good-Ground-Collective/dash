import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';

const execFileAsync = promisify(execFile);

/** Runs the real `dash-hooks` entry point and lists every module it resolved, so a test can see what a command loads. */
export class ModuleLoadRecorder {
  static async run(props: {
    stateDirectory: string;
    args: string[];
    stdin: string;
  }): Promise<string[]> {
    const recordPath = path.join(props.stateDirectory, 'module-loads.log');
    const recorder = new URL('./record-module-loads.ts', import.meta.url);
    recorder.searchParams.set('log', recordPath);

    const child = execFileAsync(
      process.execPath,
      ['--import', recorder.href, ...HookProcess.ARGS, ...props.args],
      { env: HookProcess.env(props.stateDirectory) },
    );
    child.child.stdin?.end(props.stdin);
    await child;

    return (await readFile(recordPath, 'utf8')).split('\n').filter(Boolean);
  }
}
