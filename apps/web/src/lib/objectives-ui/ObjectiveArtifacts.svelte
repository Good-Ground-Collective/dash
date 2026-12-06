<script lang="ts">
  import type { ObjectiveArtifact } from '#lib/objectives/objective-detail.ts';

  let { artifacts }: { artifacts: ObjectiveArtifact[] } = $props();
</script>

<section
  class="artifacts"
  aria-labelledby="artifacts-title"
  data-part="objective-artifacts"
>
  <h2 id="artifacts-title">Artifacts</h2>
  {#if artifacts.length === 0}
    <div class="empty">
      <span class="frame" aria-hidden="true"></span>
      <p>
        None yet. When an agent working on this objective’s tickets publishes
        one, it shows here with its comments.
      </p>
    </div>
  {:else}
    <ul class="list">
      {#each artifacts as artifact (artifact.id)}
        <li>
          <a href={artifact.href}>{artifact.title}</a>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .artifacts {
    display: grid;
    gap: var(--space-2);
    min-width: 0;
    padding: var(--space-4) var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-family: var(--font-display);
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .empty {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    font-size: var(--font-size-sm);
    color: var(--ink-muted);
  }

  .frame {
    flex: none;
    box-sizing: border-box;
    width: 4.5rem;
    height: 3rem;
    border: var(--border-hairline) dashed var(--ink-muted);
    border-radius: var(--radius-control);
  }

  .list {
    display: grid;
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .list a {
    display: flex;
    align-items: center;
    min-height: var(--touch-target);
    overflow-wrap: anywhere;
    color: var(--ink);
  }
</style>
