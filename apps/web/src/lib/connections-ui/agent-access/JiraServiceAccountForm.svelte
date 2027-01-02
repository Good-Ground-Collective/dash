<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, untrack } from 'svelte';

  let {
    site,
    current,
    busy,
    onsend,
    onclose,
  }: {
    site: string;
    /** The client ID of the account being replaced, or null. */
    current: string | null;
    busy: boolean;
    onsend: (credentials: { clientId: string; clientSecret: string }) => void;
    onclose: () => void;
  } = $props();

  const id = $props.id();

  let clientId = $state(untrack(() => current ?? ''));
  let clientField = $state<HTMLInputElement>();
  /** The secret lives only in this field, never in component state, and is emptied as it is sent. */
  let secretField = $state<HTMLInputElement>();

  const send = (event: SubmitEvent): void => {
    event.preventDefault();
    if (busy || secretField === undefined) return;

    const clientSecret = secretField.value;
    secretField.value = '';
    onsend({ clientId, clientSecret });
  };

  onMount(() => {
    clientField?.focus();
  });
</script>

<form
  class="auth-form"
  aria-label="Service account for {site}"
  autocomplete="off"
  onsubmit={send}
>
  <div class="auth-field">
    <label for="{id}-client">Client ID</label>
    <input
      id="{id}-client"
      class="mono"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      required
      bind:this={clientField}
      bind:value={clientId}
    />
  </div>
  <div class="auth-field">
    <label for="{id}-secret">Client secret</label>
    <input
      id="{id}-secret"
      type="password"
      class="mono"
      autocomplete="off"
      autocapitalize="none"
      spellcheck="false"
      required
      bind:this={secretField}
    />
  </div>
  <div class="buttons">
    <button
      class="auth-button quiet small"
      type="button"
      disabled={busy}
      onclick={onclose}
    >
      Cancel<span class="visually-hidden"> the service account on {site}</span>
    </button>
    <button class="auth-button small" type="submit" disabled={busy}>
      {current === null ? 'Add' : 'Replace'}<span class="visually-hidden">
        the service account on {site}
      </span>
    </button>
  </div>
</form>

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: var(--space-2);
  }

  input {
    min-width: 0;
  }
</style>
