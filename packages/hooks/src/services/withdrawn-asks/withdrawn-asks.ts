import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { jsonLineSchema } from '#src/contracts/json-line.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';
import {
  type WithdrawnAskRecord,
  withdrawnAskRecordSchema,
} from '#src/services/withdrawn-asks/withdrawn-ask-record.js';

const fileWithdrawnAsksPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
});

export type FileWithdrawnAsksProps = z.input<
  typeof fileWithdrawnAsksPropsSchema
>;

/** The `AskUserQuestion` call a withdrawn question belongs to. */
export interface WithdrawnAskKey {
  sessionId: string;
  toolUseId: string;
}

const recordFileSchema = jsonLineSchema.pipe(withdrawnAskRecordSchema);

/** Remembers the routed questions the hook withdrew, so the owner's answer in the terminal can still be sent to Dash. */
export interface WithdrawnAsks {
  record(props: WithdrawnAskKey & WithdrawnAskRecord): Promise<void>;

  /** `undefined` when nothing was recorded for the call or the record cannot be read. */
  find(key: WithdrawnAskKey): Promise<WithdrawnAskRecord | undefined>;

  remove(key: WithdrawnAskKey): Promise<void>;
}

/** `WithdrawnAsks` as one owner-only JSON file per call, at `withdrawn-asks/<session>/<tool_use_id>.json` in the state directory. */
export class FileWithdrawnAsks implements WithdrawnAsks {
  private readonly directory: string;

  constructor(props: FileWithdrawnAsksProps) {
    this.directory =
      fileWithdrawnAsksPropsSchema.parse(props).config.withdrawnAsksDirectory;
  }

  async record(props: WithdrawnAskKey & WithdrawnAskRecord): Promise<void> {
    const target = this.file(props);
    const temporary = path.join(
      path.dirname(target),
      `.${path.basename(target)}.${process.pid}.tmp`,
    );

    await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
    await writeFile(
      temporary,
      JSON.stringify({
        questionId: props.questionId,
        questions: props.questions,
      }),
      { mode: 0o600 },
    );
    await rename(temporary, target);
  }

  async find(key: WithdrawnAskKey): Promise<WithdrawnAskRecord | undefined> {
    const text = await readFile(this.file(key), 'utf8').catch(() => undefined);
    const parsed =
      text === undefined ? undefined : recordFileSchema.safeParse(text);

    return parsed?.success === true ? parsed.data : undefined;
  }

  async remove(key: WithdrawnAskKey): Promise<void> {
    await rm(this.file(key), { force: true });
  }

  private file(key: WithdrawnAskKey): string {
    return path.join(
      this.directory,
      FileSessionLedger.fileStem(key.sessionId),
      `${encodeURIComponent(key.toolUseId)}.json`,
    );
  }
}
