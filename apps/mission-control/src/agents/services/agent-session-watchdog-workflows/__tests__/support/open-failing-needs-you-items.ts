import { z } from 'zod';

import type { NeedsYouItemRepository } from '#src/agents/repositories/needs-you-items/needs-you-item-repository.ts';

const openFailingNeedsYouItemsPropsSchema = z.object({
  real: z.custom<NeedsYouItemRepository>(),
});

/** Needs you items that read and resolve through `real`, and fail to open any. */
export class OpenFailingNeedsYouItems implements NeedsYouItemRepository {
  private readonly real: NeedsYouItemRepository;

  constructor(props: z.input<typeof openFailingNeedsYouItemsPropsSchema>) {
    this.real = openFailingNeedsYouItemsPropsSchema.parse(props).real;
  }

  open: NeedsYouItemRepository['open'] = () =>
    Promise.reject(new Error('open failed'));
  lockParent: NeedsYouItemRepository['lockParent'] = (props) =>
    this.real.lockParent(props);
  resolveOne: NeedsYouItemRepository['resolveOne'] = (props) =>
    this.real.resolveOne(props);
  resolveItem: NeedsYouItemRepository['resolveItem'] = (props) =>
    this.real.resolveItem(props);
  resolveSession: NeedsYouItemRepository['resolveSession'] = (props) =>
    this.real.resolveSession(props);
  resolveStopped: NeedsYouItemRepository['resolveStopped'] = (props) =>
    this.real.resolveStopped(props);
  findAgentItem: NeedsYouItemRepository['findAgentItem'] = (props) =>
    this.real.findAgentItem(props);

  findAgentItemInAnyWorkspace: NeedsYouItemRepository['findAgentItemInAnyWorkspace'] =
    (props) => this.real.findAgentItemInAnyWorkspace(props);
  dismissStopped: NeedsYouItemRepository['dismissStopped'] = (props) =>
    this.real.dismissStopped(props);
  dismissFor: NeedsYouItemRepository['dismissFor'] = (props) =>
    this.real.dismissFor(props);
  resolveDismissed: NeedsYouItemRepository['resolveDismissed'] = (props) =>
    this.real.resolveDismissed(props);
  dismissArtifactCard: NeedsYouItemRepository['dismissArtifactCard'] = (
    props,
  ) => this.real.dismissArtifactCard(props);
  replaceMajorBreaks: NeedsYouItemRepository['replaceMajorBreaks'] = (props) =>
    this.real.replaceMajorBreaks(props);
  listOpen: NeedsYouItemRepository['listOpen'] = (props) =>
    this.real.listOpen(props);
  openMajorBreaks: NeedsYouItemRepository['openMajorBreaks'] = (props) =>
    this.real.openMajorBreaks(props);
  agentQuestionsSince: NeedsYouItemRepository['agentQuestionsSince'] = (
    props,
  ) => this.real.agentQuestionsSince(props);
  retiredSince: NeedsYouItemRepository['retiredSince'] = (props) =>
    this.real.retiredSince(props);
}
