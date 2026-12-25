import { z } from 'zod';

import { startMissionSchema } from '#src/protocol/contracts/mission/start-mission.schema.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import type { MissionControls } from '#src/run/services/mission-controls/mission-controls.ts';
import { missionUnholdSchema } from '#src/run/services/mission-controls/mission-unhold.schema.ts';
import type { MissionKeeper } from '#src/run/services/mission-keeper/mission-keeper.ts';

const flightRulesMissionControlsPropsSchema = z.object({
  mission: startMissionSchema,
  cwd: z.string().min(1).describe('The task folder flight-rules runs in.'),
  commands: z.custom<CommandRunner>().describe('Runs flight-rules.'),
  keeper: z
    .custom<
      Pick<MissionKeeper, 'pause' | 'resume' | 'stopRequested' | 'stop'>
    >()
    .describe('Keeps the mission going.'),
  writer: z
    .custom<Pick<LineWriter, 'diagnostic'>>()
    .describe('Where a failed control is reported.'),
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
  private readonly parser: JsonLineParser = new ZodJsonLineParser();
  private last: Promise<void> = Promise.resolve();
  /** Set for good once a stop runs, since a hold on a run that remains would block its exit. */
  private stopAsked = false;

  constructor(props: z.input<typeof flightRulesMissionControlsPropsSchema>) {
    this.props = flightRulesMissionControlsPropsSchema.parse(props);
  }

  pause(): Promise<void> {
    return this.unlessStopping('pause', async () => {
      if ((await this.command('hold', ['--by', 'dash'])) !== null) {
        this.props.keeper.pause();
      }
    });
  }

  resume(): Promise<void> {
    return this.unlessStopping('resume', async () => {
      const printed = await this.command('unhold', []);
      if (printed !== null) {
        this.props.keeper.resume(this.releasedHold(printed));
      }
    });
  }

  stop(): Promise<void> {
    return this.inOrder(async () => {
      this.stopAsked = true;
      this.props.keeper.stopRequested();
      const sessionId = this.props.sessionId();
      await this.command(
        'stop',
        sessionId === undefined ? [] : ['--session', sessionId],
      );
      this.props.keeper.stop();
    });
  }

  private unlessStopping(
    asked: 'pause' | 'resume',
    control: () => Promise<void>,
  ): Promise<void> {
    return this.inOrder(async () => {
      if (this.stopAsked) {
        this.props.writer.diagnostic(
          `Ignored ${asked}: the mission is stopping`,
        );
        return;
      }
      await control();
    });
  }

  private inOrder(control: () => Promise<void>): Promise<void> {
    this.last = this.last.then(() => this.reportingFailure(control));
    return this.last;
  }

  /** A control that fails is reported here, so the ones asked after it still run. */
  private async reportingFailure(control: () => Promise<void>): Promise<void> {
    try {
      await control();
    } catch (error) {
      this.props.writer.diagnostic(`Mission control failed: ${String(error)}`);
    }
  }

  private releasedHold(printed: string): boolean {
    const parsed = this.parser.parse(missionUnholdSchema, printed);
    if (!parsed.success) {
      this.props.writer.diagnostic(
        `Mission unhold unreadable: ${parsed.reason}`,
      );
      return false;
    }
    return parsed.data.mission === 'unheld';
  }

  /** Runs one `flight-rules mission` verb on the mission: what it printed, or null if it failed. */
  private async command(
    verb: 'hold' | 'unhold' | 'stop',
    options: string[],
  ): Promise<string | null> {
    const { commands, mission, cwd, writer, commandTimeoutMs } = this.props;
    try {
      return await commands.run(
        'flight-rules',
        ['mission', verb, mission.scope, mission.id, ...options],
        commandTimeoutMs,
        { cwd },
      );
    } catch (error) {
      writer.diagnostic(`Mission ${verb} failed: ${String(error)}`);
      return null;
    }
  }
}
