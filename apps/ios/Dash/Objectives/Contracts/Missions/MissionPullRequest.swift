/// The pull request a mission item is held against.
nonisolated struct MissionPullRequest: Decodable, Sendable, Equatable {
    let number: Int
    /// As the bench reported it, so check the scheme before opening it.
    let url: String
    let state: String
    let isDraft: Bool
    let headSha: String
    let baseRefName: String
}
