import UserNotifications

/// Registers the category that puts a question's options on its notification.
nonisolated struct QuestionCategoryRegistrar: Sendable {
    private static let confirmationAttempts = 10

    let registeredCategories: @Sendable () async -> Set<UNNotificationCategory>
    let setCategories: @Sendable (Set<UNNotificationCategory>) -> Void
    /// The identifiers of the question categories added so far, the longest registered first.
    let loadHistory: @Sendable () -> [String]
    let saveHistory: @Sendable ([String]) -> Void
    /// Waits briefly between looks for the new category.
    let pause: @Sendable () async throws -> Void

    /// Returns the identifier to give the notification.
    func register(_ options: AnswerOptions) async -> String {
        let category = QuestionCategory.category(for: options)
        let addition = QuestionCategoryAddition(
            of: category,
            to: await registeredCategories(),
            history: loadHistory()
        )
        setCategories(addition.categories)
        saveHistory(addition.history)
        await confirm(category.identifier)
        return category.identifier
    }

    /// Registering returns before iOS has necessarily stored the category, so this looks for it a few
    /// times before the notification that needs it is delivered.
    private func confirm(_ identifier: String) async {
        for _ in 0..<Self.confirmationAttempts {
            if await registeredCategories().contains(where: { $0.identifier == identifier }) {
                return
            }
            do {
                try await pause()
            } catch {
                return
            }
        }
    }
}
