import Foundation

extension DashClient {
    /// The open Needs you items, newest first, without the kinds this build does not know.
    func needsYou() async throws -> [NeedsYouItem] {
        try await get("/api/needs-you", as: NeedsYouListing.self, decoder: .missionControl).items
    }

    /// Answers the question asked under an item.
    func answer(itemId: UUID, request: NeedsYouAnswerRequest) async throws {
        _ = try await post(
            "/api/needs-you/\(itemId.uuidString.lowercased())/answer",
            body: request,
            as: DiscardedResponse.self
        )
    }

    /// Clears a lost agent or an artifact card.
    func dismiss(itemId: UUID) async throws {
        _ = try await post(
            "/api/needs-you/\(itemId.uuidString.lowercased())/dismiss",
            body: EmptyBody(),
            as: DiscardedResponse.self
        )
    }
}
