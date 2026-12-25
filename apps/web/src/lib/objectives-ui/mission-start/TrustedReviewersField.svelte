<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import CloseIcon from '#lib/objectives-ui/mission-start/CloseIcon.svelte';
  import type { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';

  let { draft }: { draft: MissionStartDraftSvelte } = $props();

  let text = $state('');
  let refused = $state(false);

  function add(): void {
    if (text.trim() === '') return;
    refused = !draft.addLogin(text);
    if (!refused) text = '';
  }

  /** Enter adds the reviewer rather than submitting the sheet. */
  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  }
</script>

<div class="auth-field">
  <label for="mission-reviewer">Trusted reviewers</label>
  {#if draft.logins.length > 0}
    <ul aria-label="Trusted reviewers">
      {#each draft.logins as login (login)}
        <li>
          <span class="login">{login}</span>
          <input type="hidden" name="trustedLogins" value={login} />
          <button type="button" onclick={() => draft.removeLogin(login)}>
            <span class="visually-hidden">Remove {login}</span>
            <CloseIcon size={10} />
          </button>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="entry">
    <input
      id="mission-reviewer"
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      aria-invalid={refused}
      bind:value={text}
      oninput={() => (refused = false)}
      onkeydown={onKeydown}
    />
    <button type="button" class="auth-button quiet small" onclick={add}>
      Add
    </button>
  </div>
  {#if refused}
    <p class="problem" role="alert">Not a GitHub login</p>
  {:else if draft.logins.length === 0}
    <p class="problem" role="alert">At least one reviewer is required</p>
  {/if}
</div>

<style>
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    display: inline-flex;
    align-items: center;
    max-width: 100%;
    padding-left: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    font-size: var(--font-size-sm);
  }

  .login {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  li button {
    display: grid;
    flex: none;
    place-items: center;
    width: var(--touch-target);
    height: var(--touch-target);
    border: 0;
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--ink-muted);
    cursor: pointer;
  }

  .entry {
    display: flex;
    gap: var(--space-2);
    align-items: center;
  }

  .entry input {
    flex: 1;
    min-width: 0;
  }

  .entry button {
    flex: none;
  }

  .problem {
    color: var(--bad);
    font-size: var(--font-size-xs);
  }
</style>
