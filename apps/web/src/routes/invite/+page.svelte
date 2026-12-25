<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { onMount, tick } from 'svelte';
  import { afterNavigate, goto, invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpMissionControl } from '#lib/api/mission-control.ts';
  import { HttpWorkspaceInvites } from '#lib/api/workspaces/workspace-invites.ts';
  import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
  import {
    type InviteFlow,
    LinkInviteFlow,
  } from '#lib/auth/invite/invite-flow.ts';
  import type {
    InviteStep,
    NewPersonStep,
  } from '#lib/auth/invite/invite-steps.ts';
  import { invitedRecoveryCodesPath } from '#lib/auth/onboarding-route.ts';
  import { HttpPasskeyAuth } from '#lib/auth/passkey-auth.ts';
  import AuthCard from '#lib/auth-ui/AuthCard.svelte';
  import Chip from '#lib/objectives-ui/Chip.svelte';
  import PageTitle from '#lib/shell/PageTitle.svelte';
  import { inviteWording } from '#lib/workspaces/invite-wording.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const flow: InviteFlow = new LinkInviteFlow({
    auth: HttpPasskeyAuth.inBrowser({ baseUrl: API_BASE_URL }),
    invites: HttpWorkspaceInvites.inBrowser({ baseUrl: API_BASE_URL }),
    workspaces: HttpWorkspaces.inBrowser({ baseUrl: API_BASE_URL }),
  });

  const missionControl = new HttpMissionControl({
    baseUrl: API_BASE_URL,
    fetch: globalThis.fetch.bind(globalThis),
  });

  const refusalTitles = {
    unknown: 'This invite link doesn’t work',
    expired: 'This invite has expired',
    used: 'This invite has been used',
    revoked: 'This invite was revoked',
  } as const;

  let current = $state<InviteStep>(LinkInviteFlow.start());
  let name = $state('');
  let email = $state('');
  let waiting = $state<'register' | 'sign-in' | 'other' | 'leaving' | null>(
    null,
  );
  let arrived: string | null = null;
  let card = $state<AuthCard>();

  const busy = $derived(waiting !== null);
  const viewer = $derived(data.viewer?.email ?? null);

  /** The card acted on stays on screen, busy, until the next page replaces it. */
  const leaveFor = (path: string): void => {
    waiting = 'leaving';
    window.location.assign(path);
  };

  /** The back/forward cache restores a page that was left as it was, busy and with nothing running. */
  const goHomeIfRestored = ({ persisted }: PageTransitionEvent): void => {
    if (persisted && waiting === 'leaving') window.location.replace('/');
  };

  /** Asked of Mission Control itself: the layout reads a failed request as nobody signed in, and loading it again can lose the page. */
  const readViewer = async (): Promise<string | null> =>
    (await missionControl.getViewer())?.email ?? null;

  /** The account menu follows a step that says who is signed in. */
  const refreshLayout = async (shown: InviteStep): Promise<void> => {
    if (shown.step !== 'signed-in' && shown.step !== 'new-person') return;
    const account = shown.step === 'signed-in' ? shown.account : null;
    if (account === viewer) return;
    try {
      await invalidateAll();
    } catch (error) {
      console.warn(
        `The page did not refresh who is signed in: ${String(error)}`,
      );
    }
  };

  /**
   * Runs one step and focuses a new screen's title, so it is announced. A link that arrived while
   * the step ran is opened next. Leaving steps load the next page in full.
   */
  const advance = async (
    run: () => Promise<InviteStep>,
    action: 'register' | 'sign-in' | 'other' = 'other',
  ): Promise<void> => {
    if (waiting !== null) return;
    const before = current.step;
    waiting = action;
    const next = await run();
    if (next.step === 'enrolled') {
      leaveFor(invitedRecoveryCodesPath);
      return;
    }
    if (next.step === 'entered') {
      leaveFor('/');
      return;
    }

    current = next;
    waiting = null;
    void refreshLayout(next);
    const later = arrived;
    arrived = null;
    if (later !== null) {
      await open(later);
      return;
    }
    await tick();
    if (current.step !== before) card?.focusTitle();
  };

  const open = async (hash: string): Promise<void> => {
    await advance(async () => flow.open({ hash, viewer: readViewer }));
  };

  /** Takes the token from the fragment, which browsers never send, and drops it from the address bar and history. */
  const takeFragment = (): string => {
    const { hash, pathname, search } = window.location;
    window.history.replaceState(
      window.history.state,
      '',
      `${pathname}${search}`,
    );
    return hash;
  };

  /** SvelteKit keeps its own copy of the address it arrived at, which only a navigation of its own replaces. */
  const forgetFragment = async (): Promise<void> => {
    const { pathname, search } = window.location;
    await goto(`${pathname}${search}`, { replace: true, reset: false });
  };

  const openLaterLink = (): void => {
    if (window.location.hash === '') return;
    const hash = takeFragment();
    void forgetFragment();
    if (waiting === null) void open(hash);
    else arrived = hash;
  };

  const register = async (
    event: SubmitEvent,
    offered: NewPersonStep,
  ): Promise<void> => {
    event.preventDefault();
    await advance(
      async () => flow.register(offered, { name, email, viewer: readViewer }),
      'register',
    );
  };

  const signIn = async (offered: NewPersonStep): Promise<void> => {
    await advance(
      async () => flow.signIn(offered, { viewer: readViewer }),
      'sign-in',
    );
  };

  let cameWithFragment = false;

  onMount(() => {
    cameWithFragment = window.location.hash !== '';
    void open(takeFragment());
  });

  afterNavigate(() => {
    if (!cameWithFragment) return;
    cameWithFragment = false;
    void forgetFragment();
  });
