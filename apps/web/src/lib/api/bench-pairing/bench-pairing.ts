import { z } from 'zod';
import {
  type PairingApproval,
  type PairingLookup,
  pairingLookupSchema,
} from '#lib/api/bench-pairing/bench-pairing-contracts.ts';
import { missionControlBaseUrlSchema } from '#lib/api/mission-control.ts';
import { MissionControlEndpoint } from '#lib/api/mission-control-endpoint.ts';

export const httpBenchPairingPropsSchema = z.object({
  baseUrl: missionControlBaseUrlSchema,
  fetch: z.custom<typeof fetch>((value) => value instanceof Function),
});

export type HttpBenchPairingProps = z.input<typeof httpBenchPairingPropsSchema>;

/** A bench that is waiting for the signed-in person's decision. Mission Control never gives the page the bench's key: the bench collects it itself. */
export interface BenchPairing {
  /** Claims the code for the person with a `POST`, since claiming changes who may decide it, and says where it stands. Rejects with `BENCH_PAIRING_CODE_UNKNOWN` or `BENCH_PAIRING_CODE_EXPIRED`. */
  lookup(props: { userCode: string }): Promise<PairingLookup>;
  /** Approves the bench. Needs a fresh passkey sign-in, or rejects with `SESSION_NOT_FRESH`. */
  approve(input: PairingApproval): Promise<void>;
  deny(props: { userCode: string }): Promise<void>;
}

/** Calls Mission Control's `/api/auth/bench-pairing` with credentials. Failures are `MissionControlError`s carrying Mission Control's code. */
export class HttpBenchPairing implements BenchPairing {
  private readonly endpoint: MissionControlEndpoint;
  private readonly fetcher: typeof fetch;

  constructor(props: HttpBenchPairingProps) {
    const valid = httpBenchPairingPropsSchema.parse(props);
    this.endpoint = new MissionControlEndpoint({ baseUrl: valid.baseUrl });
    this.fetcher = valid.fetch;
  }

  async lookup(props: { userCode: string }): Promise<PairingLookup> {
    const { path, response } = await this.post({
      path: 'claim',
      body: props,
    });
    return this.endpoint.read({ path, response, schema: pairingLookupSchema });
  }

  async approve(input: PairingApproval): Promise<void> {
    await this.decide({ path: 'approve', body: input });
  }

  async deny(props: { userCode: string }): Promise<void> {
    await this.decide({ path: 'deny', body: props });
  }

  private async decide(props: { path: string; body: object }): Promise<void> {
    const { path, response } = await this.post(props);
    await this.endpoint.read({ path, response, schema: z.unknown() });
  }

  private async post(props: {
    path: string;
    body: object;
  }): Promise<{ path: string; response: Response }> {
    const path = `api/auth/bench-pairing/${props.path}`;
    const response = await this.fetcher(this.endpoint.url(path), {
      method: 'POST',
      credentials: 'include',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify(props.body),
    });
    return { path, response };
  }

  /** For the page: global `fetch`, which sends the person's Mission Control session cookie because every call sets `credentials: 'include'`. */
  static inBrowser(props: { baseUrl: string }): HttpBenchPairing {
    return new HttpBenchPairing({
      baseUrl: props.baseUrl,
      fetch: (input, init) => fetch(input, init),
    });
  }
}
