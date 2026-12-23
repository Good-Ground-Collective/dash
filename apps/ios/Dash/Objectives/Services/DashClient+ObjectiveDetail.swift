import Foundation

extension DashClient {
    func objective(at route: ObjectiveRoute) async throws -> ObjectiveResponse {
        try await get(route.path, as: ObjectiveResponse.self, decoder: .missionControl)
    }

    /// The latest mission over the objective, or nil when none has reported.
    func mission(over route: ObjectiveRoute) async throws -> ObjectiveMission? {
        try await get("\(route.path)/mission", as: ObjectiveMissionResponse.self, decoder: .missionControl).mission
    }

    /// Asks the mission over the objective to stop, and returns when the pending request was made.
    func stopMission(over route: ObjectiveRoute) async throws -> Date {
        try await post("\(route.path)/mission/stop", as: MissionStopResponse.self, decoder: .missionControl)
            .stop.requestedAt
    }

    func profile(of route: ObjectiveRoute) async throws -> ObjectiveProfile {
        try await get("\(route.path)/detail", as: ObjectiveProfile.self)
    }
}
