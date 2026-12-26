import type { LightMyRequestResponse } from 'fastify';
import { z } from 'zod';
import {
  benchDaemonClientId,
  keyRequestWireSchema,
} from '#src/auth/contracts/bench-pairing.ts';
import type { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import type { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const benchPairingStepsPropsSchema = z.object({
  server: z.custom<IsolationServer>(),
  caller: z.custom<IsolationCaller>(),
});

const grantSchema = z
  .object({ user_code: z.string(), device_code: z.string() })
  .transform((grant) => ({
    userCode: grant.user_code,
    deviceCode: grant.device_code,
  }));

/** A daemon asks for a code, a person claims and approves it, and the daemon collects its key, which makes the bench. */
export class BenchPairingSteps {
  private readonly server: IsolationServer;
  private readonly caller: IsolationCaller;

  constructor(props: z.input<typeof benchPairingStepsPropsSchema>) {
    const parsed = benchPairingStepsPropsSchema.parse(props);
    this.server = parsed.server;
    this.caller = parsed.caller;
  }

  /** Answers what the approval answered, or what collecting the key did when the approval succeeded. */
  async pair(props: {
    person: Person;
    benchId: string;
  }): Promise<LightMyRequestResponse> {
    const code = await this.server.app.inject({
      method: 'POST',
      url: '/api/auth/device/code',
      payload: { client_id: benchDaemonClientId },
    });
    const { userCode, deviceCode } = grantSchema.parse(code.json());
    await this.post(props.person, 'claim', { userCode });
    const approved = await this.post(props.person, 'approve', {
      userCode,
      benchId: props.benchId,
    });
    if (approved.statusCode !== 200) {
      return approved;
    }
    return this.server.app.inject({
      method: 'POST',
      url: '/api/auth/bench-pairing/key',
      payload: keyRequestWireSchema.parse({ deviceCode }),
    });
  }

  private post(
    person: Person,
    step: 'claim' | 'approve',
    payload: { userCode: string; benchId?: string },
  ): Promise<LightMyRequestResponse> {
    const url = `/api/auth/bench-pairing/${step}`;
    return this.caller.request({
      person,
      route: `POST ${url}`,
      call: { url, payload },
    });
  }
}
