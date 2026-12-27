<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import { enhance } from '$app/forms';
  import ToggleSwitch from '#lib/agent-profiles-ui/ToggleSwitch.svelte';
  import { PendingSaveSvelte } from '#lib/agent-profiles/pending-save.svelte.ts';
  import type { BenchSettings } from '#lib/api/benches/bench-settings-contracts.ts';
  import { samplingIntervalLimits } from '#lib/benches/bench-settings-forms.ts';
  import { BenchSettingsView } from '#lib/benches/bench-settings-view.ts';
  import SolidIcon from '#lib/shell/SolidIcon.svelte';

  let {
    bench,
    viewerId,
    message,
    messageSetting = undefined,
    linkToBench = false,
    title = undefined,
  }: {
    bench: BenchSettings;
    viewerId: string | null;
    message: string | null;
    /** `personal` draws `message` beside the Personal switch rather than at the foot of the panel. */
    messageSetting?: 'personal' | undefined;
    /** Points to the bench's page, where its harness versions and updates are, for a panel shown away from it. */
    linkToBench?: boolean;
    /** The panel's heading, for a page that already names the bench. The bench's name otherwise. */
    title?: string | undefined;
  } = $props();

  const view = $derived(new BenchSettingsView({ settings: bench }));
  const titleId = $derived(`bench-${bench.benchId}-title`);
  const nameFieldId = $derived(`bench-${bench.benchId}-name`);
  const secondsFieldId = $derived(`bench-${bench.benchId}-seconds`);
  const personalSave = new PendingSaveSvelte();
</script>

<section class="panel" aria-labelledby={titleId}>
  <header>
    <h2 id={titleId}>{title ?? bench.name}</h2>
    <p class="muted">
      <code>{bench.benchId}</code>
      {#if view.osLabel !== null}· {view.osLabel}{/if}
    </p>
    <div class="sharing">
      <span class="pill">
        <SolidIcon name={bench.personal ? 'lock' : 'people'} />
        {view.personalLabel}
      </span>
      {#if view.viewerIsPairer(viewerId)}
        <ToggleSwitch
          action="?/personal"
          label="Personal bench {bench.name}"
          name="personal"
          fields={{ benchId: bench.benchId }}
          on={bench.personal}
          busy={personalSave.busy}
          submit={personalSave.submit}
        />
      {/if}
    </div>
    {#if message !== null && messageSetting === 'personal'}
      <p class="auth-error" role="alert">{message}</p>
    {/if}
  </header>

  <div class="block">
    <h3>Processes to watch</h3>
    {#if view.watching.length === 0}
      <p class="muted">
        {view.osLabel === null
          ? 'Nothing added yet.'
          : 'This bench watches no processes.'}
      </p>
    {:else}
      <ul class="list" aria-label="Processes {bench.name} watches">
        {#each view.watching as process (process.name)}
          <li>
            <code class="name">{process.name}</code>
            {#if process.origin === 'added'}
              <span class="tag">added</span>
            {/if}
            <form method="POST" action="?/change" use:enhance>
              <input type="hidden" name="benchId" value={bench.benchId} />
              <input type="hidden" name="intent" value="remove" />
              <input type="hidden" name="name" value={process.name} />
              <button type="submit" class="auth-button quiet action">
                Remove<span class="visually-hidden">
                  {process.name} from {bench.name}
                </span>
              </button>
            </form>
          </li>
        {/each}
      </ul>
    {/if}

    {#if view.skipped.length > 0}
      <h3>Skipped defaults</h3>
      <ul class="list" aria-label="Default processes {bench.name} skips">
        {#each view.skipped as name (name)}
          <li>
            <code class="name">{name}</code>
            <form method="POST" action="?/change" use:enhance>
              <input type="hidden" name="benchId" value={bench.benchId} />
              <input type="hidden" name="intent" value="restore" />
              <input type="hidden" name="name" value={name} />
              <button type="submit" class="auth-button quiet action">
                Watch again<span class="visually-hidden">
                  {name} on {bench.name}
                </span>
              </button>
            </form>
          </li>
        {/each}
      </ul>
    {/if}

    <form class="row" method="POST" action="?/change" use:enhance>
      <input type="hidden" name="benchId" value={bench.benchId} />
      <input type="hidden" name="intent" value="add" />
      <div class="auth-field grow">
        <label for={nameFieldId}>Process name</label>
        <input
          id={nameFieldId}
          name="name"
          class="mono"
          placeholder="ollama"
          maxlength="256"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          required
        />
      </div>
      <button type="submit" class="auth-button">Add process</button>
    </form>

    <form class="reset" method="POST" action="?/change" use:enhance>
      <input type="hidden" name="benchId" value={bench.benchId} />
      <input type="hidden" name="intent" value="reset" />
      <button
        type="submit"
        class="auth-button quiet"
        disabled={!view.changesWatchList}
      >
        {view.resetLabel}
      </button>
    </form>
  </div>

  <div class="block">
    <h3>Sampling interval</h3>
    <p class="muted">{view.intervalSummary}</p>
    <form class="row" method="POST" action="?/change" use:enhance>
      <input type="hidden" name="benchId" value={bench.benchId} />
      <input type="hidden" name="intent" value="interval" />
      <div class="auth-field grow">
        <label for={secondsFieldId}>Seconds between samples</label>
        <input
          id={secondsFieldId}
          name="seconds"
          type="number"
          inputmode="numeric"
          min={samplingIntervalLimits.min}
          max={samplingIntervalLimits.max}
          step="1"
          placeholder={String(bench.defaults.samplingIntervalSeconds)}
          value={bench.overrides.samplingIntervalSeconds ?? ''}
        />
      </div>
      <button type="submit" class="auth-button">Save interval</button>
    </form>
  </div>

  {#if linkToBench}
    <p class="muted">
      Harness versions and updates are on the
      <a href={`/benches/${encodeURIComponent(bench.benchId)}`}>
        Benches page<span class="visually-hidden"> for {bench.name}</span>
      </a>.
    </p>
  {/if}

  {#if message !== null && messageSetting === undefined}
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
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
    overflow-wrap: anywhere;
  }

  h3 {
    font-size: var(--font-size-md);
    font-weight: var(--font-weight-medium);
  }

  .muted {
    color: var(--ink-muted);
  }

  header .muted {
    margin-top: var(--space-1);
  }

  .sharing {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch-target);
    margin-top: var(--space-2);
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-1) var(--space-3);
    border-radius: var(--radius-pill);
    background: var(--faint);
    color: var(--ink-muted);
    font-size: var(--font-size-xs);
    font-weight: var(--font-weight-semibold);
    white-space: nowrap;
  }

  .block {
    display: grid;
    gap: var(--space-3);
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
    gap: var(--space-3);
    padding: var(--density-row-block) var(--density-row-inline);
  }

  li + li {
    border-top: var(--border-divider) solid var(--line-divider);
  }

  .name {
    flex: 1 1 8rem;
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--font-weight-medium);
  }

  .tag {
    color: var(--ink-muted);
    font-size: var(--font-size-sm);
  }

  .action {
    min-height: var(--touch-target);
  }

  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: var(--space-3);
  }

  .grow {
    flex: 1 1 14rem;
  }

  @media (width < 40rem) {
    .row .auth-button,
    .reset .auth-button {
      flex: 1 1 100%;
      width: 100%;
    }
  }
</style>
