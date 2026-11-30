<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount } from 'svelte';
  import {
    projectsTokenPageUrl,
    type ProjectsTokenStatus,
  } from '#lib/api/projects-tokens/projects-token-contracts.ts';
  import type { ProjectsTokenChanges } from '#lib/api/projects-tokens/projects-tokens.ts';
  import {
    ProjectsTokenFlow,
    type ProjectsTokenOutcome,
  } from '#lib/connections/projects-token-flow.ts';

  let {
    connectionId,
    login,
    tokens,
  }: {
    connectionId: string;
    login: string;
    tokens: ProjectsTokenChanges;
  } = $props();

  let flow = $derived(new ProjectsTokenFlow({ tokens, connectionId }));

  let status = $state<ProjectsTokenStatus | null>(null);
  let pasted = $state('');
  let busy = $state(false);
  let mounted = $state(false);
  let problem = $state<string | null>(null);
  let warning = $state<string | null>(null);
  let saved = $state(false);
  let replacing = $state(false);

  let holdsToken = $derived(status?.set === true);
  let showInput = $derived(!holdsToken || replacing);

  let titleId = $derived(`projects-token-title-${connectionId}`);
  let fieldId = $derived(`projects-token-${connectionId}`);
  let hintId = $derived(`projects-token-hint-${connectionId}`);

  const settle = (outcome: ProjectsTokenOutcome, props: { saved: boolean }) => {
    if (outcome.kind === 'stored') {
      status = outcome.status;
      warning = outcome.warning;
      saved = props.saved;
      pasted = '';
      replacing = false;
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
    } else {
      problem = 'Your session ended. Sign in again to change the token.';
    }
  };

  const run = async (
    work: () => Promise<ProjectsTokenOutcome>,
    props: { saved: boolean },
  ) => {
    if (busy) return;
    busy = true;
    problem = null;
    warning = null;
    saved = false;
    settle(await work(), props);
    busy = false;
  };

  onMount(() => {
    mounted = true;
    void flow.load().then((outcome) => {
      if (outcome.kind === 'stored') {
        status = outcome.status;
      } else if (outcome.kind === 'problem') {
        problem = outcome.message;
      }
    });
  });
</script>

<section class="token" aria-labelledby={titleId}>
  <h3 id={titleId}>Read my personal Projects</h3>
  <p class="hint">
    GitHub doesn’t let apps read the Projects of a personal account, so Dash
    reads {login}’s with a classic token of yours. Give it only the
    <code>read:project</code>
    scope: it can then see your Projects but none of your code. Dash keeps the token
    encrypted and never shows it again.
  </p>
  <a
    class="quiet-link"
    href={projectsTokenPageUrl}
    target="_blank"
    rel="noreferrer"
  >
    Create a token on GitHub<span class="visually-hidden"> (opens GitHub)</span>
  </a>

  {#if status === null}
    <p class="state" role="status">Checking for a token…</p>
  {:else if status.set}
    <div class="set-row" role="status">
      <div class="set-text">
        <p class="set-title">Classic token set</p>
        <p class="state">
          Ending {status.lastFour}{status.scopes.length > 0
            ? `, with ${status.scopes.join(', ')}`
            : ''}.
        </p>
      </div>
      {#if !replacing}
        <div class="actions">
          <button
            class="auth-button"
            type="button"
            disabled={busy}
            onclick={() => {
              problem = null;
              saved = false;
              replacing = true;
            }}
          >
            Replace token
          </button>
          <button
            class="auth-button quiet"
            type="button"
            disabled={busy}
            onclick={() => {
              void run(async () => flow.remove(), { saved: false });
            }}
          >
            Remove token
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <p class="state" role="status">
      No token yet, so {login}’s Projects aren’t read.
    </p>
  {/if}

  {#if showInput}
    <form
      class="form"
      onsubmit={(event) => {
        event.preventDefault();
        void run(async () => flow.save(pasted), { saved: true });
      }}
    >
      <div class="auth-field">
        <label for={fieldId}>
          {holdsToken ? 'New classic token' : 'Classic token'}
        </label>
        <input
          id={fieldId}
          type="password"
          class="mono"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          placeholder="ghp_…"
          aria-invalid={problem !== null}
          aria-describedby={hintId}
          bind:value={pasted}
        />
        <span class="hint" id={hintId}>
          Paste it here once. Dash checks it with GitHub before keeping it.
        </span>
      </div>
      <div class="actions">
        <button class="auth-button" type="submit" disabled={busy || !mounted}>
          Save token
        </button>
        {#if replacing}
          <button
            class="auth-button quiet"
            type="button"
            disabled={busy}
            onclick={() => {
              pasted = '';
              problem = null;
              replacing = false;
            }}
          >
            Cancel
          </button>
        {/if}
      </div>
    </form>
  {/if}

  <div role="alert" class="region">
    {#if problem !== null}
      <p class="auth-error">{problem}</p>
    {/if}
  </div>
  <div role="status" class="region">
    {#if saved}
      <p class="saved">Token saved. Dash reads {login}’s Projects with it.</p>
    {/if}
    {#if warning !== null}
      <p class="warning">{warning}</p>
    {/if}
  </div>
</section>

<style>
  .token {
    display: grid;
    flex: 1 1 100%;
    gap: var(--space-2);
    min-width: 0;
    padding-top: var(--space-3);
    border-top: var(--border-hairline) solid var(--line);
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .hint,
  .state,
  .saved,
  .warning {
    font-size: var(--font-size-sm);
    line-height: var(--line-height-body);
  }

  .hint,
  .state {
    color: var(--ink-muted);
  }

  .hint code {
    overflow-wrap: anywhere;
  }

  .warning {
    color: var(--warn);
  }

  .form {
    display: grid;
    gap: var(--space-3);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }

  .set-row {
    display: grid;
    gap: var(--space-3);
  }

  .set-title {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  .region:empty {
    display: none;
  }

  .quiet-link {
    display: inline-flex;
    align-items: center;
    justify-self: start;
    min-height: var(--touch-target);
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .quiet-link:hover {
    color: var(--ink);
  }

  .auth-field input {
    min-width: 0;
  }
</style>
