<script lang="ts">
  import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';
  import { PermissionExpiry } from '#lib/questions/permission/permission-expiry.ts';
  import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';
  import { QuestionWording } from '#lib/questions/question-wording.ts';
  import QuestionAsker from '#lib/questions-ui/QuestionAsker.svelte';

  /** One permission ask: who asked, the tool, the full command as plain text in a code block, the directory it would run in, the reason the agent gave, and the time left to answer. The agent wrote all of it, so none of it is read as markup. */
  let {
    question,
    now,
    clock,
    struck = false,
  }: {
    question: OpenQuestion;
    /** The time the byline counts from, which moves a minute at a time. */
    now: Date;
    /** The time the countdown counts from, which moves every second. */
    clock: Date;
    /** Whether the ask ended with nobody waiting on it, so the command reads as struck through. */
    struck?: boolean;
  } = $props();

  let agent = $derived(QuestionWording.agent(question));
  let permission = $derived(question.ask.permission);
  let left = $derived(
    permission === undefined
      ? ''
      : PermissionExpiry.timeLeft({
          expiresAt: permission.expiresAt,
          now: clock,
        }),
  );
  let expired = $derived(
    permission !== undefined &&
      PermissionExpiry.isPast({ expiresAt: permission.expiresAt, now: clock }),
  );
</script>

{#if permission !== undefined}
  <article class="card" aria-label={PermissionWording.label(agent)}>
    <QuestionAsker {question} {now} />

    <div class="request">
      <h3 class="heading">
        {PermissionWording.heading({ agent, tool: permission.tool })}
      </h3>
      <p class="left" data-part="permission-left" data-expired={expired}>
        <time datetime={permission.expiresAt.toISOString()}>{left}</time>
      </p>
    </div>

    <pre
      class="command"
      data-part="permission-command"
      data-struck={struck}><code>{permission.command}</code></pre>

    <dl class="facts">
      <div>
        <dt>Tool</dt>
        <dd data-part="permission-tool">{permission.tool}</dd>
      </div>
      <div>
        <dt>Directory</dt>
        <dd class="mono" data-part="permission-cwd">{permission.cwd}</dd>
      </div>
      {#if permission.reason !== undefined && permission.reason !== ''}
        <div>
          <dt>Reason</dt>
          <dd data-part="permission-reason">{permission.reason}</dd>
        </div>
      {/if}
    </dl>

    {#if question.ask.mayAnswer}
      <p class="scope">{PermissionWording.SCOPE}</p>
    {/if}
  </article>
{/if}

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    min-width: 0;
  }

  .request {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-1) var(--space-3);
  }

  .heading {
    min-width: 0;
    font-size: var(--font-size-lg);
    font-weight: 700;
    overflow-wrap: anywhere;
  }

  .left {
    flex: none;
    padding: 1px var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-pill);
    background: var(--faint);
    font-family: var(--font-mono);
    font-size: var(--font-size-xs);
    color: var(--ink);
  }

  .left[data-expired='true'] {
    border-color: var(--warn);
    background: var(--warn-surface);
    font-weight: var(--font-weight-semibold);
  }

  .command {
    margin: 0;
    padding: var(--space-3) var(--space-4);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    background: var(--faint);
    color: var(--ink);
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .command code {
    font: inherit;
  }

  .command[data-struck='true'] {
    color: var(--ink-muted);
    text-decoration: line-through;
  }

  .facts {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: 0;
  }

  .facts div {
    display: grid;
    grid-template-columns: 6rem minmax(0, 1fr);
    gap: var(--space-3);
  }

  dt {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  dd {
    margin: 0;
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .mono {
    font-family: var(--font-mono);
  }

  .scope {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  @media (width < 40rem) {
    .facts div {
      grid-template-columns: minmax(0, 1fr);
      gap: 0;
    }
  }
</style>
