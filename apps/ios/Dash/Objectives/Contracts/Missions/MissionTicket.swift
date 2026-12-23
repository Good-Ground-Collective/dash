/// The ticket a mission item is about.
nonisolated struct MissionTicket: Decodable, Sendable, Equatable {
    let id: String
    let title: String
    let status: Status
    let epicId: String
    let repository: String?

    /// A ticket's status, normalized across trackers.
    nonisolated enum Status: String, Decodable, Sendable {
        case todo
        case inProgress = "in-progress"
        case inReview = "in-review"
        case done
    }
}
