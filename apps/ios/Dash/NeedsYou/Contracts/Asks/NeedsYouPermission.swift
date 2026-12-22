import Foundation

/// What a permission ask wants to run, and until when it can be answered.
nonisolated struct NeedsYouPermission: Decodable, Sendable, Equatable {
    let tool: String
    let command: String
    let cwd: String
    let reason: String?
    let expiresAt: Date
}
