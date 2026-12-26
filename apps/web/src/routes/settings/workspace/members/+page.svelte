<script lang="ts">
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpWorkspaceAdministration } from '#lib/api/workspaces/workspace-administration.ts';
  import type { WorkspaceRole } from '#lib/api/workspaces/workspace-invite-contracts.ts';
  import { HttpWorkspaces } from '#lib/api/workspaces/workspaces.ts';
  import SettingsPageTitle from '#lib/settings-ui/SettingsPageTitle.svelte';
  import MemberRow from '#lib/workspaces-ui/MemberRow.svelte';
  import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';
  import {
    SettingsWorkspaceChange,
    type WorkspaceChange,
  } from '#lib/workspaces/workspace-change.ts';
  import type { WorkspaceChangeOutcome } from '#lib/workspaces/workspace-change-outcome.ts';
  import {
    NextWorkspaceDeparture,
    type WorkspaceDeparture,
  } from '#lib/workspaces/workspace-departure.ts';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const changes: WorkspaceChange = new SettingsWorkspaceChange({
    workspaces: HttpWorkspaceAdministration.inBrowser({
      baseUrl: API_BASE_URL,
    }),
  });
  const departure: WorkspaceDeparture = new NextWorkspaceDeparture({
    workspaces: HttpWorkspaces.inBrowser({ baseUrl: API_BASE_URL }),
  });

  let busy = $state(false);
  let problem = $state<{ userId: string; message: string } | null>(null);

  const listing = $derived(data.workspaceMembers);
  const active = $derived(ActiveWorkspace.of(data.workspaces));
  const listed = $derived(listing.status === 'loaded' ? listing.members : []);
  const unlistedMemberProblem = $derived(
    problem !== null && !listed.some(({ userId }) => userId === problem?.userId)
      ? problem.message
      : null,
  );

  /** Shows a refusal on the person's row, loading the page again after anything that altered it. */
  const settle = async (
    userId: string,
    outcome: WorkspaceChangeOutcome,
  ): Promise<void> => {
    if (outcome.kind === 'failed' || outcome.kind === 'stale') {
      problem =
        outcome.message === null ? null : { userId, message: outcome.message };
    }
    if (outcome.kind === 'done' || outcome.kind === 'stale') {
      await invalidateAll();
    }
  };

  const run = async (
    userId: string,
    change: () => Promise<WorkspaceChangeOutcome>,
  ): Promise<void> => {
    if (busy) return;
    busy = true;
    problem = null;
    await settle(userId, await change());
    busy = false;
  };

  const changeRole = (userId: string, role: WorkspaceRole): void => {
    const workspaceId = active?.id;
    if (workspaceId === undefined) return;
    void run(userId, () => changes.changeRole({ workspaceId, userId, role }));
  };

  const remove = (userId: string): void => {
    const workspaceId = active?.id;
    if (workspaceId === undefined) return;
    void run(userId, () => changes.removeMember({ workspaceId, userId }));
  };

  const leave = async (userId: string): Promise<void> => {
    const joined = data.workspaces;
    const from = active?.id;
    if (busy || joined === null || from === undefined) return;
    busy = true;
    problem = null;

    const outcome = await changes.leave({ workspaceId: from });
    if (outcome.kind === 'done') {
      await departure.moveOn({ from, workspaces: joined });
      window.location.assign('/');
      return;
    }
    await settle(userId, outcome);
    busy = false;
  };
</script>

<SettingsPageTitle title="Members" />

{#if unlistedMemberProblem !== null}
  <p class="auth-error" role="alert">{unlistedMemberProblem}</p>
{/if}

{#if listing.status === 'no-active-workspace'}
  <p class="panel muted" role="status">No active workspace</p>
{:else if listing.status === 'unavailable' || active === null}
  <p class="panel muted" role="status">Members are unavailable</p>
{:else}
  <ul class="members" aria-label="Members">
    {#each listing.members as member (member.userId)}
      <MemberRow
        {member}
        workspaceName={active.name}
        self={member.userId === data.viewer?.id}
        canChangeRole={ActiveWorkspace.permits(data.workspaces, 'roles:assign')}
        canRemove={ActiveWorkspace.permits(data.workspaces, 'members:manage')}
        {busy}
        error={problem?.userId === member.userId ? problem.message : null}
        onChangeRole={(role) => changeRole(member.userId, role)}
        onRemove={() => remove(member.userId)}
        onLeave={() => void leave(member.userId)}
      />
    {/each}
  </ul>
{/if}

<style>
  .panel {
    padding: var(--density-panel);
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .muted {
    color: var(--ink-muted);
  }

  .members {
    margin: 0;
    padding: 0;
    list-style: none;
    background: var(--surface);
    border: var(--border-hairline) solid var(--line);
    border-radius: var(--radius-panel);
    box-shadow: var(--shadow-panel);
  }

  .members > :global(li + li) {
    border-top: var(--border-divider) solid var(--line-divider);
  }
</style>
