import Foundation
import OSLog

/// Carries out what the person asked for on a notification, without opening the app to answer.
struct NotificationActionHandler {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "notification-actions")

    let sendAnswer: (UUID, NeedsYouAnswerRequest) async throws -> Void
    /// Keeps the app running until the returned closure is called.
    let holdBackgroundTime: () -> () -> Void
    let postFallbackNotice: (UUID?) async -> Void
    /// Called when an answer leaves the question closed, so what is on screen can be read again.
    let didAnswer: () -> Void
    let openItem: (UUID?) -> Void

    /// An option's button does not bring the app forward, and iOS lets nothing do so from the background.
    /// For one that does not match, the question is therefore queued to show and a notice leads there.
    func run(_ command: NotificationCommand) async {
        switch command {
        case .answer(let itemId, let request):
            await inBackground { await send(request, itemId: itemId) }
        case .unsendable(let itemId):
            await inBackground { await postFallbackNotice(itemId) }
        case .unmatchedOption(let itemId):
            openItem(itemId)
            await inBackground { await postFallbackNotice(itemId) }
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
            didAnswer()
        } catch let error as DashClientError where error.status == 409 && error.code == "QUESTION_CLOSED" {
            didAnswer()
        } catch let error where error.isCancellation {
            return
        } catch {
            Self.logger.error("Answering from a notification failed: \(String(describing: error), privacy: .private)")
            await postFallbackNotice(itemId)
        }
    }
}
