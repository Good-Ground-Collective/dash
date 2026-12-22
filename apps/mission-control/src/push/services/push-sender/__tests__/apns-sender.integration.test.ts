import { generateKeyPairSync } from 'node:crypto';

import { ApnsClient, Host } from 'apns2';
import { beforeEach, describe, expect, it } from 'vitest';

import { ClientApnsSender } from '#src/push/services/push-sender/apns-sender.ts';

interface RecordedRequest {
  path: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/**
 * Stands in for the undici pool an `ApnsClient` sends through (apns2 14.0.0's private `client`
 * field), and keeps what it was asked to send.
 */
class RecordingTransport {
  readonly requests: RecordedRequest[] = [];

  async request(options: RecordedRequest) {
    this.requests.push(options);
    return {
      statusCode: 200,
      headers: {},
      body: { dump: async () => undefined },
    };
  }
}

const bundleId = 'studio.doublel.dash';
const apnsToken = 'c'.repeat(64);

const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const signingKey = privateKey
  .export({ type: 'pkcs8', format: 'pem' })
  .toString();

let transport: RecordingTransport;
let sender: ClientApnsSender;

beforeEach(async () => {
  transport = new RecordingTransport();
  const client = new ApnsClient({
    team: 'TEAM123456',
    keyId: 'KEY1234567',
    signingKey,
    host: Host.development,
    defaultTopic: bundleId,
  });
  await client.close();
  expect(Object.hasOwn(client, 'client')).toBe(true);
  expect(client).toHaveProperty('client', expect.any(Object));
  Object.defineProperty(client, 'client', { value: transport });
  sender = new ClientApnsSender({
    clients: { sandbox: client, production: client },
    bundleId,
  });
});

describe('ClientApnsSender.clear through the apns2 client', () => {
  it('sends a background push that APNs never stores, with the ids to remove', async () => {
    const outcome = await sender.clear({
      registration: { apnsToken, environment: 'sandbox' },
      collapseIds: ['item-1', 'question:q-2'],
    });

    expect(outcome).toBe('delivered');
    expect(transport.requests).toHaveLength(1);
    const [request] = transport.requests;
    expect(request?.method).toBe('POST');
    expect(request?.path).toBe(`/3/device/${apnsToken}`);
    expect(request?.headers['apns-expiration']).toBe('0');
    expect(request?.headers['apns-push-type']).toBe('background');
    expect(request?.headers['apns-priority']).toBe('5');
    expect(request?.headers['apns-topic']).toBe(bundleId);
    expect(request?.headers['apns-collapse-id']).toBeUndefined();
    expect(JSON.parse(request?.body ?? '')).toEqual({
      aps: { 'content-available': 1 },
      clear: ['item-1', 'question:q-2'],
    });
  });
});
