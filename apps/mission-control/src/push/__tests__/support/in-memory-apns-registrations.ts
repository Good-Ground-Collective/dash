import type {
  ApnsRegistrationRepository,
  ApnsTarget,
} from '#src/push/repositories/apns-registrations/apns-registration-repository.ts';

interface StoredRegistration extends ApnsTarget {
  deviceTokenId: string;
  userId: string;
}

/** APNs registrations in memory, one row per device and per token as the Drizzle repository keeps them. */
export class InMemoryApnsRegistrations implements ApnsRegistrationRepository {
  readonly rows: StoredRegistration[] = [];

  async save(props: {
    deviceTokenId: string;
    userId: string;
    apnsToken: string;
    environment: ApnsTarget['environment'];
  }): Promise<void> {
    const heldElsewhere = this.rows.findIndex(
      (row) =>
        row.apnsToken === props.apnsToken &&
        row.deviceTokenId !== props.deviceTokenId,
    );
    if (heldElsewhere >= 0) {
      this.rows.splice(heldElsewhere, 1);
    }

    const existing = this.rows.find(
      (row) => row.deviceTokenId === props.deviceTokenId,
    );
    if (existing === undefined) {
      this.rows.push({ id: crypto.randomUUID(), ...props });
      return;
    }
    Object.assign(existing, props);
  }

  async deleteForDevice(props: { deviceTokenId: string }): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.deviceTokenId === props.deviceTokenId,
    );
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }

  async deleteGone(props: { id: string; apnsToken: string }): Promise<void> {
    const index = this.rows.findIndex(
      (row) => row.id === props.id && row.apnsToken === props.apnsToken,
    );
    if (index >= 0) {
      this.rows.splice(index, 1);
    }
  }

  async listForUser(props: { userId: string }): Promise<ApnsTarget[]> {
    return this.rows
      .filter((row) => row.userId === props.userId)
      .map(({ id, apnsToken, environment }) => ({
        id,
        apnsToken,
        environment,
      }));
  }
}
