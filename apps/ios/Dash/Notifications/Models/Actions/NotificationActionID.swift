/// The buttons a notification can offer.
nonisolated enum NotificationActionID: String, Sendable {
    case allow = "ALLOW"
    case deny = "DENY"
    case reply = "REPLY"
    case open = "OPEN"
}
