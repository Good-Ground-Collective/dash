<script lang="ts">
  import '@fontsource-variable/geist';
  import '@fontsource-variable/geist-mono';
  import '@fontsource-variable/bricolage-grotesque';
  import '@fontsource-variable/dm-sans';
  import '@fontsource/dm-mono/400.css';
  import '@fontsource/dm-mono/500.css';
  import '#lib/theme/themes/characters.css';
  import '#lib/theme/themes/disciplined.css';
  import '#lib/theme/base.css';
  import { onMount, untrack } from 'svelte';
  import { invalidateAll } from '$app/navigation';
  import { API_BASE_URL } from '$app/env/public';
  import { HttpMissionControl } from '#lib/api/mission-control.ts';
  import { HttpPresenceSettings } from '#lib/api/presence/presence-settings.ts';
  import { HttpSummarySettings } from '#lib/api/summaries/summary-settings.ts';
  import { BrowserLiveEventStream } from '#lib/live/browser-live-event-stream.ts';
  import { setLiveEventStream } from '#lib/live/live-event-stream-context.ts';
  import { LiveFeedRefresh } from '#lib/live/live-feed-refresh.ts';
  import { GithubFeedLiveEvents } from '#lib/github-feed/github-feed-live-events.ts';
  import { HttpNeedsYou } from '#lib/needs-you/http-needs-you.ts';
  import { LiveNeedsYou } from '#lib/needs-you/live-needs-you.ts';
  import { setNeedsYouFeed } from '#lib/needs-you/needs-you-feed-context.ts';
  import { NeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection.ts';
  import { setNeedsYouSelection } from '#lib/needs-you/selection/needs-you-selection-context.ts';
  import { setAwayPreference } from '#lib/presence/away-preference.ts';
  import { BrowserAwayPreferenceSvelte } from '#lib/presence/browser-away-preference.svelte.ts';
  import { PresenceLiveEvents } from '#lib/presence/presence-live-events.ts';
  import { BrowserSummaryPreferenceSvelte } from '#lib/summaries/browser-summary-preference.svelte.ts';
  import { setSummaryPreference } from '#lib/summaries/summary-preference.ts';
  import { HttpTimeZoneStore } from '#lib/time-zone/time-zone-store.ts';
  import {
    MissionControlTimeZoneReporter,
    type TimeZoneReporter,
  } from '#lib/time-zone/time-zone-reporter.ts';
  import {
    MissionControlSessionRenewer,
    type SessionRenewer,
  } from '#lib/session/session-renewer.ts';
  import { setCheckInspector } from '#lib/github-feed/check-modal/check-inspector.ts';
  import { ShellCheckInspectorSvelte } from '#lib/github-feed/check-modal/shell-check-inspector.svelte.ts';
  import CheckInspectorHost from '#lib/github-feed-ui/CheckInspectorHost.svelte';
  import { LiveQuestionClosings } from '#lib/questions/answering/closing/live-question-closings.ts';
  import { setQuestionClosings } from '#lib/questions/answering/closing/question-closings-context.ts';
  import { setArtifactSheet } from '#lib/artifacts/artifact-sheet.ts';
  import { ShellArtifactSheetSvelte } from '#lib/artifacts/shell-artifact-sheet.svelte.ts';
  import { setQuestionStack } from '#lib/questions/question-stack.ts';
  import { ShellQuestionStackSvelte } from '#lib/questions/shell-question-stack.svelte.ts';
  import { BrowserSendHaptic } from '#lib/questions/answering/sending/browser-send-haptic.ts';
  import { FeedQuestionSender } from '#lib/questions/answering/sending/feed-question-sender.ts';
  import { QuestionDeckSvelte } from '#lib/questions/answering/question-deck.svelte.ts';
  import { setQuestionDeck } from '#lib/questions/answering/question-deck-context.ts';
  import { setQuestionSender } from '#lib/questions/answering/sending/question-sender-context.ts';
  import ArtifactSheetHost from '#lib/artifacts-ui/ArtifactSheetHost.svelte';
  import QuestionStackHost from '#lib/questions-ui/QuestionStackHost.svelte';
  import PullToRefresh from '#lib/shell/PullToRefresh.svelte';
  import ThemeRoot from '#lib/theme-ui/ThemeRoot.svelte';
  import { ActiveWorkspace } from '#lib/workspaces/active-workspace.ts';
  import { setConnectionManagement } from '#lib/workspaces/connection-management-context.ts';
  import type { LayoutProps } from './$types';

  let { data, children }: LayoutProps = $props();

  setConnectionManagement({
    get allowed() {
      return ActiveWorkspace.permits(data.workspaces, 'connections:manage');
    },
  });

  const liveEvents = new BrowserLiveEventStream({ baseUrl: API_BASE_URL });
  setLiveEventStream(liveEvents);

  const checkInspector = new ShellCheckInspectorSvelte();
  setCheckInspector(checkInspector);

  setArtifactSheet(new ShellArtifactSheetSvelte());

  const questionStack = new ShellQuestionStackSvelte();
  setQuestionStack(questionStack);

  const needsYouServer = HttpNeedsYou.inBrowser({ baseUrl: API_BASE_URL });
  const needsYou = new LiveNeedsYou({
    initial: untrack(() => data.needsYou ?? []),
    stream: liveEvents,
    reads: needsYouServer,
    dismissals: needsYouServer,
    answers: needsYouServer,
  });
  setNeedsYouFeed(needsYou);

  const questionClosings = new LiveQuestionClosings({ stream: liveEvents });
  setQuestionClosings(questionClosings);

  const questionDeck = new QuestionDeckSvelte({ closings: questionClosings });
  const questionSender = new FeedQuestionSender({
    feed: needsYou,
    closings: questionClosings,
    haptic: new BrowserSendHaptic(),
  });

  setQuestionDeck(questionDeck);
  setQuestionSender(questionSender);

  const needsYouSelection = $derived(
    new NeedsYouSelection({ items: needsYou.items }),
  );
  setNeedsYouSelection({
    get current() {
      return needsYouSelection;
    },
  });

  $effect.pre(() => {
    questionDeck.observe(needsYouSelection.questions);
  });

  const summaryPreference = new BrowserSummaryPreferenceSvelte();
  setSummaryPreference(summaryPreference);

  const awayPreference = new BrowserAwayPreferenceSvelte({
    client: HttpPresenceSettings.inBrowser({ baseUrl: API_BASE_URL }),
  });
  setAwayPreference(awayPreference);

  const signedIn = $derived(data.viewer !== null);

  $effect(() => {
    needsYou.reset({ items: data.needsYou });
  });

  $effect(() => {
    if (!signedIn) return;
    return needsYou.start();
  });

  $effect(() => {
    if (!signedIn) return;
    return questionClosings.start();
  });

  $effect(() => {
    if (!signedIn) return;
    return new LiveFeedRefresh({
      stream: liveEvents,
      definitions: [
        GithubFeedLiveEvents.SYNCED,
        GithubFeedLiveEvents.SNOOZED,
        GithubFeedLiveEvents.REVIEWED,
      ],
      refresh: () => invalidateAll(),
    }).start();
  });

  $effect(() => {
    if (!signedIn) return;
    return liveEvents.subscribe({
      definition: PresenceLiveEvents.UPDATED,
      onEvent: (presence) => awayPreference.apply(presence),
      onOpen: ({ reconnected }) => {
        if (reconnected) void awayPreference.refresh();
      },
    });
  });

  $effect(() => {
    awayPreference.follow({ signedIn });
  });

  onMount(() => {
    if (data.viewer === null) return;
    void summaryPreference.refresh(
      HttpSummarySettings.inBrowser({ baseUrl: API_BASE_URL }),
    );
    const sessionRenewer: SessionRenewer = new MissionControlSessionRenewer({
      missionControl: new HttpMissionControl({
        baseUrl: API_BASE_URL,
        fetch: globalThis.fetch.bind(globalThis),
      }),
    });
    void sessionRenewer.renew();
  });

  const timeZoneReporter: TimeZoneReporter = new MissionControlTimeZoneReporter(
    {
      store: HttpTimeZoneStore.inBrowser({ baseUrl: API_BASE_URL }),
    },
  );

  $effect(() => {
    if (data.viewer === null) return;
    void timeZoneReporter
      .report({
        stored: data.viewer.timeZone,
        browser: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      .then(async (saved) => {
        if (saved) await invalidateAll();
      });
  });
</script>

<ThemeRoot
  saved={data.appearance}
  viewer={data.viewer}
  workspaces={data.workspaces}
  build={data.build}
  sidebar={data.sidebar}
>
  {@render children()}
  <CheckInspectorHost inspector={checkInspector} />
  <QuestionStackHost
    stack={questionStack}
    deck={questionDeck}
    closings={questionClosings}
    sender={questionSender}
  />
  <ArtifactSheetHost
    deck={questionDeck}
    closings={questionClosings}
    sender={questionSender}
  />
  <PullToRefresh live={liveEvents} />
</ThemeRoot>
