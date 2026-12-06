<script lang="ts">
  import { Dialog, RadioGroup } from 'bits-ui';
  import {
    type NewServiceAccount,
    type SelectableApiKeyScope,
    selectableApiKeyScopeSchema,
    type ServiceAccountKind,
    serviceAccountKindSchema,
  } from '#lib/api/service-account-contracts.ts';
  import ScopePicker from '#lib/service-accounts-ui/ScopePicker.svelte';

  let {
    open = $bindable(false),
    busy,
    error,
    onCreate,
  }: {
    open: boolean;
    busy: boolean;
    /** Why Mission Control refused the last create. The dialog stays open with what was typed. */
    error: string | null;
    onCreate: (input: NewServiceAccount) => void;
  } = $props();

  /** What a bench or agent reports with. Serving artifacts is for infrastructure, so it starts unchecked. */
  const defaultScopes: readonly SelectableApiKeyScope[] = [
    'heartbeat:write',
    'telemetry:write',
  ];

  /** What infrastructure such as the artifact origin starts with: it reports nothing, so no heartbeats or telemetry. */
  const serviceScopes: readonly SelectableApiKeyScope[] = ['artifact:serve'];

  const kinds: readonly {
    value: ServiceAccountKind;
    label: string;
    detail: string;
  }[] = [
    {
      value: 'bench',
      label: 'Bench',
      detail:
        'One machine. Reports for any agent on it. The key never expires.',
    },
    {
      value: 'agent',
      label: 'Agent',
      detail:
        'An agent away from a bench, like CI. Reports only as itself. The key expires after 90 days.',
    },
    {
      value: 'service',
      label: 'Service',
      detail:
        'Infrastructure, like the artifact origin. Not a bench or an agent, so it never shows in the sidebar. The key never expires.',
    },
  ];

  let kind = $state<ServiceAccountKind>('bench');
  let name = $state('');
  let identifier = $state('');
  let description = $state('');
  let scopes = $state<string[]>([...defaultScopes]);

  let chosenScopes: SelectableApiKeyScope[] = $derived(
    selectableApiKeyScopeSchema.options.filter((scope) =>
      scopes.includes(scope),
    ),
  );

  const chooseKind = (next: ServiceAccountKind): void => {
    kind = next;
    scopes = [...(next === 'service' ? serviceScopes : defaultScopes)];
  };

  const namePlaceholders = {
    bench: 'Studio Mac',
    agent: 'CI reviewer',
    service: 'Artifact origin',
  } as const satisfies Record<ServiceAccountKind, string>;

  const descriptionPlaceholders = {
    bench: 'The desk machine',
    agent: 'Reviews pull requests in GitHub Actions',
    service: 'Serves artifacts to the browser',
  } as const satisfies Record<ServiceAccountKind, string>;

  const reset = (): void => {
    kind = 'bench';
    name = '';
    identifier = '';
    description = '';
    scopes = [...defaultScopes];
  };

  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const details = {
      name: name.trim(),
      description: description.trim(),
      scopes: chosenScopes,
    };
    if (kind === 'bench') {
      onCreate({ kind, benchId: identifier.trim(), ...details });
    } else if (kind === 'agent') {
      onCreate({ kind, agentName: identifier.trim(), ...details });
    } else {
      onCreate({ kind, ...details });
    }
  };

  $effect(() => {
    if (!open) reset();
  });
</script>

