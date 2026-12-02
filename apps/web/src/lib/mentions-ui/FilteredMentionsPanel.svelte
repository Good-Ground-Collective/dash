<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import type { MentionClassificationClient } from '#lib/api/mentions/mention-classification.ts';
  import type {
    FilteredMention,
    FilteredMentions,
  } from '#lib/api/mentions/mention-contracts.ts';
  import { MentionWording } from '#lib/mentions/mention-wording.ts';

  let { client }: { client: MentionClassificationClient } = $props();

  let filtered = $state<FilteredMentions | null>(null);
  let failed = $state(false);
  let busyId = $state<string | null>(null);

  const refresh = async (): Promise<void> => {
    try {
      filtered = await client.readFiltered();
      failed = false;
    } catch {
      failed = true;
    }
  };

  const choose = async (mention: FilteredMention): Promise<void> => {
    busyId = mention.id;
    try {
      const changed = await client.choose({
        id: mention.id,
        decision: MentionWording.action(mention).decision,
      });
      if (filtered !== null) {
        filtered = {
          ...filtered,
          mentions: filtered.mentions.map((held) =>
            held.id === changed.id ? changed : held,
          ),
        };
      }
      failed = false;
    } catch {
      failed = true;
    } finally {
      busyId = null;
    }
  };

  $effect(() => {
    void refresh();
  });
</script>

<section class="panel" aria-labelledby="filtered-mentions-title">
  <header>
    <h2 id="filtered-mentions-title">Filtered mentions</h2>
    <p class="muted">
      Dash asks OpenAI whether each comment that names you asks you something or
      needs your decision or action. Those that do, at 70% or more, appear in
      Needs you, most urgent first. Here is everything it judged, so you can
      check its calls. Your choice is kept, even if the comment is edited.
    </p>
  </header>

  {#if failed}
    <p class="auth-error" role="alert">{MentionWording.unavailable()}</p>
  {/if}

  {#if filtered === null}
    {#if !failed}
      <p class="muted">Loading…</p>
    {/if}
  {:else if filtered.mentions.length === 0}
    <p class="muted">No mention has been judged yet.</p>
  {:else}
    <ul class="mentions">
      {#each filtered.mentions as mention (mention.id)}
        <li class="mention" data-shown={mention.shown}>
          <p class="line">
            <span class="status">{MentionWording.status(mention)}</span>
            <span class="author">{mention.author}</span>
          </p>
          <p class="excerpt">{mention.excerpt}</p>
          <p class="muted small">{mention.subject}</p>
          <p class="muted small">{MentionWording.verdict(mention)}</p>
          <p class="actions">
            <button
              class="auth-button quiet"
              type="button"
              disabled={busyId === mention.id}
              onclick={() => choose(mention)}
            >
              {MentionWording.action(mention).label}
            </button>
            <a
              class="open"
              href={mention.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open on {mention.provider === 'jira' ? 'Jira' : 'GitHub'}
            </a>
          </p>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .panel {
    display: grid;
    gap: var(--space-4);
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    overflow-wrap: anywhere;
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .small {
    font-size: var(--font-size-xs);
  }

  .mentions {
    display: grid;
    gap: 0;
    list-style: none;
    margin: 0;
    padding: 0;
  }

  .mention {
    display: grid;
    gap: var(--space-1);
    padding: var(--space-3) 0;
  }

  .mention:not(:first-child) {
    border-top: var(--border-hairline) solid var(--line);
  }

  .line {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    align-items: center;
  }

  .status {
    padding: var(--space-1) var(--space-2);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
  }

  .mention[data-shown='true'] .status {
    background: var(--warn-surface);
    color: var(--warn);
  }

  .author {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .excerpt {
    overflow-wrap: anywhere;
    font-size: var(--font-size-sm);
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
    align-items: center;
    margin-top: var(--space-1);
  }

  .open {
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-medium);
    color: var(--ink);
  }
</style>
