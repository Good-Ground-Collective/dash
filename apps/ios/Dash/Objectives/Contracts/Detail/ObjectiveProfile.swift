/// The body of `GET /objectives/:id/detail`: what Mission Control keeps off the objective itself.
nonisolated struct ObjectiveProfile: Decodable, Sendable, Equatable {
    /// Markdown, or nil when the tracker has none.
    let description: String?
    /// Nil when the tracker names no engineer.
    let engineer: Engineer?

    nonisolated struct Engineer: Decodable, Sendable, Equatable {
        let name: String
        let avatarUrl: String?
        /// True when a Jira epic took its idea's engineer because its own was empty.
        let inherited: Bool
    }
}
