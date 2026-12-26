<script lang="ts">
  import { Dialog, DropdownMenu } from 'bits-ui';
  import { MediaQuery } from 'svelte/reactivity';
  import { afterNavigate, goto } from '$app/navigation';
  import { page } from '$app/state';
  import { API_BASE_URL } from '$app/env/public';
  import type { Viewer } from '#lib/api/mission-control.ts';
  import { HttpPasskeyAuth } from '#lib/auth/passkey-auth.ts';
  import { ReturnTo } from '#lib/auth/return-to.ts';
  import type { BuildStamp } from '#lib/build/build-stamp.ts';
  import PersonAvatar from '#lib/people-ui/PersonAvatar.svelte';
  import AwayTrack from '#lib/presence-ui/AwayTrack.svelte';
  import { getAwayPreference } from '#lib/presence/away-preference.ts';
  import { AwayWording } from '#lib/presence/away-wording.ts';
  import {
    serviceAccountsSection,
    settingsSection,
  } from '#lib/settings/settings-sections.ts';
  import { NavItems } from '#lib/shell/nav-items.ts';
  import { wideEnoughForSidebar } from '#lib/shell/wide-enough-for-sidebar.ts';
  import { workspaceQuery } from '#lib/workspaces/workspace-query.ts';

  let { viewer, build }: { viewer: Viewer | null; build: BuildStamp } =
    $props();

  const preference = getAwayPreference();
  const phone = new MediaQuery('width < 40rem');
  let sheetOpen = $state(false);

  afterNavigate(() => {
    sheetOpen = false;
  });

  $effect(() => {
    if (!phone.current) sheetOpen = false;
  });

  const currentMenuHref = $derived(
    NavItems.mostSpecific({
      pathname: page.url.pathname,
      hrefs: [settingsSection.href, serviceAccountsSection.href],
    }),
  );

  /** A link naming a workspace is kept through signing in. */
  const signInHref = $derived(
    workspaceQuery.requestedBy(page.url) === null
      ? '/sign-in'
      : ReturnTo.signInFor(`${page.url.pathname}${page.url.search}`),
  );

  const signOut = async (): Promise<void> => {
    await HttpPasskeyAuth.inBrowser({ baseUrl: API_BASE_URL }).signOut();
    await goto('/sign-in', { invalidateAll: true });
  };
</script>