<Dialog.Root bind:open>
  <Dialog.Trigger>
    {#snippet child({ props })}
      <button {...props} class="auth-button">New service account</button>
    {/snippet}
  </Dialog.Trigger>
  <Dialog.Portal>
    <Dialog.Overlay>
      {#snippet child({ props })}
        <div {...props} class="scrim"></div>
      {/snippet}
    </Dialog.Overlay>
    <Dialog.Content>
      {#snippet child({ props })}
        <div {...props} class="dialog">
          <Dialog.Title>
            {#snippet child({ props: titleProps })}
              <h2 {...titleProps}>New service account</h2>
            {/snippet}
          </Dialog.Title>
          <Dialog.Description>
            {#snippet child({ props: descriptionProps })}
              <p class="muted" {...descriptionProps}>
                Dash shows its first key once, when you create it.
              </p>
            {/snippet}
          </Dialog.Description>

          <form class="auth-form" onsubmit={submit}>
            <RadioGroup.Root
              class="kinds"
              aria-label="Kind"
              value={kind}
              onValueChange={(value) =>
                chooseKind(serviceAccountKindSchema.parse(value))}
            >
              {#each kinds as option (option.value)}
                <RadioGroup.Item value={option.value}>
                  {#snippet child({ props: itemProps, checked })}
                    <button
                      {...itemProps}
                      type="button"
                      class="kind"
                      class:checked
                    >
                      <span class="kind-label">{option.label}</span>
                      <span class="kind-detail">{option.detail}</span>
                    </button>
                  {/snippet}
                </RadioGroup.Item>
              {/each}
            </RadioGroup.Root>

            <div class="auth-field">
              <label for="account-name">Name</label>
              <input
                id="account-name"
                bind:value={name}
                maxlength="100"
                placeholder={namePlaceholders[kind]}
                required
              />
            </div>
            {#if kind !== 'service'}
              <div class="auth-field">
                <label for="account-identifier">
                  {kind === 'bench' ? 'Bench ID' : 'Agent name'}
                </label>
                <input
                  id="account-identifier"
                  class="mono"
                  bind:value={identifier}
                  maxlength="100"
                  pattern={'(?!\\.+$)[\\w.\\-]+'}
                  placeholder={kind === 'bench' ? 'studio-mac' : 'ci-reviewer'}
                  required
                />
                <span class="hint">
                  Letters, digits, dots, dashes and underscores.
                  {kind === 'bench'
                    ? 'One account per bench.'
                    : 'The key can report only as this agent.'}
                </span>
              </div>
            {/if}
            <div class="auth-field">
              <label for="account-description">What it’s for</label>
              <input
                id="account-description"
                bind:value={description}
                maxlength="500"
                placeholder={descriptionPlaceholders[kind]}
                required
              />
            </div>

            <ScopePicker bind:value={scopes} />

            {#if error}
              <p class="auth-error" role="alert">{error}</p>
            {/if}
            <div class="actions">
              <Dialog.Close>
                {#snippet child({ props: closeProps })}
                  <button
                    {...closeProps}
                    type="button"
                    class="auth-button quiet"
                  >
                    Cancel
                  </button>
                {/snippet}
              </Dialog.Close>
              <button
                class="auth-button"
                type="submit"
                disabled={busy || chosenScopes.length === 0}
              >
                Create and show key
              </button>
            </div>
          </form>
        </div>
      {/snippet}
    </Dialog.Content>
  </Dialog.Portal>
</Dialog.Root>

<style>
  .scrim {
    position: fixed;
    inset: 0;
    z-index: var(--z-scrim);
    background: var(--scrim);
  }

  .dialog {
    position: fixed;
    top: 50%;
    left: 50%;
    z-index: var(--z-popover);
    display: grid;
    gap: var(--space-3);
    width: min(34rem, calc(100vw - var(--space-6)));
    max-height: calc(100dvh - var(--space-6));
    overflow-y: auto;
    transform: translate(-50%, -50%);
    padding: var(--space-5);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-float);
  }

  h2 {
    font-size: var(--font-size-lg);
    font-weight: var(--font-weight-semibold);
  }

  .muted {
    color: var(--ink-muted);
  }

  :global(.kinds) {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: var(--space-2);
  }

  .kind {
    display: grid;
    min-height: var(--touch-target);
    gap: var(--space-1);
    padding: var(--space-3);
    text-align: left;
    background: var(--bg);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-control);
    cursor: pointer;
  }

  .kind.checked {
    border-color: var(--ink);
    box-shadow: inset 0 0 0 var(--border-hairline) var(--ink);
  }

  .kind-label {
    font-weight: var(--font-weight-semibold);
  }

  .kind-detail {
    font-size: var(--font-size-xs);
    color: var(--ink-muted);
  }

  .actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-2);
    margin-top: var(--space-1);
  }

  @media (width < 40rem) {
    .dialog {
      inset: 0;
      width: 100%;
      max-height: none;
      height: 100dvh;
      transform: none;
      border: 0;
      border-radius: 0;
    }
  }
</style>
