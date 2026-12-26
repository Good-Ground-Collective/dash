<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { GithubConnectionKinds } from '#lib/api/github-connection-kinds/github-connection-kinds.ts';
  import type { GithubFeedConnection } from '#lib/api/github-feed-contracts.ts';
  import { MissionControlError } from '#lib/api/mission-control-error.ts';
  import type { ReviewBotList } from '#lib/api/review-bots/review-bots-contracts.ts';
  import type { ReviewBotsClient } from '#lib/api/review-bots/review-bots.ts';
  import { ReviewBotEntries } from '#lib/review-bots/review-bot-entries.ts';
  import { getConnectionManagement } from '#lib/workspaces/connection-management-context.ts';

  let {
    connection,
    client,
  }: {
    connection: Pick<GithubFeedConnection, 'id' | 'accountLogin' | 'kind'>;
    client: ReviewBotsClient;
  } = $props();

  const management = getConnectionManagement();

  let list = $state<ReviewBotList | null>(null);
  let draft = $state('');
  let message = $state<string | null>(null);
  let busy = $state(false);

  const failure = (error: unknown): string =>
    ReviewBotEntries.failure(
      error instanceof MissionControlError ? error.status : null,
    );

  const save = async (logins: readonly string[]): Promise<boolean> => {
    busy = true;
    try {
      list = await client.replace({ connectionId: connection.id, logins });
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
    if (list === null) return;
    const next = ReviewBotEntries.adding({
      logins: list.logins,
      input: draft,
    });
    if (next.outcome === 'blank') {
      message = 'Type the bot’s GitHub login.';
    } else if (next.outcome === 'listed') {
      message = `${next.login} is already listed.`;
    } else if (await save(next.logins)) {
      draft = '';
    }
  };

  const remove = async (login: string): Promise<void> => {
    if (list === null) return;
    await save(ReviewBotEntries.removing({ logins: list.logins, login }));
  };

  $effect(() => {
    const connectionId = connection.id;
    void client.read({ connectionId }).then(
      (next) => {
        list = next;
        message = null;
      },
      (error: unknown) => {
        message = failure(error);
      },
    );
  });
</script>

<section class="panel" aria-labelledby="review-bots-{connection.id}">
  <header>
    <h2 id="review-bots-{connection.id}">{connection.accountLogin}</h2>
    <p class="muted">{GithubConnectionKinds.label(connection.kind)}</p>
  </header>

  {#if list === null}
    {#if message === null}
      <p class="muted">Loading…</p>
    {/if}
  {:else}
    <p class="muted" role="status">
      {ReviewBotEntries.provenance({
        saved: list.saved,
        count: list.logins.length,
      })}
    </p>

    {#if list.logins.length > 0}
      <ul class="list" aria-label="Review bots of {connection.accountLogin}">
        {#each list.logins as login (login)}
          <li>
            <code class="login">{login}</code>
            {#if management.allowed}
              <button
                type="button"
                class="auth-button quiet remove"
                disabled={busy}
                onclick={() => remove(login)}
              >
                Remove<span class="visually-hidden">
                  review bot {login} from {connection.accountLogin}
                </span>
              </button>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    {#if management.allowed}
      <form class="add" onsubmit={add}>
        <div class="auth-field">
          <label for="review-bot-{connection.id}">Bot login</label>
          <input
            id="review-bot-{connection.id}"
            class="mono"
            bind:value={draft}
            placeholder="acme-review-bot"
            autocomplete="off"
            autocapitalize="off"
            spellcheck="false"
            aria-invalid={message !== null}
          />
        </div>
        <button type="submit" class="auth-button" disabled={busy}>
          Add review bot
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

  .login {
    flex: 1 1 10rem;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .auth-button.remove {
    min-height: var(--touch-target);
  }

  .add {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-3);
  }

  .add .auth-field {
    flex: 1 1 14rem;
  }

  @media (width < 40rem) {
    .add .auth-button,
    .auth-button.remove {
      flex: 1 1 100%;
    }
  }
</style>
