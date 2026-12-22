import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { z } from 'zod';

import { RecordedPayloads } from '#src/__tests__/support/recorded-payloads.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { FlightRulesMarkerReader } from '#src/services/running-mission/flight-rules-marker-reader.js';

const trackedMissionCheckoutPropsSchema = z.object({ root: z.string().min(1) });

export type TrackedMissionCheckoutProps = z.input<
  typeof trackedMissionCheckoutPropsSchema
>;

/** The clone and flight-rules marker of a session that started epic 1070 tracked in another repository. */
export class TrackedMissionCheckout {
  readonly config: HooksConfig;
  readonly directory: string;
  private readonly markers: string;

  constructor(props: TrackedMissionCheckoutProps) {
    const { root } = trackedMissionCheckoutPropsSchema.parse(props);

    this.config = new HooksConfig({
      stateDirectory: root,
      mailboxRoot: path.join(root, 'mailbox'),
      flightRulesHome: path.join(root, 'flight-rules-home'),
    });
    this.directory = path.join(root, 'checkout');
    this.markers = path.join(root, 'flight-rules-home', 'missions', 'markers');
  }

  /** Makes a clone whose origin is flight-rules and a marker whose tracker is `trackerIdentity`. */
  async create(trackerIdentity: string): Promise<void> {
    await mkdir(this.markers, { recursive: true });
    await mkdir(path.join(this.directory, '.git'), { recursive: true });
    await writeFile(
      path.join(this.directory, '.git', 'config'),
      '[remote "origin"]\n\turl = git@github.com:Good-Ground-Collective/flight-rules.git\n',
    );
    await writeFile(
      path.join(
        this.markers,
        FlightRulesMarkerReader.fileName({
          harness: 'claude-code',
          sessionId: RecordedPayloads.SESSION_ID,
        }),
      ),
      JSON.stringify({
        v: 1,
        harness: 'claude-code',
        sessionId: RecordedPayloads.SESSION_ID,
        scope: 'epic',
        id: '1070',
        startedAt: '2026-12-05T10:00:00Z',
        trackerIdentity,
      }),
    );
  }
}
