import { setTimeout as sleep } from 'node:timers/promises';

import { z } from 'zod';

import {
  BenchPairingAnswerError,
  BenchPairingRefusedError,
} from '#src/auth/__tests__/support/bench-pairing/bench-pairing-client-errors.ts';
import {
  benchDaemonClientId,
  deviceGrantType,
  displayedUserCodeSchema,
  type PairedBench,
  pairedBenchSchema,
} from '#src/auth/contracts/bench-pairing.ts';

const codeGrantSchema = z
  .object({
    device_code: z.string(),
    user_code: z.string(),
    verification_uri: z.url(),
    verification_uri_complete: z.url(),
    expires_in: z.number(),
    interval: z.number(),
  })
  .transform((wire) => ({
    deviceCode: wire.device_code,
    userCode: wire.user_code,
    verificationUri: wire.verification_uri,
    verificationUriComplete: wire.verification_uri_complete,
    expiresIn: wire.expires_in,
    interval: wire.interval,
  }));

const refusalSchema = z
  .object({
    error: z.string(),
    error_description: z.string(),
  })
  .transform((wire) => ({
    error: wire.error,
    errorDescription: wire.error_description,
  }));

const clientPropsSchema = z.object({
  baseUrl: z.url(),
  print: z.custom<(line: string) => void>((value) => value instanceof Function),
});

const slowDownSeconds = 5;

/**
 * What the bench daemon does to pair, as a small client for tests: ask for a device code, tell
 * the person where to enter it, poll until they approve, and receive the key. It prints the
 * code and where to enter it, never the key, which is only returned.
 */
export class BenchPairingClient {
  private readonly baseUrl: string;
  private readonly print: (line: string) => void;

  constructor(props: z.input<typeof clientPropsSchema>) {
    const parsed = clientPropsSchema.parse(props);
    this.baseUrl = parsed.baseUrl;
    this.print = parsed.print;
  }

  /** Requests a code, shows it, and polls until the person approves. Rejects with `BenchPairingRefusedError` when they deny it or it expires. */
  async pair(): Promise<PairedBench> {
    const grant = await this.requestCode();
    this.print(`Open ${grant.verificationUri}`);
    this.print(`Code: ${displayedUserCodeSchema.parse(grant.userCode)}`);

    const paired = await this.collectKey(grant);
    this.print(`... approved as bench "${paired.benchId}"`);
    return paired;
  }

  async requestCode(): Promise<z.output<typeof codeGrantSchema>> {
    const response = await this.post({
      path: '/api/auth/device/code',
      body: { client_id: benchDaemonClientId },
    });
    return this.answer({
      path: '/api/auth/device/code',
      response,
      schema: codeGrantSchema,
    });
  }

  /** Polls `/bench-pairing/key` at the interval Mission Control asked for, slowing down when told to. */
  async collectKey(
    grant: z.output<typeof codeGrantSchema>,
  ): Promise<PairedBench> {
    const path = '/api/auth/bench-pairing/key';
    let waitSeconds = grant.interval;

    for (;;) {
      await sleep(waitSeconds * 1000);
      const response = await this.post({
        path,
        body: {
          grant_type: deviceGrantType,
          device_code: grant.deviceCode,
          client_id: benchDaemonClientId,
        },
      });
      if (response.ok) {
        return this.answer({ path, response, schema: pairedBenchSchema });
      }

      const refusal = await this.answer({
        path,
        response,
        schema: refusalSchema,
      });
      if (refusal.error === 'slow_down') {
        waitSeconds += slowDownSeconds;
      } else if (refusal.error !== 'authorization_pending') {
        throw new BenchPairingRefusedError({
          reason: refusal.error,
          description: refusal.errorDescription,
        });
      }
    }
  }

  private async post(props: { path: string; body: object }): Promise<Response> {
    return fetch(new URL(props.path, this.baseUrl), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(props.body),
    });
  }

  private async answer<T>(props: {
    path: string;
    response: Response;
    schema: z.ZodType<T, unknown>;
  }): Promise<T> {
    const parsed = props.schema.safeParse(await props.response.json());
    if (!parsed.success) {
      throw new BenchPairingAnswerError({
        path: props.path,
        status: props.response.status,
      });
    }
    return parsed.data;
  }
}
