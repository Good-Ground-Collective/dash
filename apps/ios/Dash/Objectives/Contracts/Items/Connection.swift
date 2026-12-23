import Foundation

/// A tracker connection the objectives are read from, and how its last read went.
nonisolated struct Connection: Decodable, Sendable, Equatable {
    let id: UUID
    let provider: String
    let accountLogin: String
    let site: String?
    let lastSyncedAt: Date?
    let lastError: String?
    /// True when the last good read hit a cap, so lists are partial.
    let truncated: Bool?
    let droppedKeys: [String]
}