</script>

<svelte:window onhashchange={openLaterLink} onpageshow={goHomeIfRestored} />

<PageTitle title="Invite" />

{#snippet leave()}
  {#if viewer === null}
    <a class="auth-button quiet" href="/sign-in">Sign in</a>
  {:else}
    <a class="auth-button quiet" href="/">Home</a>
  {/if}
{/snippet}

{#if current.step === 'new-person'}
  {@const offered = current}
  <AuthCard
    bind:this={card}
    title="Join {offered.workspaceName}"
    showKeyMark={false}
  >
    <p class="role">
      <Chip tone="neutral">{inviteWording.role(offered.role)}</Chip>
    </p>
    <form class="auth-form" onsubmit={(event) => void register(event, offered)}>
      <div class="auth-field">
        <label for="invite-name">Display name</label>
        <input
          id="invite-name"
          bind:value={name}
          required
          autocomplete="name"
        />
      </div>
      <div class="auth-field">
        <label for="invite-email">Email</label>
        <input
          id="invite-email"
          type="email"
          bind:value={email}
          required
          autocomplete="email"
          aria-invalid={offered.emailTaken}
          aria-describedby={offered.emailTaken ? 'invite-error' : undefined}
        />
      </div>
      {#if offered.error}
        <p class="auth-error" id="invite-error" role="alert">{offered.error}</p>
      {/if}
      <button class="auth-button" type="submit" disabled={busy}>
        {waiting === 'register'
          ? 'Waiting for your passkey…'
          : 'Register passkey'}
      </button>
      <button
        class="auth-button quiet"
        type="button"
        disabled={busy}
        onclick={() => void signIn(offered)}
      >
        {waiting === 'sign-in' ? 'Waiting for your passkey…' : 'Sign in'}
      </button>
    </form>
  </AuthCard>
{:else if current.step === 'signed-in'}
  {@const offered = current}
  <AuthCard bind:this={card} title={offered.workspaceName} showKeyMark={false}>
    <p class="role">
      <Chip tone="neutral">{inviteWording.role(offered.role)}</Chip>
    </p>
    <p class="muted">Signed in as {offered.account}</p>
    {#if offered.error}
      <p class="auth-error" role="alert">{offered.error}</p>
    {/if}
    <button
      class="auth-button"
      type="button"
      disabled={busy}
      onclick={() => void advance(async () => flow.join(offered))}
    >
      Join
    </button>
    <button
      class="auth-button quiet"
      type="button"
      disabled={busy}
      onclick={() => void advance(async () => flow.signOut(offered))}
    >
      Sign out
    </button>
  </AuthCard>
{:else if current.step === 'joined'}
  {@const joined = current}
  <AuthCard
    bind:this={card}
    title="You joined {joined.workspaceName}"
    showKeyMark={false}
  >
    {#if joined.error}
      <p class="auth-error" role="alert">{joined.error}</p>
    {/if}
    <button
      class="auth-button"
      type="button"
      disabled={busy}
      onclick={() => void advance(async () => flow.enter(joined))}
    >
      Open workspace
    </button>
  </AuthCard>
{:else if current.step === 'unavailable'}
  {@const unchecked = current}
  <AuthCard
    bind:this={card}
    title="Can’t check this invite"
    showKeyMark={false}
  >
    <button
      class="auth-button"
      type="button"
      disabled={busy}
      onclick={() =>
        void advance(async () => flow.retry(unchecked, { viewer: readViewer }))}
    >
      Try again
    </button>
  </AuthCard>
{:else if current.step === 'unknown' || current.step === 'expired' || current.step === 'used' || current.step === 'revoked'}
  <AuthCard
    bind:this={card}
    title={refusalTitles[current.step]}
    showKeyMark={false}
  >
    {@render leave()}
  </AuthCard>
{:else}
  <AuthCard bind:this={card} title="Checking your invite" showKeyMark={false}>
    <p class="muted" role="status">One moment…</p>
  </AuthCard>
{/if}

<style>
  .muted {
    color: var(--ink-muted);
    overflow-wrap: anywhere;
  }

  a.auth-button {
    text-decoration: none;
  }
</style>
