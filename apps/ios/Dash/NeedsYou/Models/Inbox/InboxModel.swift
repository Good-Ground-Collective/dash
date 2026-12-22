import Foundation
import OSLog
import Observation

/// The open Needs you items, and the actions that clear them.
@Observable
final class InboxModel {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "needs-you")

    /// The last list that loaded, in Mission Control's order; `nil` until one has.
    private(set) var items: [NeedsYouItem]?
    private(set) var loadError: String?

    private let client: DashClient
    private var startedLoads = 0
    private var appliedLoad = 0

    init(client: DashClient) {
        self.client = client
    }

    var waitingCount: Int {
        items?.count(where: \.isCounted) ?? 0
    }

    /// Reads the list again, keeping the last one if that fails. A slower, older read never replaces a newer one.
    func refresh() async {
        _ = await refreshedItems()
    }

    /// Does what `refresh()` does and gives the list this read got, even when a newer read has replaced it.
    /// `nil` when the read failed or was cancelled.
    func refreshedItems() async -> [NeedsYouItem]? {
        startedLoads += 1
        let load = startedLoads

        do {
            let fetched = try await client.needsYou()
            guard load > appliedLoad else { return fetched }
            appliedLoad = load
            items = fetched
            loadError = nil
            return fetched
        } catch let error where error.isCancellation {
            return nil
        } catch {
            Self.logger.error("Loading Needs you failed: \(String(describing: error), privacy: .private)")
            guard load > appliedLoad else { return nil }
            appliedLoad = load
            loadError = NeedsYouFailureMessage.load(for: error)
            return nil
        }
    }

    /// Sends a reply, then reads the list again. A question that had already closed is read again too.
    func answer(itemId: UUID, request: NeedsYouAnswerRequest) async throws {
        do {
            try await client.answer(itemId: itemId, request: request)
        } catch {
            if NeedsYouFailureMessage.closedQuestion(for: error) != nil {
                await refresh()
            }
            throw error
        }
        await refresh()
    }

    func dismiss(itemId: UUID) async throws {
        try await client.dismiss(itemId: itemId)
        await refresh()
    }
}