{#snippet account(props: Record<string, unknown>, viewer: Viewer)}
  <button
    {...props}
    class="avatar-button"
    aria-label={`Account, signed in as ${viewer.name}`}
    title={viewer.email}
  >
    <span class="frame" aria-hidden="true">
      <PersonAvatar
        name={viewer.name}
        avatarUrl={viewer.image ?? null}
        size="md"
      />
    </span>
  </button>
{/snippet}

{#if viewer && phone.current}
  <Dialog.Root bind:open={sheetOpen}>
    <Dialog.Trigger>
      {#snippet child({ props })}
        {@render account(props, viewer)}
      {/snippet}
    </Dialog.Trigger>
    <Dialog.Portal>
      <Dialog.Overlay class="account-scrim" />
      <Dialog.Content>
        {#snippet child({ props })}
          <div {...props} class="sheet">
            <span class="grab" aria-hidden="true"></span>
            <header class="who">
              <Dialog.Title>
                {#snippet child({ props: titleProps })}
                  <span {...titleProps} class="name">{viewer.name}</span>
                {/snippet}
              </Dialog.Title>
              <span class="detail">{viewer.email}</span>
            </header>
            <button
              class="sheet-row switch-row"
              type="button"
              role="switch"
              aria-checked={preference.away}
              aria-labelledby="sheet-away-label"
              aria-describedby="sheet-away-explanation"
              onclick={() => preference.choose(!preference.away)}
            >
              <span class="switch-text">
                <span id="sheet-away-label" class="switch-label">
                  {AwayWording.LABEL}
                </span>
                <span id="sheet-away-explanation" class="switch-hint">
                  {AwayWording.EXPLANATION}
                </span>
              </span>
              <AwayTrack on={preference.away} />
            </button>
            {#if preference.failure !== null}
              <p class="failure" role="alert">{preference.failure}</p>
            {/if}
            <p class="sheet-note">{AwayWording.SWITCH_OFF_NOTE}</p>
            <a
              class="sheet-row"
              href={settingsSection.href}
              aria-current={currentMenuHref === settingsSection.href
                ? 'page'
                : undefined}
            >
              {settingsSection.label}
            </a>
            <a
              class="sheet-row"
              href={serviceAccountsSection.href}
              aria-current={currentMenuHref === serviceAccountsSection.href
                ? 'page'
                : undefined}
            >
              {serviceAccountsSection.label}
            </a>
            <button class="sheet-row" type="button" onclick={signOut}>
              Sign out
            </button>
            <div class="build">
              {#if build.releaseUrl}
                <a
                  class="stamp"
                  href={build.releaseUrl}
                  aria-label={`Release ${build.version}`}
                >
                  {build.version}
                </a>
              {:else}
                <span class="stamp">{build.version}</span>
              {/if}
              {#if build.commitUrl && build.shortCommit}
                <a
                  class="stamp"
                  href={build.commitUrl}
                  aria-label={`Commit ${build.shortCommit}`}
                >
                  {build.shortCommit}
                </a>
              {/if}
            </div>
          </div>
        {/snippet}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
{:else if viewer}
  <DropdownMenu.Root>
    <DropdownMenu.Trigger>
      {#snippet child({ props })}
        {@render account(props, viewer)}
      {/snippet}
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content
        side={wideEnoughForSidebar.current ? 'top' : 'bottom'}
        align={wideEnoughForSidebar.current ? 'start' : 'end'}
        sideOffset={8}
        collisionPadding={8}
      >
        {#snippet child({ wrapperProps, props })}
          <div {...wrapperProps}>
            <div {...props} class="menu">
              <DropdownMenu.Group>
                <DropdownMenu.GroupHeading>
                  {#snippet child({ props: headingProps })}
                    <div {...headingProps} class="who">
                      <span class="name">{viewer.name}</span>
                      <span class="detail">{viewer.email}</span>
                    </div>
                  {/snippet}
                </DropdownMenu.GroupHeading>
                <DropdownMenu.Separator class="separator" />
                <DropdownMenu.CheckboxItem
                  checked={preference.away}
                  onCheckedChange={(checked) => preference.choose(checked)}
                  closeOnSelect={false}
                >
                  {#snippet child({ props: itemProps, checked })}
                    <div {...itemProps} class="item check-item">
                      <span class="box" class:checked aria-hidden="true">
                        {#if checked}
                          <svg viewBox="0 0 24 24" width="12" height="12">
                            <path
                              d="M20 6 9 17l-5-5"
                              fill="none"
                              stroke="currentColor"
                              stroke-width="3.5"
                            />
                          </svg>
                        {/if}
                      </span>
                      <span class="check-text">
                        <span class="check-label">{AwayWording.LABEL}</span>
                        <span class="check-hint">{AwayWording.HINT}</span>
                      </span>
                    </div>
                  {/snippet}
                </DropdownMenu.CheckboxItem>
                {#if preference.failure !== null}
                  <p class="failure" role="alert">{preference.failure}</p>
                {/if}
                <DropdownMenu.Separator class="separator" />
                <DropdownMenu.Item>
                  {#snippet child({ props: itemProps })}
                    <a
                      {...itemProps}
                      class="item"
                      href={settingsSection.href}
                      aria-current={currentMenuHref === settingsSection.href
                        ? 'page'
                        : undefined}
                    >
                      {settingsSection.label}
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
                <DropdownMenu.Item>
                  {#snippet child({ props: itemProps })}
                    <a
                      {...itemProps}
                      class="item"
                      href={serviceAccountsSection.href}
                      aria-current={currentMenuHref ===
                      serviceAccountsSection.href
                        ? 'page'
                        : undefined}
                    >
                      {serviceAccountsSection.label}
                    </a>
                  {/snippet}
                </DropdownMenu.Item>
                <DropdownMenu.Item onSelect={signOut}>
                  {#snippet child({ props: itemProps })}
                    <div {...itemProps} class="item">Sign out</div>
                  {/snippet}
                </DropdownMenu.Item>
              </DropdownMenu.Group>
              <DropdownMenu.Separator class="separator" />
              <DropdownMenu.Group aria-label="Build">
                <div class="build">
                  {#if build.releaseUrl}
                    <DropdownMenu.Item>
                      {#snippet child({ props: itemProps })}
                        <a
                          {...itemProps}
                          class="stamp"
                          href={build.releaseUrl}
                          aria-label={`Release ${build.version}`}
                        >
                          {build.version}
                        </a>
                      {/snippet}
                    </DropdownMenu.Item>
                  {:else}
                    <span class="stamp">{build.version}</span>
                  {/if}
                  {#if build.commitUrl && build.shortCommit}
                    <DropdownMenu.Item>
                      {#snippet child({ props: itemProps })}
                        <a
                          {...itemProps}
                          class="stamp"
                          href={build.commitUrl}
                          aria-label={`Commit ${build.shortCommit}`}
                        >
                          {build.shortCommit}
                        </a>
                      {/snippet}
                    </DropdownMenu.Item>
                  {/if}
                </div>
              </DropdownMenu.Group>
            </div>
          </div>
        {/snippet}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
{:else}
  <a class="avatar-button" href={signInHref} aria-label="Sign in">
    <span class="avatar signed-out" role="img" aria-label="Signed out">
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
        <circle
          cx="12"
          cy="9"
          r="3.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
        />
        <path
          d="M5.5 19a6.5 6.5 0 0 1 13 0"
          fill="none"
          stroke="currentColor"
          stroke-width="1.75"
          stroke-linecap="round"
        />
      </svg>
    </span>
  </a>
{/if}

<style>
  .avatar-button {
    display: inline-grid;
    padding: 0;
    border: 0;
    border-radius: var(--radius-pill);
    background: none;
    font: inherit;
    text-decoration: none;
    cursor: pointer;
  }

  .avatar-button:hover :global(.person-avatar),
  .avatar-button:hover .avatar,
  .avatar-button[data-state='open'] :global(.person-avatar),
  .avatar-button[data-state='open'] .avatar {
    border-color: var(--ink-muted);
  }

  .frame {
    display: inline-grid;
    margin: calc((var(--touch-target) - 2.25rem) / 2);
  }

  .avatar {
    display: inline-grid;
    place-items: center;
    width: 2.25rem;
    height: 2.25rem;
    margin: calc((var(--touch-target) - 2.25rem) / 2);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink);
  }

  .signed-out {
    color: var(--ink-muted);
  }

  .menu {
    position: relative;
    z-index: 30;
    width: 15rem;
    max-height: var(--bits-dropdown-menu-content-available-height);
    overflow-y: auto;
    padding: 0.375rem;
    display: flex;
    flex-direction: column;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  .menu:focus-visible {
    outline: none;
  }

  .who {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    padding: var(--space-2) var(--space-3);
  }

  .name {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }

  .detail {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .menu :global(.separator) {
    flex: none;
    height: var(--border-hairline);
    margin: var(--space-1) 0;
    background: var(--line);
  }

  .item {
    display: flex;
    align-items: center;
    min-height: 2.5rem;
    padding: 0 var(--space-3);
    border-radius: var(--radius-control);
    font-size: var(--font-size-md);
    color: var(--ink);
    text-decoration: none;
    cursor: pointer;
    user-select: none;
  }

  .item[data-highlighted] {
    background: var(--faint);
  }

  .item[aria-current='page'] {
    color: var(--ink);
    font-weight: var(--font-weight-semibold);
    box-shadow: inset 0 0 0 var(--border-hairline) var(--ink-muted);
  }

  .check-item {
    gap: var(--space-3);
    padding-block: var(--space-2);
  }

  .box {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 1.25rem;
    height: 1.25rem;
    border: var(--border-hairline) solid var(--line);
    border-radius: 0.3125rem;
    background: var(--surface);
    color: var(--bg);
  }

  .box.checked {
    background: var(--ink);
  }

  .check-text,
  .switch-text {
    display: flex;
    flex: 1;
    min-width: 0;
    flex-direction: column;
    gap: 0.125rem;
  }

  .check-label,
  .switch-label {
    font-weight: var(--font-weight-semibold);
  }

  .check-hint,
  .switch-hint {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .failure {
    padding: var(--space-1) var(--space-3);
    font-size: var(--font-size-xs);
    color: var(--bad);
  }

  :global(.account-scrim) {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .sheet {
    position: fixed;
    inset: auto 0 0;
    z-index: var(--z-popover);
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    max-height: 90dvh;
    padding: var(--space-2) var(--space-4)
      calc(var(--space-4) + env(safe-area-inset-bottom));
    overflow-y: auto;
    background: var(--surface);
    color: var(--ink);
    border: var(--border-hairline) solid var(--line);
    border-bottom: 0;
    border-radius: var(--radius-panel) var(--radius-panel) 0 0;
    box-shadow: var(--shadow-float);
  }

  .sheet:focus-visible {
    outline: none;
  }

  .grab {
    align-self: center;
    width: 2.5rem;
    height: 0.25rem;
    margin-bottom: var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--line);
  }

  .sheet .who {
    padding-inline: 0;
  }

  .sheet-row {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    width: 100%;
    min-height: var(--touch-target);
    padding: var(--space-2) var(--space-3);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    font: inherit;
    font-size: var(--font-size-lg);
    color: var(--ink);
    text-align: left;
    text-decoration: none;
    cursor: pointer;
  }

  .sheet-row[aria-current='page'] {
    font-weight: var(--font-weight-semibold);
    box-shadow: inset 0 0 0 var(--border-hairline) var(--ink-muted);
  }

  .switch-row {
    background: var(--faint);
  }

  .sheet-note {
    padding: var(--space-1) var(--space-3) var(--space-2);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .build {
    display: flex;
    justify-content: space-between;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-1) 0.125rem;
  }

  .stamp {
    padding: var(--space-1) 0.375rem;
    border-radius: var(--radius-control);
    font-family: var(--font-mono);
    font-size: var(--font-size-2xs);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    color: var(--ink-muted);
    text-decoration: none;
  }

  a.stamp[data-highlighted] {
    background: var(--faint);
    color: var(--ink);
  }
</style>
