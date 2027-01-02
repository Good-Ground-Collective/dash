import { z } from 'zod';
import type {
  MissionReadinessQuery,
  ObjectiveMissionStarts,
} from '#lib/api/objective-missions/http-objective-mission-starts.ts';
import {
  baseBranchSchema,
  type MissionPreparation,
  type MissionReadiness,
  type MissionReadinessCheck,
  ticketsInFlightSchema,
  trustedLoginSchema,
} from '#lib/api/objective-missions/objective-mission-contracts.ts';
import type { ObjectiveSync } from '#lib/api/objective-sync/http-objective-sync.ts';
import { MissionPreparationOffers } from '#lib/objectives/mission-start/mission-preparation-offers.ts';
import { MissionRunDefaults } from '#lib/objectives/mission-start/mission-run-defaults.ts';
import { MissionRepositoryChoiceSvelte } from '#lib/objectives/mission-start/mission-repository-choice.svelte.ts';
import type { MissionStartOffer } from '#lib/objectives/mission-start/mission-start-offers.ts';
import {
  type MissionTicketSync,
  OnceMissionTicketSync,
} from '#lib/objectives/mission-start/mission-ticket-sync.ts';

export const missionStartDraftPropsSchema = z.object({
  offer: z.custom<MissionStartOffer>(),
  starts: z.custom<ObjectiveMissionStarts>(),
  sync: z.custom<ObjectiveSync>(),
});

export type MissionStartDraftProps = z.input<
  typeof missionStartDraftPropsSchema
>;

/** One row of the sheet's readiness list, with no check while there is no answer to show in it. */
export interface MissionReadinessRowState {
  id: string;
  check: MissionReadinessCheck | null;
}

/** The latest readiness answer, and the choices and question it answers. */
interface ReadinessAnswer {
  key: string;
  question: number;
  checks: MissionReadinessCheck[] | null;
  preparation: MissionReadiness['preparation'];
}

/** What readiness says of the tickets, `unanswered` while it is checked or has no ticket row. */
export type TicketReadiness = 'ready' | 'unready' | 'unanswered';

/** The mission the person is choosing in the sheet, and whether it can start. */
export class MissionStartDraftSvelte {
  readonly offer: MissionStartOffer;
  agentId = $state('');
  benchId = $state('');
  claudeTokenId = $state('');
  logins = $state<string[]>([]);
  baseBranch = $state('');
  tickets = $state<number | null>(null);
  /** The repository for the mission and a preparation chat, where one has to be picked. */
  readonly repositoryChoice: MissionRepositoryChoiceSvelte;
  private readonly starts: ObjectiveMissionStarts;
  private readonly ticketSync: MissionTicketSync;
  private ticketsChosen = false;
  private asked = $state(0);
  private confirmed = $state(false);
  private localNetworkChosen = $state(false);
  private answer = $state<ReadinessAnswer | null>(null);

  constructor(props: MissionStartDraftProps) {
    const { offer, starts, sync } = missionStartDraftPropsSchema.parse(props);
    this.offer = offer;
    this.repositoryChoice = new MissionRepositoryChoiceSvelte(offer);
    this.starts = starts;
    this.ticketSync = new OnceMissionTicketSync({
      sync,
      objectiveId: offer.objectiveId,
    });
    this.logins = offer.login === null ? [] : [offer.login];
    this.baseBranch = offer.baseBranch;
    this.pickAgent(offer.agents?.[0]?.id ?? '');
  }

  get ticketsValid(): boolean {
    return ticketsInFlightSchema.safeParse(this.tickets).success;
  }

  get baseBranchValid(): boolean {
    return baseBranchSchema.safeParse(this.baseBranch).success;
  }

  /** The choices readiness depends on, `null` until they can be asked about. */
  get readinessKey(): string | null {
    const query = this.query;
    return query === null ? null : JSON.stringify(query);
  }

  /** The checks last answered, kept on screen while newer choices are being checked. */
  get checks(): MissionReadinessCheck[] {
    return this.answer?.checks ?? [];
  }

  get checking(): boolean {
    const key = this.readinessKey;
    return (
      key !== null &&
      (this.answer?.key !== key || this.answer.question !== this.asked)
    );
  }

  get checkFailed(): boolean {
    return !this.checking && this.answer?.checks === null;
  }

  /** Unready when the ticket check failed, or preparing in chat would help. */
  get ticketReadiness(): TicketReadiness {
    const row = this.checking
      ? undefined
      : this.checks.find(({ id }) => id === 'breakdown');
    if (row === undefined) return 'unanswered';
    return row.status === 'fail' || this.answer?.preparation?.helps === true
      ? 'unready'
      : 'ready';
  }

  /**
   * A row for each check on screen. With none, the bench's row, after the GitHub row while a
   * repository has to be picked, so that both can be chosen without an answer.
   */
  get rows(): MissionReadinessRowState[] {
    if (this.checks.length > 0) {
      return this.checks.map((check) => ({ id: check.id, check }));
    }
    const bench = { id: 'bench', check: null };
    return this.repositoryChoice.suggested === null
      ? [bench]
      : [{ id: 'github', check: null }, bench];
  }

  get preparation(): MissionPreparation | null {
    return MissionPreparationOffers.of({
      provider: this.offer.provider,
      preparation: this.answer?.preparation,
    });
  }

  get canPrepare(): boolean {
    return MissionPreparationOffers.canPrepare({
      offered: this.preparation,
      checked: this.readinessKey !== null && !this.checking,
      repository: this.repositoryChoice.repository,
    });
  }

