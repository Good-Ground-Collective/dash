import Synchronization
import UserNotifications

/// Records what a content handler was called with.
nonisolated final class DeliveryLog: Sendable {
    struct Entry: Equatable, Sendable {
        let title: String
        let attachments: [String]
        var category = ""
    }

    private let recorded = Mutex<[Entry]>([])
    private let arrivals = AsyncStream<Void>.makeStream()

    var entries: [Entry] {
        recorded.withLock { $0 }
    }

    func record(_ content: UNNotificationContent) {
        let entry = Entry(
            title: content.title,
            attachments: content.attachments.map(\.identifier),
            category: content.categoryIdentifier
        )
        recorded.withLock { $0.append(entry) }
        arrivals.continuation.yield()
    }

    /// Returns once the handler has been called.
    func waitForDelivery() async {
        var calls = arrivals.stream.makeAsyncIterator()
        _ = await calls.next()
    }
}
