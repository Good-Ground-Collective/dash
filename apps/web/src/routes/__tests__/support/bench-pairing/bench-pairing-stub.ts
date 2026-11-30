import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const approvalSchema = z.object({
  userCode: z.string(),
  benchId: z.string(),
  harnessUpdate: z.boolean().default(false),
});
const decisionSchema = z.object({ userCode: z.string() });
const keyRequestSchema = z
  .object({ device_code: z.string() })
  .transform((wire) => ({ deviceCode: wire.device_code }));

export interface BenchPairingReply {
  status: number;
  body: object;
}

interface StubRequest {
  userCode: string;
  deviceCode: string;
  status: 'pending' | 'approved' | 'denied';
  benchId: string | null;
  harnessUpdate: boolean;
}

/**
 * Mission Control's bench pairing for the web e2e tests, in memory: a bench asks for a code at
 * `/device/code`, a person looks it up, approves or denies it, and the bench collects a random
 * key at `/bench-pairing/key`, once. `/__stub/bench-pairings` lists what people approved, so a
 * test can check the harness update choice without the key ever passing through the page.
 */
export class BenchPairingStub {
  private requests: StubRequest[] = [];
  private readonly pairedBenchIds = new Set<string>();

  reset(): void {
    this.requests = [];
    this.pairedBenchIds.clear();
  }

  /** The device-facing paths need no session. */
  serves(path: string): boolean {
    return path === '/device/code' || path === '/bench-pairing/key';
  }

  route(props: {
    path: string;
    body: string;
    userCode: string | null;
  }): BenchPairingReply {
    const body: unknown = JSON.parse(props.body || '{}');
    switch (props.path) {
      case '/device/code':
        return this.issueCode();
      case '/bench-pairing/key':
        return this.collectKey(keyRequestSchema.parse(body));
      case '/bench-pairing/lookup':
        return this.lookup(props.userCode ?? '');
      case '/bench-pairing/approve':
        return this.approve(approvalSchema.parse(body));
      case '/bench-pairing/deny':
        return this.deny(decisionSchema.parse(body));
      case '/__stub/bench-pairings':
        return { status: 200, body: { requests: this.requests } };
      default:
        return { status: 404, body: { code: 'NOT_FOUND' } };
    }
  }

  private issueCode(): BenchPairingReply {
    const userCode = Array.from(
      { length: 8 },
      () => alphabet[randomInt(alphabet.length)],
    ).join('');
    const deviceCode = randomBytes(20).toString('hex');
    this.requests.push({
      userCode,
      deviceCode,
      status: 'pending',
      benchId: null,
      harnessUpdate: false,
    });
    return {
      status: 200,
      body: {
        device_code: deviceCode,
        user_code: userCode,
        verification_uri: 'http://localhost/pair',
        verification_uri_complete: `http://localhost/pair?user_code=${userCode}`,
        expires_in: 900,
        interval: 1,
      },
    };
  }

  private lookup(typed: string): BenchPairingReply {
    const request = this.find(typed);
    if (request === undefined) return this.unknown();
    return {
      status: 200,
      body: {
        userCode: `${request.userCode.slice(0, 4)}-${request.userCode.slice(4)}`,
        status: request.status,
        expiresAt: new Date(Date.now() + 900_000).toISOString(),
      },
    };
  }

  private approve(input: z.infer<typeof approvalSchema>): BenchPairingReply {
    const request = this.find(input.userCode);
    if (request === undefined) return this.unknown();
    if (request.status !== 'pending') return this.decided();
    request.status = 'approved';
    request.benchId = input.benchId;
    request.harnessUpdate = input.harnessUpdate;
    return { status: 200, body: { success: true } };
  }

  private deny(input: z.infer<typeof decisionSchema>): BenchPairingReply {
    const request = this.find(input.userCode);
    if (request === undefined) return this.unknown();
    if (request.status !== 'pending') return this.decided();
    request.status = 'denied';
    return { status: 200, body: { success: true } };
  }

  private collectKey(
    input: z.output<typeof keyRequestSchema>,
  ): BenchPairingReply {
    const request = this.requests.find(
      (candidate) => candidate.deviceCode === input.deviceCode,
    );
    if (request === undefined) {
      return this.oauthError('invalid_grant');
    }
    if (request.status === 'pending') {
      return this.oauthError('authorization_pending');
    }
    if (request.status === 'denied' || request.benchId === null) {
      return this.oauthError('access_denied');
    }

    this.requests = this.requests.filter((candidate) => candidate !== request);
    const rotated = this.pairedBenchIds.has(request.benchId);
    this.pairedBenchIds.add(request.benchId);
    return {
      status: 200,
      body: {
        apiKey: `dash_dev_${randomUUID().replaceAll('-', '')}`,
        benchId: request.benchId,
        scopes: request.harnessUpdate
          ? ['heartbeat:write', 'telemetry:write', 'bench:harness-update']
          : ['heartbeat:write', 'telemetry:write'],
        rotated,
      },
    };
  }

  private find(typed: string): StubRequest | undefined {
    const code = typed.replaceAll(/[^a-zA-Z0-9]/gu, '').toUpperCase();
    return this.requests.find((candidate) => candidate.userCode === code);
  }

  private unknown(): BenchPairingReply {
    return {
      status: 404,
      body: {
        code: 'BENCH_PAIRING_CODE_UNKNOWN',
        message: 'No bench is waiting with that code.',
      },
    };
  }

  private decided(): BenchPairingReply {
    return {
      status: 409,
      body: {
        code: 'BENCH_PAIRING_ALREADY_DECIDED',
        message: 'That code was already approved or denied.',
      },
    };
  }

  private oauthError(error: string): BenchPairingReply {
    return {
      status: 400,
      body: { error, error_description: error.replaceAll('_', ' ') },
    };
  }
}
