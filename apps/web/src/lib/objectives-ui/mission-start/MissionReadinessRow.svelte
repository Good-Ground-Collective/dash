<script lang="ts">
  import '#lib/auth-ui/auth-form.css';
  import AgentTonePill from '#lib/agents-ui/AgentTonePill.svelte';
  import SwitchButton from '#lib/switch-ui/SwitchButton.svelte';
  import RepositorySelect from '#lib/repository-picker-ui/select/RepositorySelect.svelte';
  import TaskBenchSelect from '#lib/tasks-ui/TaskBenchSelect.svelte';
  import type { MissionReadinessRowState } from '#lib/objectives/mission-start/mission-start-draft.svelte.ts';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import {
    MissionStartWording,
    type ReadinessFix,
  } from '#lib/objectives/mission-start/mission-start-wording.ts';

  let {
    row,
    fix,
    timeZone,
    host,
    bench,
    preparation,
    repository,
  }: {
    row: MissionReadinessRowState;
    fix: ReadinessFix | null;
    timeZone: string | undefined;
    /** The person's agreement to a host run, and whether readiness is being asked again. */
    host: {
      confirmed: boolean;
      checking: boolean;
      confirm: (confirmed: boolean) => void;
    };
    bench: {
      benches: TaskBenchChoices | null;
      picked: string;
      pick: (benchId: string) => void;
    };
    /** The preparation chat to offer in the ticket row, `null` for none. */
    preparation: {
      formId: string;
      disabled: boolean;
    } | null;
    /** The repository list in the GitHub row, `null` when none is to be picked. */
    repository: {
      workspaceId: string | null;
      repositories: string[] | null;
      suggested: string[];
      picked: string;
      pick: (repository: string) => void;
    } | null;
  } = $props();

  const id = $derived(row.id);
  const check = $derived(row.check);
  const marked = $derived(
    id === 'host' && check !== null && check.status !== 'pass',
  );
  const confirmable = $derived(marked && check?.status === 'warn');
  const picker = $derived(id === 'github' ? repository : null);
  const fixable = $derived(
    check?.status === 'fail' ||
      (check?.status === 'warn' && fix?.onWarning === true),
  );
  const textId = $derived(`readiness-${id}-detail`);
  const switchId = $derived(`readiness-${id}-switch`);
</script>

{#snippet fixLink()}
  {#if fix !== null}
    <a
      class="auth-button quiet small"
      href={fix.href}
      target={fix.external ? '_blank' : undefined}
      rel={fix.external ? 'noreferrer' : undefined}
    >
      {fix.label}
    </a>
  {/if}
{/snippet}

<li data-check={id} data-status={check?.status}>
  {#if check !== null}
    <span class="text" id={textId}>
      {MissionStartWording.checkText(check, timeZone)}
    </span>
  {/if}
  <div class="actions">
    {#if check !== null}
      {@const pill = MissionStartWording.pill(check.status)}
      <div class="pills">
        {#if marked}
          <AgentTonePill
            label={MissionStartWording.HOST_PILL}
            tone={confirmable ? 'warn' : 'muted'}
          />
        {/if}
        {#if !confirmable}
          <AgentTonePill label={pill.label} tone={pill.tone} />
        {/if}
      </div>
    {/if}
    {#if id === 'bench' || picker !== null}
      <div class="choice">
        <div class="picker">
          {#if picker === null}
            <TaskBenchSelect
              id="mission-bench"
              benches={bench.benches}
              hints={false}
              labelHidden
              describedBy={check === null ? undefined : textId}
              bind:picked={() => bench.picked, (benchId) => bench.pick(benchId)}
            />
          {:else}
            <RepositorySelect
              id="mission-repository"
              workspaceId={picker.workspaceId}
              repositories={picker.repositories}
              suggested={picker.suggested}
              labelHidden
              describedBy={check === null ? undefined : textId}
              bind:picked={
                () => picker.picked, (fullName) => picker.pick(fullName)
              }
            />
          {/if}
        </div>
        {#if fixable}
          {@render fixLink()}
        {/if}
      </div>
    {:else if id === 'breakdown' && preparation !== null}
      <div class="choice presses">
        {@render fixLink()}
        <button
          type="submit"
          class="auth-button small"
          form={preparation.formId}
          disabled={preparation.disabled}
        >
          {MissionStartWording.PREPARE}
        </button>
      </div>
    {:else if fixable}
      {@render fixLink()}
    {:else if confirmable}
      <div class="confirm">
        <label for={switchId}>{MissionStartWording.HOST_SWITCH}</label>
        <SwitchButton
          id={switchId}
          type="button"
          on={host.confirmed}
          aria-label={MissionStartWording.HOST_SWITCH_NAME}
          aria-describedby={textId}
          aria-disabled={host.checking}
          onclick={() => host.confirm(!host.confirmed)}
        />
      </div>
    {/if}
  </div>
</li>

<style>
  li {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
  }

  .text {
    font-size: var(--font-size-sm);
    overflow-wrap: anywhere;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
  }

  .pills {
    display: flex;
    gap: var(--space-2);
  }

  .choice {
    display: flex;
    flex: 1 1 12rem;
    justify-content: flex-end;
    align-items: center;
    gap: var(--space-2);
  }

  .picker {
    flex: 1;
    min-width: 0;
    max-width: 18rem;
  }

  .presses {
    flex: 1 1 auto;
    flex-wrap: wrap;
  }

  button:disabled {
    cursor: not-allowed;
  }

  .confirm {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    margin-left: auto;
  }

  label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
    cursor: pointer;
  }

  a {
    flex-shrink: 0;
    text-decoration: none;
  }
</style>
