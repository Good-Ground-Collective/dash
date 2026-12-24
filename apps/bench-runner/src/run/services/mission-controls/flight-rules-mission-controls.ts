import { z } from 'zod';

import { startMissionSchema } from '#src/protocol/contracts/mission/start-mission.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import type { MissionControls } from '#src/run/services/mission-controls/mission-controls.ts';
import type { MissionKeeper } from '#src/run/services/mission-keeper/mission-keeper.ts';

const flightRulesMissionControlsPropsSchema = z.object({
  mission: startMissionSchema,
  cwd: z.string().min(1).describe('The task folder flight-rules runs in.'),
  commands: z.custom<CommandRunner>().describe('Runs flight-rules.'),
  keeper: z
    .custom<Pick<MissionKeeper, 'pause' | 'resume' | 'stop'>>()
    .describe('Keeps the mission going.'),
  writer: z
    .custom<Pick<LineWriter, 'diagnostic'>>()
    .describe('Where a failed command is reported.'),
  sessionId: z
    .custom<() => string | undefined>()
    .describe('Reads the id of the session, which holds the scope lease.'),
  commandTimeoutMs: z
    .number()
    .int()
    .positive()
    .describe('How long one command may take.'),
});

export class FlightRulesMissionControls implements MissionControls {
  private readonly props: z.output<
    typeof flightRulesMissionControlsPropsSchema
  >;
  private last: Promise<void> = Promise.resolve();

  constructor(props: z.input<typeof flightRulesMissionControlsPropsSchema>) {
    this.props = flightRulesMissionControlsPropsSchema.parse(props);
  }

  pause(): Promise<void> {
    return this.inOrder(async () => {
      if (await this.command('hold', ['--by', 'dash'])) {
        this.props.keeper.pause();
      }
    });
  }

  resume(): Promise<void> {
    return this.inOrder(async () => {
      if (await this.command('unhold', [])) {
        this.props.keeper.resume();
      }
    });
  }

  stop(): Promise<void> {
    return this.inOrder(async () => {
      const sessionId = this.props.sessionId();
      await this.command(
        'stop',
        sessionId === undefined ? [] : ['--session', sessionId],
      );
      this.props.keeper.stop();
    });
  }

  private inOrder(control: () => Promise<void>): Promise<void> {
    this.last = this.last.then(control);
    return this.last;
  }

  /** Runs one `flight-rules mission` verb on the mission, and answers whether it succeeded. */
  private async command(
    verb: 'hold' | 'unhold' | 'stop',
    options: string[],
  ): Promise<boolean> {
    const { commands, mission, cwd, writer, commandTimeoutMs } = this.props;
    try {
      await commands.run(
        'flight-rules',
        ['mission', verb, mission.scope, mission.id, ...options],
        commandTimeoutMs,
        { cwd },
      );
      return true;
    } catch (error) {
      writer.diagnostic(`Mission ${verb} failed: ${String(error)}`);
      return false;
    }
  }
}
