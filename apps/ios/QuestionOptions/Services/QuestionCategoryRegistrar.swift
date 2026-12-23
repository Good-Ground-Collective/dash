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

    private let queue = RegistrationQueue()

    /// Calls on one registrar and its copies take turns. Waits briefly for iOS to store the category, and
    /// returns `nil` when that wait gives up.
    func register(_ options: AnswerOptions) async -> String? {
        await queue.run { await add(options) }
    }

    private func add(_ options: AnswerOptions) async -> String? {
        let category = QuestionCategory.category(for: options)
        write(category, beside: await registeredCategories())
        return await confirm(category) ? category.identifier : nil
    }

    private func write(_ category: UNNotificationCategory, beside registered: Set<UNNotificationCategory>) {
        let addition = QuestionCategoryAddition(of: category, to: registered, history: loadHistory())
        setCategories(addition.categories)
        saveHistory(addition.history)
    }

    /// Registering returns before iOS has necessarily stored the category, so this looks for it a few
    /// times. A look that misses it adds it again to what was just read, in case a write from elsewhere
    /// replaced the set.
    private func confirm(_ category: UNNotificationCategory) async -> Bool {
        for _ in 0..<Self.confirmationAttempts {
            let registered = await registeredCategories()
            if registered.contains(where: { $0.identifier == category.identifier }) {
                return true
            }
            write(category, beside: registered)
            do {
                try await pause()
            } catch {
                return false
            }
        }
        return false
    }
}
