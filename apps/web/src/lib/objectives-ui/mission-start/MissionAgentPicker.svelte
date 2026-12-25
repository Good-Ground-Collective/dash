<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { MissionStartDraftSvelte } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';

  let { draft }: { draft: MissionStartDraftSvelte } = $props();

  const agents = $derived(draft.offer.agents);
</script>

<fieldset>
  <legend>Agent</legend>
  {#if agents === null}
    <p class="auth-error" role="alert">
      Mission Control didn’t send your agents.
    </p>
  {:else if agents.length === 0}
    <p class="none">No agents</p>
    <a class="auth-button quiet small" href="/settings/agents">New agent</a>
  {:else}
    {#each agents as agent (agent.id)}
      <label class="agent">
        <input
          type="radio"
          name="agentId"
          value={agent.id}
          checked={draft.agentId === agent.id}
          onchange={() => draft.pickAgent(agent.id)}
        />
        <span class="avatar" aria-hidden="true">
          {agent.name.slice(0, 1).toUpperCase()}
        </span>
        <span class="meta">
          <span class="name">{agent.name}</span>
          <span class="identity">
            {agent.githubApp?.botLogin ?? 'No GitHub identity'}
          </span>
        </span>
        {#if draft.agentId === agent.id}
          <span class="chip" aria-hidden="true">Selected</span>
        {/if}
      </label>
    {/each}
  {/if}
</fieldset>

<style>
  fieldset {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    margin: 0;
    padding: 0;
    border: 0;
  }

  legend {
    margin-bottom: var(--space-2);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    letter-spacing: 0.04em;
    text-transform: uppercase;
  }

  .agent {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch-target);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    cursor: pointer;
  }

  .agent:has(input:checked) {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 3px var(--mark);
  }

  .agent:has(input:focus-visible) {
    outline: 2px solid var(--focus-ring);
    outline-offset: 2px;
  }

  input {
    position: absolute;
    inset: 0;
    opacity: 0;
    cursor: pointer;
  }

  .avatar {
    display: grid;
    flex: none;
    place-items: center;
    width: 2rem;
    height: 2rem;
    border-radius: 50%;
    background: var(--ink);
    color: var(--surface);
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-semibold);
  }

  .chip {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--mark);
    color: var(--ink);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .meta {
    display: grid;
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .name {
    font-weight: var(--font-weight-semibold);
  }

  .identity,
  .none {
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
  }

  a {
    text-decoration: none;
  }
</style>
