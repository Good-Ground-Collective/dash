/// One ticket of a mission, what happens to it next, and why.
nonisolated struct MissionItem: Decodable, Sendable, Equatable {
    let ticket: MissionTicket
    let wave: Int
    let repository: String?
    /// Open: an action this build does not know is shown as written and never treated as actionable.
    let action: String
    let pr: MissionPullRequest?
    let reasons: [MissionReason]
    /// Why the mission's next actions leave the ticket out.
    let excludedBy: String?
}
