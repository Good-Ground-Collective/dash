import Foundation

/// What the list says about one tracker connection's last sync.
nonisolated struct ConnectionSyncStatus: Identifiable, Equatable, Sendable {
    private static let staleAfter: TimeInterval = 60 * 60

    let id: UUID
    let providerName: String
    let accountLogin: String
    let error: String?
    /// When the connection last synced, only if that was more than an hour ago.
    let staleSince: Date?

    init(_ connection: Connection, now: Date) {
        id = connection.id
        providerName =
            switch connection.provider {
            case "github": "GitHub"
            case "jira": "Jira"
            default: connection.provider.capitalized
            }
        accountLogin = connection.accountLogin
        error = connection.lastError
        staleSince = connection.lastSyncedAt.flatMap { now.timeIntervalSince($0) > Self.staleAfter ? $0 : nil }
    }
}
