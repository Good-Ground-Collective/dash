<script lang="ts">
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
  import { page } from '$app/state';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpBenchPairing } from '#lib/api/bench-pairing/bench-pairing.ts';
  import { HttpPasskeyAuth } from '#lib/auth/passkey-auth.ts';
  import { passkeyWording } from '#lib/auth/passkey-wording.ts';
  import {
    BenchPairingFlow,
    type PairingStep,
  } from '#lib/bench-pairing/bench-pairing-flow.ts';
  import { benchPairingWording as wording } from '#lib/bench-pairing/bench-pairing-wording.ts';
  import AuthCard from '#lib/auth-ui/AuthCard.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const flow = new BenchPairingFlow({
    pairing: HttpBenchPairing.inBrowser({ baseUrl: API_BASE_URL }),
    auth: HttpPasskeyAuth.inBrowser({ baseUrl: API_BASE_URL }),
    wording,
    passkeyWording,
  });

  let current = $state<PairingStep>(BenchPairingFlow.start());
  let busy = $state(false);
  let card = $state<AuthCard>();
  let codeInput = $state<HTMLInputElement>();
  let benchInput = $state<HTMLInputElement>();
  let confirmButton = $state<HTMLButtonElement>();
  let typedCode = $state(page.url.searchParams.get('user_code') ?? '');
  let benchId = $state('');
  let harnessUpdate = $state(false);
  let tasks = $state(false);

  const headings = {
    code: 'Pair a bench',
    review: 'Pair a bench',
    reauth: 'Pair a bench',
    approved: 'Bench approved',
    denied: 'Bench denied',
  } as const satisfies Record<PairingStep['step'], string>;

  const reviewLede =
    'Name the bench and approve it. The bench collects its own key, so there is nothing to copy.';

  const ledes = {
    code: 'Run pair on the bench, then enter the code it shows.',
    review: reviewLede,
    reauth: reviewLede,
    approved: '',
    denied: '',
  } as const satisfies Record<PairingStep['step'], string>;

  const consequence = $derived(
    wording.consequence({ benchId, pairedBenchIds: data.pairedBenchIds }),
  );

  /** Runs one request, then puts focus where the person carries on. */
  const advance = async (next: () => Promise<PairingStep>): Promise<void> => {
    busy = true;
    current = await next();
    busy = false;
    await tick();
    if (current.step === 'code') codeInput?.focus();
    else if (current.step === 'review') benchInput?.focus();
    else if (current.step === 'reauth') confirmButton?.focus();
    else card?.focusTitle();
  };

  const choice = (): {
    benchId: string;
    harnessUpdate: boolean;
    tasks: boolean;
  } => ({
    benchId,
    harnessUpdate,
    tasks,
  });

  const startOver = (): void => {
    typedCode = '';
    benchId = '';
    harnessUpdate = false;
    tasks = false;
    current = BenchPairingFlow.start();
    void tick().then(() => codeInput?.focus());
  };

  onMount(() => {
    card?.focusTitle();
  });
</script>

<PageTitle title="Pair a bench" />

<AuthCard
  bind:this={card}
  title={headings[current.step]}
  lede={ledes[current.step]}
