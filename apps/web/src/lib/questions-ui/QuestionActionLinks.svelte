<script lang="ts">
  import type { QuestionActionLink } from '#lib/questions/question-actions.ts';

  /** The pages the agent asks the person to open, as buttons that each open in a new tab. They only open a page and never answer the question. */
  let { actions }: { actions: QuestionActionLink[] } = $props();
</script>

<ul class="actions" data-part="question-actions">
  {#each actions as action, index (index)}
    <li>
      <a
        class="action"
        data-part="question-action"
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
      >
        <span class="label">{action.label}</span>
        <span class="visually-hidden">(opens in a new tab)</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M7 17 17 7M8 7h9v9" />
        </svg>
      </a>
    </li>
  {/each}
</ul>

<style>
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li {
    min-width: 0;
    max-width: 100%;
  }

  .action {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    box-sizing: border-box;
    min-width: 0;
    max-width: 100%;
    min-height: var(--touch-target);
    padding: 0 var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--surface);
    color: var(--ink);
    font: inherit;
    font-weight: var(--font-weight-medium);
    text-decoration: none;
  }

  .label {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .action svg {
    flex: none;
    width: 0.875rem;
    height: 0.875rem;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
  }
</style>
