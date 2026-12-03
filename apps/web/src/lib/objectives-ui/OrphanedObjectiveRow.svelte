<script lang="ts">
  import { enhance } from '$app/forms';
  import { page } from '$app/state';
  import type { OrphanedObjective } from '#lib/api/objectives-contracts.ts';
  import { OrphanActions } from '#lib/objectives/orphans/orphan-actions.ts';
  import type { OrphanTarget } from '#lib/objectives/orphans/orphan-targets.ts';
  import { OrphanWording } from '#lib/objectives/orphans/orphan-wording.ts';
  import OrphanMovePicker from '#lib/objectives-ui/OrphanMovePicker.svelte';

  let {
    orphan,
    targets,
  }: { orphan: OrphanedObjective; targets: OrphanTarget[] } = $props();

  let title = $derived(OrphanWording.title(orphan));
  let held = $derived(OrphanWording.held(orphan));

  let failure = $derived.by(() => {
    const result = OrphanActions.result(page.form);
    return result !== null &&
      result.id === orphan.id &&
      result.action !== 'reparent'
      ? result.message
      : null;
  });
</script>

<li class="orphan" id={`orphan-${orphan.id}`} data-orphan={orphan.id}>
  <div class="text">
    <h4>
      {#if orphan.url === null}
        {title}
      {:else}
        <a href={orphan.url} target="_blank" rel="noreferrer">
          {title}<span class="visually-hidden"> (opens GitHub)</span>
        </a>
      {/if}
    </h4>
    <p class="held">
      {held.length > 0 ? held.join(' · ') : 'Nothing set in Dash'}
    </p>
    {#if orphan.kept}
      <p class="kept">Left as it is</p>
    {/if}
  </div>
  <div class="actions">
    <form method="POST" action="?/orphan" use:enhance>
      <input type="hidden" name="nodeId" value={orphan.id} />
      <input type="hidden" name="action" value="delete" />
      <button type="submit" class="button danger">
        Delete<span class="visually-hidden"> {title}</span>
      </button>
    </form>
    <OrphanMovePicker nodeId={orphan.id} {title} {targets} />
    {#if !orphan.kept}
      <form method="POST" action="?/orphan" use:enhance>
        <input type="hidden" name="nodeId" value={orphan.id} />
        <input type="hidden" name="action" value="keep" />
        <button type="submit" class="button">
          Leave as is<span class="visually-hidden"> {title}</span>
        </button>
      </form>
    {/if}
  </div>
  {#if failure !== null}
    <p class="failure" role="alert">{failure}</p>
  {/if}
</li>

<style>
  .orphan {
    display: grid;
    gap: var(--space-3);
    padding: var(--space-4) var(--density-row-inline);
    scroll-margin-top: var(--space-6);
  }

  .orphan:not(:first-child) {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .orphan:target {
    background: var(--warn-surface);
  }

  .text {
    display: grid;
    gap: var(--space-1);
    min-width: 0;
  }

  h4 {
    overflow-wrap: anywhere;
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-semibold);
  }

  h4 a {
    color: var(--ink);
    text-decoration: none;
  }

  h4 a:hover {
    text-decoration: underline;
  }

  .held,
  .kept {
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }

  .button {
    min-height: var(--touch-target);
    padding: 0 var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  .button:hover {
    border-color: var(--ink-muted);
  }

  .danger {
    color: var(--bad);
  }

  .failure {
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background: var(--bad-surface);
    color: var(--bad);
    font-size: var(--font-size-sm);
  }

  @media (width < 40rem) {
    .actions > :global(*),
    .actions form {
      flex: 1 1 100%;
    }

    .button {
      width: 100%;
    }
  }
</style>
