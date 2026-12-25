<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import TaskBenchSelect from '#lib/tasks-ui/TaskBenchSelect.svelte';
  import TrustedReviewersField from '#lib/objectives-ui/mission-start/TrustedReviewersField.svelte';
  import { MissionRunDefaults } from '#lib/objectives/mission-start/mission-run-defaults.ts';
  import type { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';

  let { draft }: { draft: MissionStartDraftSvelte } = $props();

  const tokens = $derived(
    MissionRunDefaults.lentTokens({
      agentId: draft.agentId,
      tokens: draft.offer.tokens,
    }),
  );
  const invalid = $derived(
    draft.logins.length === 0 || !draft.ticketsValid || !draft.baseBranchValid,
  );
  let open = $state(false);

  $effect(() => {
    if (invalid) open = true;
  });
</script>

<details bind:open>
  <summary>Run settings</summary>
  <div class="fields">
    <TaskBenchSelect
      id="mission-bench"
      benches={draft.offer.benches}
      hints={false}
      bind:picked={() => draft.benchId, (id) => draft.pickBench(id)}
    />

    <div class="auth-field">
      <label for="mission-token">Claude token</label>
      <select
        id="mission-token"
        name="claudeTokenId"
        bind:value={draft.claudeTokenId}
      >
        {#if tokens.length === 0}
          <option value="">No token lent</option>
        {/if}
        {#each tokens as token (token.id)}
          <option value={token.id}>
            {token.pinned ? `${token.label} (pinned)` : token.label}
          </option>
        {/each}
      </select>
    </div>

    <TrustedReviewersField {draft} />

    <div class="auth-field">
      <label for="mission-base">Base branch</label>
      <input
        id="mission-base"
        name="baseBranch"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-invalid={!draft.baseBranchValid}
        bind:value={draft.baseBranch}
      />
      {#if !draft.baseBranchValid}
        <p class="problem" role="alert">Not a branch name</p>
      {/if}
    </div>

    <div class="auth-field">
      <label for="mission-tickets">Tickets in flight</label>
      <input
        id="mission-tickets"
        name="ticketsInFlight"
        type="number"
        inputmode="numeric"
        step="1"
        min="1"
        max="20"
        aria-invalid={!draft.ticketsValid}
        bind:value={() => draft.tickets, (value) => draft.chooseTickets(value)}
      />
      {#if !draft.ticketsValid}
        <p class="problem" role="alert">A whole number from 1 to 20</p>
      {/if}
    </div>
  </div>
</details>

<style>
  details {
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    padding: 0 var(--space-3);
  }

  summary {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .fields {
    display: grid;
    gap: var(--space-3);
    padding-bottom: var(--space-3);
  }

  select {
    width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--bg);
    color: var(--ink);
  }

  .problem {
    color: var(--bad);
    font-size: var(--font-size-xs);
  }
</style>
