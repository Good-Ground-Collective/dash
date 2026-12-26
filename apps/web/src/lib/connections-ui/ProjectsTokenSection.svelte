<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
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
    canManage,
  }: {
    connectionId: string;
    login: string;
    tokens: ProjectsTokenChanges;
    /** Without it the section only says whether a token is set. */
    canManage: boolean;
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

  let loadFailed = $state(false);
  let statusLoaded = $state(false);
  let input = $state<HTMLInputElement | null>(null);
  let replaceButton = $state<HTMLButtonElement | null>(null);

  let holdsToken = $derived(status?.set === true);
  let showInput = $derived(
    canManage && (loadFailed || replacing || status?.set === false),
  );
  let scopeNote = $derived(
    status?.set === true && status.scopes.length > 0
      ? `, with ${status.scopes.join(', ')}`
      : '',
  );
  let endingSentence = $derived(
    status?.set === true ? `Ending ${status.lastFour}${scopeNote}.` : '',
  );
  let noTokenSentence = $derived(
    `No token yet, so ${login}’s Projects aren’t read.`,
  );
  let announcement = $derived.by(() => {
    if (status === null) return statusLoaded ? '' : 'Checking for a token…';
    return status.set
      ? `Classic token set. ${endingSentence}`
      : noTokenSentence;
  });

  let titleId = $derived(`projects-token-title-${connectionId}`);
  let fieldId = $derived(`projects-token-${connectionId}`);
  let hintId = $derived(`projects-token-hint-${connectionId}`);

  const sessionEnded = 'Your session ended. Sign in again to change the token.';

  const settle = (outcome: ProjectsTokenOutcome, props: { saved: boolean }) => {
    if (outcome.kind === 'stored') {
      status = outcome.status;
      warning = outcome.warning;
      saved = props.saved;
      pasted = '';
      replacing = false;
      loadFailed = false;
    } else if (outcome.kind === 'problem') {
      problem = outcome.message;
    } else {
      problem = sessionEnded;
    }
  };

  const run = async (
    work: () => Promise<ProjectsTokenOutcome>,
    props: { saved: boolean },
  ): Promise<boolean> => {
    if (busy) return false;
    busy = true;
    problem = null;
    warning = null;
    saved = false;
    const outcome = await work();
    settle(outcome, props);
    busy = false;
    return outcome.kind === 'stored';
  };

  const focusInput = async () => {
    await tick();
    input?.focus();
  };

  const focusReplace = async () => {
    await tick();
    replaceButton?.focus();
  };

  onMount(() => {
    mounted = true;
    void flow.load().then((outcome) => {
      statusLoaded = true;
      if (outcome.kind === 'stored') {
        status = outcome.status;
      } else if (outcome.kind === 'problem') {
        problem = outcome.message;
        loadFailed = true;
      } else {
        problem = sessionEnded;
      }
    });
  });
</script>

<section class="token" aria-labelledby={titleId}>
  <h3 id={titleId}>
    {canManage ? 'Read my personal Projects' : 'Projects token'}
  </h3>
  {#if canManage}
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
      Create a token on GitHub<span class="visually-hidden">
        (opens GitHub)
      </span>
    </a>
  {/if}

  <p class="visually-hidden" role="status">{announcement}</p>

  {#if status?.set === true}
    <div class="set-row">
      <div class="set-text">
        <p class="set-title">Classic token set</p>
        <p class="state">{endingSentence}</p>
      </div>
      {#if !replacing && canManage}
        <div class="actions">
          <button
            class="auth-button"
            type="button"
            disabled={busy}
            bind:this={replaceButton}
            onclick={() => {
              problem = null;
              warning = null;
              saved = false;
              replacing = true;
              void focusInput();
            }}
          >
            Replace token
          </button>
          <button
            class="auth-button quiet"
            type="button"
            disabled={busy}
            onclick={() => {
              void run(async () => flow.remove(), { saved: false }).then(
                (stored) => {
                  if (stored) void focusInput();
                },
              );
            }}
          >
            Remove token
          </button>
        </div>
      {/if}
    </div>
  {:else if status?.set === false}
    <p class="state">{noTokenSentence}</p>
  {/if}

  {#if showInput}
    <form
      class="form"
      onsubmit={(event) => {
        event.preventDefault();
        const wasReplacing = replacing;
        void run(async () => flow.save(pasted), { saved: true }).then(
          (stored) => {
            if (stored && wasReplacing) void focusReplace();
          },
        );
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
          bind:this={input}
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
              void focusReplace();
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
    border-top: var(--border-divider) solid var(--line-divider);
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
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .set-text {
    display: grid;
    flex: 1 1 12rem;
    gap: 2px;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .set-title {
    font-weight: var(--font-weight-medium);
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
