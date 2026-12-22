/// The `category` values Mission Control sends, which pick a notification's buttons.
nonisolated enum NotificationCategoryID: String, CaseIterable, Sendable {
    case permissionAsk = "PERMISSION_ASK"
    case questionSingleSelect = "QUESTION_SINGLE_SELECT"
    case needsYou = "NEEDS_YOU"
}
