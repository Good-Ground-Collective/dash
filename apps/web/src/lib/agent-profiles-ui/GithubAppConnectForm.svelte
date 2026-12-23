<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import type { SubmitFunction } from '$app/forms';
  import { IdentityWording } from '#lib/agent-profiles/identity-wording.ts';
  import type { AgentGithubApp } from '#lib/api/agent-profiles/agent-profile-contracts.ts';
  import type { AgentIdentityResult } from '#lib/server/agents/agent-identity-action.ts';

  let {
    app,
    refusal,
    onClose,
  }: {
    /** The App being replaced, or `null`. */
    app: AgentGithubApp | null;
    refusal: AgentIdentityResult['identity'] | null;
    onClose: () => void;
  } = $props();

  let busy = $state(false);
  /** The key lives only in this field, never in component state, and is emptied on every submit. */
  let keyField: HTMLTextAreaElement | undefined = $state();

  const clearKey = (): void => {
    if (keyField !== undefined) keyField.value = '';
  };

  const loadKey = async (
    event: Event & { currentTarget: HTMLInputElement },
  ): Promise<void> => {
    const picker = event.currentTarget;
    const file = picker.files?.[0];
    if (file === undefined || keyField === undefined) return;

    keyField.value = await file.text();
    picker.value = '';
  };

  /** The form's data is read before this runs, so the field can be emptied straight away. */
  const submit: SubmitFunction = () => {
    busy = true;
    clearKey();
    return async ({ result, update }) => {
      try {
        await update({ reset: false });
        if (result.type === 'success') onClose();
      } finally {
        busy = false;
        clearKey();
      }
    };
  };
</script>

<form
  class="auth-form"
  aria-label="GitHub App"
  method="POST"
  action="?/connectGithubApp"
  autocomplete="off"
  use:enhance={submit}
>
  <div class="auth-field">
    <label for="github-app-id">App id</label>
    <input
      id="github-app-id"
      name="appId"
      inputmode="numeric"
      value={app?.appId ?? ''}
      required
    />
  </div>
  <div class="auth-field">
    <label for="github-app-slug">Slug</label>
    <input
      id="github-app-slug"
      name="slug"
      autocapitalize="off"
      spellcheck="false"
      value={app?.slug ?? ''}
      required
    />
  </div>
  <div class="auth-field">
    <label for="github-app-installation">Installation id</label>
    <input
      id="github-app-installation"
      name="installationId"
      inputmode="numeric"
      value={app?.installationId ?? ''}
      required
    />
  </div>
  <div class="auth-field">
    <label for="github-app-key">Private key</label>
    <textarea
      bind:this={keyField}
      id="github-app-key"
      class="key"
      name="privateKey"
      rows="4"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      required></textarea>
    <input type="file" accept=".pem" aria-label="Key file" onchange={loadKey} />
  </div>

  {#if refusal !== null && refusal.message !== null}
    <div class="auth-error" role="alert">
      <p>{refusal.message}</p>
      {#if refusal.missingPermissions.length > 0}
        <ul>
          {#each refusal.missingPermissions as missing (missing.permission)}
            <li>{IdentityWording.permission(missing)}</li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  <div class="buttons">
    <button class="auth-button quiet small" type="button" onclick={onClose}>
      Cancel
    </button>
    <button class="auth-button small" type="submit" disabled={busy}>
      {app === null ? 'Connect' : 'Replace'}
    </button>
  </div>
</form>

<style>
  .key {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    -webkit-text-security: disc;
  }

  input[type='file'] {
    min-height: var(--touch-target);
    padding: var(--space-2) 0;
    border: 0;
    background: none;
    font-size: var(--font-size-sm);
  }

  ul {
    margin: 0;
    padding-left: var(--space-4);
  }

  .buttons {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
  }
</style>