>
  {#if current.step === 'code'}
    <form
      class="auth-form"
      onsubmit={(event) => {
        event.preventDefault();
        const typed = typedCode;
        void advance(async () => flow.findCode(typed));
      }}
    >
      <div class="auth-field">
        <label for="pair-code">Code</label>
        <input
          id="pair-code"
          class="mono code"
          bind:this={codeInput}
          bind:value={typedCode}
          placeholder="KXQF-7HPM"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          maxlength="12"
          required
        />
      </div>
      {#if current.error}
        <p class="auth-error" role="alert">{current.error}</p>
      {/if}
      <button class="auth-button" type="submit" disabled={busy}>
        Continue
      </button>
    </form>
  {:else if current.step === 'review' || current.step === 'reauth'}
    {@const pairing = current.pairing}
    <p class="code-line">
      <span class="muted">Code</span>
      <code>{pairing.userCode}</code>
    </p>
    <form
      class="auth-form"
      onsubmit={(event) => {
        event.preventDefault();
        const review = current;
        if (review.step !== 'review') return;
        void advance(async () => flow.approve(review, choice()));
      }}
    >
      <div class="auth-field">
        <label for="pair-bench">Bench ID</label>
        <input
          id="pair-bench"
          class="mono"
          bind:this={benchInput}
          bind:value={benchId}
          placeholder="mac-studio"
          autocomplete="off"
          autocapitalize="none"
          spellcheck="false"
          maxlength="100"
          pattern={'(?!\\.+$)[\\w.\\-]+'}
          required
          disabled={current.step === 'reauth'}
          aria-describedby="pair-bench-hint"
        />
        <span class="hint" id="pair-bench-hint">
          Letters, digits, dots, dashes and underscores. Use the ID of a bench
          that is already paired to replace its key.
        </span>
      </div>

      {#if consequence}
        <p class="auth-notice" role="status">{consequence}</p>
      {/if}

      <label class="harness">
        <input
          type="checkbox"
          bind:checked={harnessUpdate}
          disabled={current.step === 'reauth'}
        />
        <span>
          <span class="harness-label">
            Let Dash update harnesses, the bench daemon and Claude Code plugins
            on this bench
          </span>
          <span class="hint">
            Dash may run an update from the bench’s fixed list: a harness’s own
            update, the bench daemon’s update and restart, and the Claude Code
            plugin updates. Leave this off unless you want that.
          </span>
        </span>
      </label>

      <label class="harness">
        <input
          type="checkbox"
          bind:checked={tasks}
          disabled={current.step === 'reauth'}
        />
        <span>
          <span class="harness-label">
            Let Dash run research tasks on this bench
          </span>
          <span class="hint">
            A task is a full agent with a shell on this bench: it can read and
            change files and run commands there, with this machine’s settings,
            plugins and logins. Leave this off unless you want that.
          </span>
        </span>
      </label>

      {#if current.step === 'reauth'}
        <div class="auth-notice" role="alert">
          Confirm it’s you. Approving a bench needs a sign-in from the last 15
          minutes.
        </div>
        {#if current.error}
          <p class="auth-error" role="alert">{current.error}</p>
        {/if}
        <button
          class="auth-button"
          type="button"
          bind:this={confirmButton}
          disabled={busy}
          onclick={() => {
            const waiting = current;
            if (waiting.step !== 'reauth') return;
            void advance(async () => flow.reauthenticate(waiting));
          }}
        >
          Confirm with a passkey
        </button>
      {:else}
        {#if current.error}
          <p class="auth-error" role="alert">{current.error}</p>
        {/if}
        <div class="actions">
          <button class="auth-button" type="submit" disabled={busy}>
            Approve
          </button>
          <button
            class="auth-button quiet"
            type="button"
            disabled={busy}
            onclick={() => {
              const review = current;
              if (review.step !== 'review') return;
              void advance(async () => flow.deny(review));
            }}
          >
            Deny
          </button>
        </div>
      {/if}
    </form>
  {:else if current.step === 'approved'}
    <p class="done" role="status">
      Approved as bench <code>{current.benchId}</code>. The bench picks up its
      key by itself.
      {#if current.harnessUpdate}
        Dash may update its harnesses, the bench daemon and its Claude Code
        plugins.
      {/if}
      {#if current.tasks}
        Dash may run research tasks on it.
      {:else}
        Dash may not run research tasks on it.
      {/if}
    </p>
    <button class="auth-button quiet" type="button" onclick={startOver}>
      Pair another bench
    </button>
  {:else}
    <p class="muted" role="status">
      The bench won’t get a key. Run pair on it again if that was a mistake.
    </p>
    <button class="auth-button quiet" type="button" onclick={startOver}>
      Enter another code
    </button>
  {/if}
</AuthCard>

<style>
  .muted {
    color: var(--ink-muted);
  }

  input.code {
    font-size: var(--font-size-lg);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }

  .code-line {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .hint {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .harness {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .harness input {
    flex: none;
    width: 1.25rem;
    height: 1.25rem;
    margin-top: var(--border-hairline);
    accent-color: var(--ink);
  }

  .harness > span {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  .harness-label {
    font-weight: var(--font-weight-medium);
  }

  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-2);
  }

  .done {
    padding: var(--space-3);
    border-radius: var(--radius-control);
    background: var(--ok-surface);
    color: var(--ok);
    font-size: var(--font-size-sm);
  }
</style>
