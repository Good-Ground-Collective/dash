import Foundation
import OSLog

/// Carries out what the person asked for on a notification, without opening the app to answer.
struct NotificationActionHandler {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    let sendAnswer: (UUID, NeedsYouAnswerRequest) async throws -> Void
    /// Keeps the app running until the returned closure is called.
    let holdBackgroundTime: () -> () -> Void
    let postFallbackNotice: () async -> Void
    let openItem: (UUID?) -> Void

    func run(_ command: NotificationCommand) async {
        switch command {
        case .answer(let itemId, let request):
            await inBackground { await send(request, itemId: itemId) }
        case .unsendable:
            await inBackground { await postFallbackNotice() }
        case .open(let itemId):
            openItem(itemId)
        case .ignore:
            break
        }
    }

    private func inBackground(_ work: () async -> Void) async {
        let release = holdBackgroundTime()
        defer { release() }
        await work()
    }

    /// A question that has already closed needs nothing more from the person.
    private func send(_ request: NeedsYouAnswerRequest, itemId: UUID) async {
        do {
            try await sendAnswer(itemId, request)
        } catch let error as DashClientError where error.status == 409 && error.code == "QUESTION_CLOSED" {
            return
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Answering from a notification failed: \(String(describing: error), privacy: .private)")
            await postFallbackNotice()
        }
    }
}
