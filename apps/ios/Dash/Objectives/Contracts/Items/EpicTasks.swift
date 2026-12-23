import Foundation

/// An epic's tasks. `items` is capped, so `total` can exceed its count.
nonisolated struct EpicTasks: Decodable, Sendable, Equatable {
    let items: [EpicTask]
    let total: Int
    /// The URL of every task, with no cap.
    let urls: [URL]
}
