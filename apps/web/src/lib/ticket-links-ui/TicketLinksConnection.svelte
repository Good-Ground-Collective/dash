<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { GithubConnectionKinds } from '#lib/api/github-connection-kinds/github-connection-kinds.ts';
  import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';
  import { MissionControlError } from '#lib/api/mission-control-error.ts';
  import type { TicketLinksClient } from '#lib/api/ticket-links/ticket-links.ts';
  import type { TicketLinkRule } from '#lib/api/ticket-links/ticket-links-contracts.ts';
  import { TicketLinkEntries } from '#lib/ticket-links/ticket-link-entries.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    connection,
    client,
  }: {
    connection: Pick<GithubFeedConnection, 'id' | 'accountLogin' | 'kind'>;
    client: TicketLinksClient;
  } = $props();

  const management = getConnectionManagement();

  let rules = $state<TicketLinkRule[] | null>(null);
  let prefix = $state('');
  let urlTemplate = $state('');
  let attempted = $state(false);
  let message = $state<string | null>(null);
  let busy = $state(false);

  const problems = $derived(
    TicketLinkEntries.problems({
      draft: { prefix, urlTemplate },
      existing: rules ?? [],
    }),
  );
  const preview = $derived(TicketLinkEntries.preview({ prefix, urlTemplate }));

  const failure = (error: unknown): string =>
    TicketLinkEntries.failure(
      error instanceof MissionControlError
        ? { status: error.status, code: error.code }
        : { status: null, code: null },
    );

  const change = async (
    action: () => Promise<{ rules: TicketLinkRule[] }>,
  ): Promise<boolean> => {
    busy = true;
    try {
      rules = (await action()).rules;
      message = null;
      return true;
    } catch (error) {
      message = failure(error);
      return false;
    } finally {
      busy = false;
    }
  };

  const add = async (event: SubmitEvent): Promise<void> => {
    event.preventDefault();
    attempted = true;
    if (problems.prefix !== null || problems.urlTemplate !== null) return;
    const saved = await change(() =>
      client.add({
        connectionId: connection.id,
        prefix: prefix.trim(),
        urlTemplate: urlTemplate.trim(),
      }),
    );
    if (saved) {
      prefix = '';
      urlTemplate = '';
      attempted = false;
    }
  };

  const remove = async (ruleId: string): Promise<void> => {
    await change(() => client.remove({ connectionId: connection.id, ruleId }));
  };

  $effect(() => {
    const connectionId = connection.id;
    void client.read({ connectionId }).then(
      (next) => {
        rules = next.rules;
        message = null;
      },
      (error: unknown) => {
        message = failure(error);
      },
    );
  });
</script>

<section class="panel" aria-labelledby="ticket-links-{connection.id}">
  <header>
    <h2 id="ticket-links-{connection.id}">{connection.accountLogin}</h2>
    <p class="muted">{GithubConnectionKinds.label(connection.kind)}</p>
  </header>

  {#if rules === null}
    {#if message === null}
      <p class="muted">Loading…</p>
    {/if}
  {:else}
    <p class="muted" role="status">{TicketLinkEntries.summary(rules.length)}</p>

    {#if rules.length > 0}
      <ul class="list" aria-label="Ticket links of {connection.accountLogin}">
        {#each rules as rule (rule.id)}
          <li>
            <div class="rule">
              <code class="prefix">{rule.prefix}</code>
              <code class="template">{rule.urlTemplate}</code>
            </div>
            {#if management.allowed}
              <button
                type="button"
                class="auth-button quiet remove"
                disabled={busy}
                onclick={() => remove(rule.id)}
              >
                Remove<span class="visually-hidden">
                  ticket link {rule.prefix} from {connection.accountLogin}
                </span>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if management.allowed}
      <form class="add" onsubmit={add} novalidate>
        <div class="auth-field">
          <label for="ticket-prefix-{connection.id}">Ticket prefix</label>
          <input
            id="ticket-prefix-{connection.id}"
            class="mono"
            bind:value={prefix}
            placeholder="ABC-"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            aria-invalid={attempted && problems.prefix !== null}
            aria-describedby="ticket-prefix-error-{connection.id}"
          />
          {#if attempted && problems.prefix !== null}
            <p
              class="auth-error"
              id="ticket-prefix-error-{connection.id}"
              role="alert"
            >
              {problems.prefix}
            </p>
          {/if}
        </div>

        <div class="auth-field">
          <label for="ticket-template-{connection.id}">Ticket address</label>
          <input
            id="ticket-template-{connection.id}"
            class="mono"
            bind:value={urlTemplate}
            placeholder="https://example.atlassian.net/browse/ABC-&lt;num&gt;"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            aria-invalid={attempted && problems.urlTemplate !== null}
            aria-describedby="ticket-template-error-{connection.id}"
          />
          {#if attempted && problems.urlTemplate !== null}
            <p
              class="auth-error"
              id="ticket-template-error-{connection.id}"
              role="alert"
            >
              {problems.urlTemplate}
            </p>
          {/if}
        </div>

        <p class="preview muted" aria-live="polite">
          {#if preview !== null}
            <span class="visually-hidden">Preview: </span><code>{preview}</code>
          {:else}
            Type a prefix and an address to preview a ticket link.
          {/if}
        </p>

        <button type="submit" class="auth-button" disabled={busy}>
          Add ticket link
        </button>
      </form>
    {/if}
  {/if}

  {#if message !== null}
    <p class="auth-error" role="alert">{message}</p>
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
    overflow-wrap: anywhere;
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  code {
    font-family: var(--font-mono);
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .list {
    margin: 0;
    padding: 0;
    list-style: none;
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .rule {
    display: grid;
    flex: 1 1 14rem;
    gap: var(--space-1);
    min-width: 0;
  }

  .prefix {
    font-weight: var(--font-weight-medium);
  }

  .template {
    color: var(--ink-muted);
  }

  .auth-button.remove {
    min-height: var(--touch-target);
  }

  .add {
    display: grid;
    gap: var(--space-3);
  }

  .preview {
    min-width: 0;
  }

  .add .auth-button {
    justify-self: start;
  }

  @media (width < 40rem) {
    .add .auth-button,
    .auth-button.remove {
      justify-self: stretch;
      flex: 1 1 100%;
    }
  }
</style>