  /** Whether the answered checks leave the mission to run on a Mac, once the person agrees. */
  get requiresHost(): boolean {
    return (
      !this.checking &&
      this.checks.some(({ id, status }) => id === 'host' && status === 'warn')
    );
  }

  /** The person's agreement to a run outside a container, given for the readiness answer on screen. */
  get hostConfirmed(): boolean {
    return this.confirmed && this.requiresHost;
  }

  /**
   * Whether the answered checks leave the mission cut off from the local network, which one they mark
   * for the host is not. Unknown, and so `false`, until readiness is answered.
   */
  get offersLocalNetwork(): boolean {
    const checks = this.answer?.checks;
    return (
      checks != null &&
      !checks.some(({ id, status }) => id === 'host' && status !== 'pass')
    );
  }

  get localNetwork(): boolean {
    return this.localNetworkChosen && this.offersLocalNetwork;
  }

  get canStart(): boolean {
    return (
      this.readinessKey !== null &&
      !this.checking &&
      this.answer?.checks?.every(({ status }) => status !== 'fail') === true &&
      (!this.requiresHost || this.confirmed) &&
      !this.repositoryChoice.missing &&
      this.logins.length > 0 &&
      this.baseBranchValid
    );
  }

  /** Whether the bench a task would route to is one the agent's own bench list leaves out. */
  get benchUnassigned(): boolean {
    const assigned =
      this.offer.agents?.find(({ id }) => id === this.agentId)?.benches ?? [];
    const routed =
      this.benchId ||
      assigned.find(({ isDefault }) => isDefault)?.benchId ||
      this.offer.benches?.defaultBenchId;
    return (
      assigned.length > 0 &&
      routed != null &&
      !assigned.some(({ benchId }) => benchId === routed)
    );
  }

  private get query(): MissionReadinessQuery | null {
    const tickets = ticketsInFlightSchema.safeParse(this.tickets);
    if (this.agentId === '' || !tickets.success) return null;
    return {
      agentId: this.agentId,
      benchId: this.benchId || undefined,
      claudeTokenId: this.claudeTokenId || undefined,
      repository: this.repositoryChoice.repository || undefined,
      ticketsInFlight: tickets.data,
    };
  }

  /** Ignored unless the answer on screen asks for it. */
  confirmHost(confirmed: boolean): void {
    this.confirmed = confirmed && this.requiresHost;
  }

  chooseLocalNetwork(localNetwork: boolean): void {
    this.localNetworkChosen = localNetwork;
  }

  /** Fills bench, token and tickets in flight from the agent. */
  pickAgent(agentId: string): void {
    this.confirmed = false;
    this.agentId = agentId;
    const agent = this.offer.agents?.find(({ id }) => id === agentId);
    if (agent === undefined) return;
    const { benches, tokens } = this.offer;
    this.claudeTokenId = MissionRunDefaults.claudeTokenId({
      agentId,
      tokens,
      now: new Date(),
    });
    this.ticketsChosen = false;
    this.pickBench(MissionRunDefaults.benchId({ agent, benches }));
  }

  /** Re-caps tickets in flight to the bench's room, unless the person set them. */
  pickBench(benchId: string): void {
    this.confirmed = false;
    this.benchId = benchId;
    if (this.ticketsChosen) return;
    this.tickets = MissionRunDefaults.ticketsInFlight({
      benchId,
      benches: this.offer.benches,
    });
  }

  /** A newly picked repository withdraws any host agreement and brings its base branch. */
  pickRepository(repository: string): void {
    const branch = this.repositoryChoice.pick(repository);
    if (branch === null) return;
    this.confirmed = false;
    this.baseBranch = branch;
  }

  chooseTickets(tickets: number | null): void {
    this.ticketsChosen = true;
    this.tickets = tickets;
  }

  /** `false`, adding nothing, for text that is not a GitHub login. */
  addLogin(text: string): boolean {
    const login = text.trim().replace(/^@/u, '');
    if (!trustedLoginSchema.safeParse(login).success) return false;
    const known = this.logins.some(
      (other) => other.toLowerCase() === login.toLowerCase(),
    );
    if (!known) this.logins = [...this.logins, login];
    return true;
  }

  removeLogin(login: string): void {
    this.logins = this.logins.filter((other) => other !== login);
  }

  /**
   * Asks about the current choices, withdrawing any host agreement. Only the latest question's answer
   * counts, and this resolves `true` when that answer is this call's. The first answer that counts
   * with unready tickets also asks for a tracker sync, without waiting for it.
   */
  async check(): Promise<boolean> {
    const { query, readinessKey: key } = this;
    if (query === null || key === null) return false;

    const question = this.asked + 1;
    this.asked = question;
    this.confirmed = false;

    let report: MissionReadiness | null = null;
    try {
      report = await this.starts.missionReadiness({
        id: this.offer.objectiveId,
        query,
      });
    } catch (error) {
      console.warn(`Mission Control did not check readiness: ${String(error)}`);
    }

    if (this.asked !== question) return false;
    this.answer = {
      key,
      question,
      checks: report?.checks ?? null,
      preparation: report?.preparation,
    };
    if (report !== null)
      this.repositoryChoice.decidePickNeeded(report.preparation);

    if (this.ticketReadiness === 'unready') void this.ticketSync.ask();
    return true;
  }

  /**
   * Asks again, as after a tracker sync, unless the tickets are answered as ready. Asking again
   * withdraws the host agreement, also when the unready tickets would still let the mission start.
   */
  async checkUnlessTicketsReady(): Promise<void> {
    if (this.ticketReadiness !== 'ready') await this.check();
  }
}
