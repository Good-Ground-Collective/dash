import UserNotifications

/// The fixed categories registered at launch. iOS fixes a category's button titles, so they are generic.
nonisolated enum NotificationCategories {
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
