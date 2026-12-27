<script lang="ts">
  import type {
    MissionChat,
    ObjectiveMissionReport,
  } from '#lib/api/objective-missions/objective-mission-contracts.ts';
  import type { InitiativeObjective } from '#lib/api/objectives-contracts.ts';
  import { PageStudioDialogSvelte } from '#lib/artifacts/studio/dialog/page-studio-dialog.svelte.ts';
  import { StudioDialogContext } from '#lib/artifacts/studio/dialog/studio-dialog-context.ts';
  import { getNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { MissionDecisions } from '#lib/objectives/mission-chat/mission-decisions.ts';
  import { MissionActivity } from '#lib/objectives/mission/chat/mission-activity.ts';
  import { MissionChatFacts } from '#lib/objectives/mission/chat/mission-chat-facts.ts';
  import { MissionChatFailure } from '#lib/objectives/mission/chat/mission-chat-failure.ts';
  import { MissionChatWait } from '#lib/objectives/mission/chat/mission-chat-wait.ts';
  import { ObjectiveMission as ObjectiveMissionView } from '#lib/objectives/mission/objective-mission.ts';
  import type { ObjectiveDetailProgress } from '#lib/objectives/objective-detail.ts';
  import { getQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { getQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import StudioDialog from '#lib/artifacts-ui/studio/StudioDialog.svelte';
  import MissionDecisionsChip from '#lib/objectives-ui/MissionDecisionsChip.svelte';
  import MissionChatWindow from '#lib/objectives-ui/mission-chat/MissionChatWindow.svelte';
  import MissionSidebar from '#lib/objectives-ui/mission-tab/MissionSidebar.svelte';
  import MissionStatusStrip from '#lib/objectives-ui/mission-tab/MissionStatusStrip.svelte';
  import MissionTabLayout from '#lib/objectives-ui/mission-tab/MissionTabLayout.svelte';
  import ObjectiveMission from '#lib/objectives-ui/ObjectiveMission.svelte';
  import type { TaskChatState } from '#lib/server/tasks/task-chat-reader.ts';
  import { ChatSpeakers } from '#lib/tasks/chat/stream/chat-speakers.ts';
  import type { TaskChatSvelte } from '#lib/tasks/chat/task-chat.svelte.ts';
  import type { TaskBenchChoices } from '#lib/tasks/task-bench-choices.ts';
  import { TaskStateView } from '#lib/tasks/task-state-view.ts';

  let {
    report,
    chat,
    task,
    benches,
    liveChat,
    transcriptFailed,
    viewerId,
    progress,
    initiative,
    epic,
    stopMessage,
  }: {
    /** `null` until the mission's first status snapshot arrives. */
    report: ObjectiveMissionReport | null;
    /** `null` for a mission started from a terminal. */
    chat: MissionChat | null;
    task: TaskChatState | null;
    benches: TaskBenchChoices | null;
    /** The page's state of the chat, `null` until its transcript is read. */
    liveChat: TaskChatSvelte | null;
    transcriptFailed: boolean;
    viewerId: string | null;
    progress: ObjectiveDetailProgress | null;
    initiative: InitiativeObjective | null;
    epic: { id: string; url: string } | null;
    stopMessage: string | null;
  } = $props();

  const needsYou = getNeedsYouSelection();
  const closings = getQuestionClosings();
  const deck = getQuestionDeck();
  const studioDialog = new PageStudioDialogSvelte({ cards: () => deck.cards });
  StudioDialogContext.provide(studioDialog);

  let decisions = $derived(
    new MissionDecisions({
      questions: task?.status === 'loaded' ? [...task.task.questions] : [],
      asked: [...needsYou.current.questions],
      sessionId: report?.sessionId ?? null,
      closings,
    }).waiting,
  );
  let waves = $derived(
    report === null
      ? []
      : new ObjectiveMissionView({ report, chat, initiative, epic }).waves,
  );
  let facts = $derived(chat === null ? null : new MissionChatFacts({ chat }));
  let speaker = $derived(chat === null ? null : ChatSpeakers.of(chat));
  let chatWait = $derived(
    MissionChatWait.of({ taskId: chat?.taskId ?? null, task, benches }),
  );
  let chatFailure = $derived(
    MissionChatFailure.of({ taskId: chat?.taskId ?? null, task }),
  );
  let activity = $derived(
    MissionActivity.of({
      entries: liveChat?.entries ?? [],
      streaming: liveChat?.streaming ?? '',
      taskState:
        task?.status === 'loaded'
          ? TaskStateView.of({ task: task.task, benchOnline: true }).kind
          : null,
      pausedAt: facts?.pausedAt ?? null,
      wait: chatWait,
    }),
  );
</script>

{#snippet jump()}
  <MissionDecisionsChip count={decisions.length} />
{/snippet}

{#snippet strip()}
  {#if facts !== null}
    <MissionStatusStrip {facts} {activity} />
  {/if}
{/snippet}

{#snippet chatWindow()}
  {#if speaker !== null}
    <MissionChatWindow
      {task}
      chat={liveChat}
      {transcriptFailed}
      {viewerId}
      {speaker}
    />
  {/if}
{/snippet}

<MissionTabLayout
  {jump}
  strip={chat === null ? undefined : strip}
  chat={chat === null ? undefined : chatWindow}
>
  {#snippet sidebar()}
    <MissionSidebar {progress} {decisions} {waves} {facts} />
  {/snippet}
  {#snippet panel()}
    <ObjectiveMission
      {report}
      {chat}
      {chatWait}
      {chatFailure}
      {initiative}
      {epic}
      {stopMessage}
    />
  {/snippet}
</MissionTabLayout>

<StudioDialog dialog={studioDialog} />
