import type { Page } from '@playwright/test';
import type { z } from 'zod';
import {
  codeRequestWireSchema,
  issuedCodeSchema,
  keyRequestWireSchema,
  pairedSchema,
  refusalSchema,
} from './pair-wire.ts';

/** A bench's daemon, as far as pairing goes: it asks for a code, and collects its key from Mission Control, never through the page. */
export class PairDaemon {
  readonly deviceCode: string;
  readonly userCode: string;
  private readonly page: Page;
  private readonly missionControl: string;

  private constructor(props: {
    page: Page;
    missionControl: string;
    deviceCode: string;
    userCode: string;
  }) {
    this.page = props.page;
    this.missionControl = props.missionControl;
    this.deviceCode = props.deviceCode;
    this.userCode = props.userCode;
  }

  /** The code as the bench prints it, such as `KXQF-7HPM`. */
  get shownCode(): string {
    return `${this.userCode.slice(0, 4)}-${this.userCode.slice(4)}`;
  }

  async collectKey(): Promise<z.infer<typeof pairedSchema>> {
    const response = await this.page.request.post(
      `${this.missionControl}/api/auth/bench-pairing/key`,
      {
        data: keyRequestWireSchema.parse({
          grantType: 'urn:ietf:params:oauth:grant-type:device_code',
          deviceCode: this.deviceCode,
          clientId: 'dash-bench-daemon',
        }),
      },
    );
    return pairedSchema.parse(await response.json());
  }

  async refusal(): Promise<string> {
    const response = await this.page.request.post(
      `${this.missionControl}/api/auth/bench-pairing/key`,
      { data: keyRequestWireSchema.parse({ deviceCode: this.deviceCode }) },
    );
    return refusalSchema.parse(await response.json()).error;
  }

  static async ask(props: {
    page: Page;
    missionControl: string;
  }): Promise<PairDaemon> {
    const { page, missionControl } = props;
    const response = await page.request.post(
      `${missionControl}/api/auth/device/code`,
      { data: codeRequestWireSchema.parse({ clientId: 'dash-bench-daemon' }) },
    );
    const issued = issuedCodeSchema.parse(await response.json());
    return new PairDaemon({
      page,
      missionControl,
      deviceCode: issued.deviceCode,
      userCode: issued.userCode,
    });
  }
}
