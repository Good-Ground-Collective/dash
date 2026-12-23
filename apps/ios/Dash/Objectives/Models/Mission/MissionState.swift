/// Whether a mission is finished, waits on the reader or is getting on with it.
nonisolated enum MissionState: Sendable, Equatable {
    case running
    case waiting
    case complete

    /// Waiting means there is human work and no agent action ahead. A ticket whose action Dash does not
    /// know is not counted as human work.
    init(_ status: MissionStatus) {
        let unlisted = status.awaitingHuman.count { MissionAction(rawValue: $0.action) == nil }
        let humanWork = status.counts.awaitingHuman - unlisted
        let agentCanAct = status.next.contains { MissionAction(rawValue: $0)?.isAgentAction == true }

        if status.complete {
            self = .complete
        } else if humanWork > 0 && !agentCanAct {
            self = .waiting
        } else {
            self = .running
        }
    }
}
