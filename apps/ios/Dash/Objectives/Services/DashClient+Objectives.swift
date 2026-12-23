extension DashClient {
    /// The person's active objectives, in Mission Control's order, and the connections they were read from.
    func activeObjectives() async throws -> Objectives {
        try await get("/objectives?status=active", as: Objectives.self, decoder: .missionControl)
    }
}
