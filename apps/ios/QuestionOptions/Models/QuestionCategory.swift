import UserNotifications

/// The category registered for one question, `QSS.<questionId>`, whose buttons are that question's
/// options. Each question has its own because iOS fixes a category's button titles, and sharing one would
/// let a later push rewrite the buttons of every earlier notification.
nonisolated enum QuestionCategory {
    static let prefix = "QSS."

    static func identifier(for questionId: UUID) -> String {
        prefix + questionId.uuidString
    }

    static func isQuestionCategory(_ identifier: String) -> Bool {
        identifier.hasPrefix(prefix)
    }

    /// Every button requires unlocking, since it answers for the person.
    static func category(for options: AnswerOptions) -> UNNotificationCategory {
        let actions = options.labels.enumerated().map { index, label in
            UNNotificationAction(
                identifier: OptionActionID(questionId: options.questionId, index: index).rawValue,
                title: label,
                options: [.authenticationRequired]
            )
        }
        return UNNotificationCategory(
            identifier: identifier(for: options.questionId),
            actions: actions,
            intentIdentifiers: []
        )
    }
}
