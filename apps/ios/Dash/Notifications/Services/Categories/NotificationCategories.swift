import UserNotifications

/// The fixed categories registered at launch. iOS fixes a category's button titles, so they are generic.
nonisolated enum NotificationCategories {
    /// Registers the fixed categories beside whatever else is registered. iOS replaces the whole set at
    /// once, and the notification extension adds a category for each question with options, so the current
    /// set is read first and those are carried over.
    static func register(
        reading registered: () async -> Set<UNNotificationCategory>,
        writing register: (Set<UNNotificationCategory>) -> Void
    ) async {
        register(merged(into: await registered()))
    }

    /// The set with its fixed categories replaced by this build's.
    private static func merged(into registered: Set<UNNotificationCategory>) -> Set<UNNotificationCategory> {
        let fixed = Set(NotificationCategoryID.allCases.map(\.rawValue))
        return registered.filter { !fixed.contains($0.identifier) }.union(all)
    }

    static var all: Set<UNNotificationCategory> {
        Set(NotificationCategoryID.allCases.map(category))
    }

    private static func category(_ id: NotificationCategoryID) -> UNNotificationCategory {
        UNNotificationCategory(identifier: id.rawValue, actions: actions(for: id), intentIdentifiers: [])
    }

    private static func actions(for id: NotificationCategoryID) -> [UNNotificationAction] {
        switch id {
        case .permissionAsk: [allow, deny]
        case .questionSingleSelect: [reply, open]
        case .needsYou: [open]
        }
    }

    private static var allow: UNNotificationAction {
        UNNotificationAction(
            identifier: NotificationActionID.allow.rawValue,
            title: String(localized: "Allow once"),
            options: [.authenticationRequired]
        )
    }

    private static var deny: UNNotificationAction {
        UNNotificationAction(
            identifier: NotificationActionID.deny.rawValue,
            title: String(localized: "Deny"),
            options: [.destructive, .authenticationRequired]
        )
    }

    private static var reply: UNNotificationAction {
        UNTextInputNotificationAction(
            identifier: NotificationActionID.reply.rawValue,
            title: String(localized: "Reply"),
            options: [.authenticationRequired]
        )
    }

    private static var open: UNNotificationAction {
        UNNotificationAction(
            identifier: NotificationActionID.open.rawValue,
            title: String(localized: "Open"),
            options: [.foreground]
        )
    }
}
