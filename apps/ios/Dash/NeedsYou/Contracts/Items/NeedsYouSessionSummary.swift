import Foundation

/// What the session last said.
nonisolated struct NeedsYouSessionSummary: Decodable, Sendable, Equatable {
    let text: String
    let shortText: String?
}
