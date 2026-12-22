<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import type { DeviceToken } from '#lib/api/device-registry/device-token-contracts.ts';
  import { HttpDeviceRevocation } from '#lib/api/device-registry/device-revocation.ts';
  import { FreshSessionChangeSvelte } from '#lib/auth/fresh-session-change.svelte.ts';
  import { HttpPasskeyAuth } from '#lib/auth/passkey-auth.ts';
  import { deviceWording as wording } from '#lib/devices/device-wording.ts';
  import ConfirmDialog from '#lib/dialogs-ui/ConfirmDialog.svelte';

  let { devices: listed }: { devices: DeviceToken[] | null } = $props();

  const deviceRevocation = HttpDeviceRevocation.inBrowser({
    baseUrl: API_BASE_URL,
  });
  const auth = HttpPasskeyAuth.inBrowser({ baseUrl: API_BASE_URL });

  let now = $state(new Date());

  let devices: DeviceToken[] = $derived(listed ?? []);

  const refresh = async (): Promise<void> => {
    now = new Date();
    await invalidateAll();
  };

  const change = new FreshSessionChangeSvelte({
    auth,
    explain: (cause) => wording.explain(cause),
    onChanged: refresh,
    refreshOn: new Set(['DEVICE_NOT_FOUND']),
  });
</script>

<section class="panel" id="devices" aria-labelledby="devices-title">
  <header>
    <h2 id="devices-title">Devices</h2>
    <p class="muted">
      Phones signed in to Dash. Revoke one you’ve lost and its sign-in stops
      working at once.
    </p>
  </header>

  {#if change.pending}
    <div class="auth-notice reauth" role="alert">
      <span>
        Confirm it’s you. Revoking a device needs a sign-in from the last 15
        minutes.
      </span>
      <button
        class="auth-button"
        disabled={change.busy}
        onclick={() => change.confirmAndRetry()}
      >
        Confirm with a passkey
      </button>
    </div>
  {/if}
  {#if change.error}
    <p class="auth-error" role="alert">{change.error}</p>
  {/if}

  {#if listed === null}
    <p class="muted">
      Mission Control didn’t list your devices. Reload to try again.
    </p>
  {:else if devices.length === 0}
    <p class="muted">No devices are signed in.</p>
  {:else}
    <ul class="devices" aria-label="Your devices">
      {#each devices as device (device.id)}
        <li>
          <div class="device">
            <span class="name">{wording.label(device)}</span>
            <span class="muted detail">{wording.platformLabel(device)}</span>
            <span class="muted detail">
              {wording.added(device)} · {wording.used(device.lastUsedAt, now)}
            </span>
          </div>
          <ConfirmDialog
            triggerLabel="Revoke"
            triggerAriaLabel={`Revoke ${wording.label(device)}`}
            title={`Revoke “${wording.label(device)}”?`}
            description="It will be signed out of Dash and can’t sign back in until you add it again."
            confirmLabel="Revoke device"
            disabled={change.busy}
            onConfirm={() =>
              change.run(() =>
                deviceRevocation.revoke({ deviceId: device.id }),
              )}
          />
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .muted {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .reauth {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .devices {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .devices li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  .devices li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .device {
    display: grid;
    gap: 2px;
    min-width: 0;
  }

  .name {
    font-weight: var(--font-weight-medium);
    overflow-wrap: anywhere;
  }

  .detail {
    font-size: var(--font-size-sm);
  }
</style>
