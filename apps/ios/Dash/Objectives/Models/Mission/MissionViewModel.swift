import Foundation

/// A mission as the objective's screen shows it: its state, bucket counts, what waits on the reader, what the
/// orchestrator does next and where each pull request stands. It tells the same story as the web's Mission panel.
nonisolated struct MissionViewModel: Sendable, Equatable {
    let state: MissionState
    let scope: MissionScope.Kind
    let scopeReference: String
    let scopeTitle: String
    let harness: String
    /// The first eight characters of the session's id.
    let session: String
    /// When Mission Control got the newest report.
    let receivedAt: Date
    let buckets: [Bucket]
    let waiting: [MissionWaiting]
    let next: [MissionNextAction]
    let unlisted: [MissionUnlistedItem]
    let pulls: [MissionPullRow]
    private(set) var stopRequest: MissionStopRequest

    nonisolated struct Bucket: Identifiable, Sendable, Equatable {
        let key: MissionBucketKey
        let count: Int

        var id: MissionBucketKey { key }
    }

    init(_ mission: ObjectiveMission) {
        let status = mission.status
        let references = MissionReferences(repository: mission.repository)

        state = MissionState(status)
        scope = status.scope.kind
        scopeReference = references.ticket(status.scope.id)
        scopeTitle = status.scope.title
        harness = MissionWording.harness(mission.harness)
        session = String(mission.sessionId.prefix(8))
        receivedAt = mission.receivedAt

        buckets = MissionBucketKey.allCases.map { Bucket(key: $0, count: $0.count(in: status)) }
        waiting = Self.waiting(in: status, references: references)
        next = Self.next(in: status, references: references)
        unlisted = Self.unlisted(in: status, references: references)
        pulls = Self.pulls(in: status, references: references)
        stopRequest = MissionStopRequest(stop: mission.stop, isMissionComplete: status.complete)
    }

    /// Takes a stop Mission Control has just accepted, ahead of the next report of the mission.
    mutating func recordStopRequest(at requestedAt: Date) {
        stopRequest = MissionStopRequest(
            stop: MissionStop(requestedAt: requestedAt, delivery: .pending),
            isMissionComplete: stopRequest.isMissionComplete
        )
    }

    func health(at now: Date) -> MissionHealth {
        MissionHealth(state: state, receivedAt: receivedAt, at: now)
    }

    private static func items(in status: MissionStatus) -> [MissionItem] {
        MissionBucketKey.allCases.flatMap { $0.items(in: status) }
    }

    private static func waiting(in status: MissionStatus, references: MissionReferences) -> [MissionWaiting] {
        status.awaitingHuman
            .filter { MissionAction.isKnown($0.action) }
            .map { item in
                MissionWaiting(
                    id: item.ticket.id,
                    reference: references.ticket(item.ticket.id),
                    title: item.ticket.title,
                    reasons: item.reasons.map(MissionWording.waitingReason)
                )
            }
    }

    private static func next(in status: MissionStatus, references: MissionReferences) -> [MissionNextAction] {
        let items = items(in: status)

        return status.next.compactMap { raw in
            guard let action = MissionAction(rawValue: raw), let listing = action.listing else {
                return nil
            }
            let steps = items.filter { $0.action == raw }.map { item in
                let target =
                    if action == .merge, let pr = item.pr {
                        references.pullRequest(pr.number)
                    } else {
                        references.ticket(item.ticket.id)
                    }
                return MissionNextAction.Step(id: item.ticket.id, text: listing.step(target), title: item.ticket.title)
            }
            return MissionNextAction(action: action, label: listing.verb, steps: steps)
        }
    }

    private static func unlisted(in status: MissionStatus, references: MissionReferences) -> [MissionUnlistedItem] {
        items(in: status)
            .filter { !MissionAction.isKnown($0.action) }
            .map { item in
                MissionUnlistedItem(
                    id: item.ticket.id,
                    reference: references.ticket(item.ticket.id),
                    title: item.ticket.title,
                    action: item.action,
                    pullReference: item.pr.map { references.pullRequest($0.number) }
                )
            }
    }

    private static func pulls(in status: MissionStatus, references: MissionReferences) -> [MissionPullRow] {
        MissionBucketKey.allCases
            .flatMap { bucket in
                bucket.items(in: status).compactMap { item in
                    item.pr.map { pullRow(for: item, pr: $0, in: bucket, references: references) }
                }
            }
            .sorted { $0.number < $1.number }
    }

    private static func pullRow(
        for item: MissionItem,
        pr: MissionPullRequest,
        in bucket: MissionBucketKey,
        references: MissionReferences
    ) -> MissionPullRow {
        MissionPullRow(
            id: "\(item.ticket.id):\(pr.number)",
            number: pr.number,
            reference: references.pullRequest(pr.number),
            url: pr.url.hasPrefix("https://") ? URL(string: pr.url) : nil,
            ticketReference: references.ticket(item.ticket.id),
            ticketTitle: item.ticket.title,
            verdict: bucket.label,
            verdictTone: bucket.tone,
            reasons: item.reasons.map { MissionWording.reason($0.code) },
            pullState: MissionWording.pullState(of: pr)
        )
    }
}
