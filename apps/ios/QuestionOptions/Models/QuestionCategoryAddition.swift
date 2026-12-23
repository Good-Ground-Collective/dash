import UserNotifications

/// What to register once a question's category is added: only the most recently added question categories
/// are kept, so the set stays bounded. Categories that belong to no question are always kept.
nonisolated struct QuestionCategoryAddition {
    private static let limit = 32

    let categories: Set<UNNotificationCategory>
    /// The kept question categories' identifiers, the longest registered first.
    let history: [String]

    /// A registered question category missing from `history` counts as older than any listed there.
    init(
        of category: UNNotificationCategory,
        to registered: Set<UNNotificationCategory>,
        history: [String]
    ) {
        let registeredQuestions = Set(registered.map(\.identifier).filter(QuestionCategory.isQuestionCategory))
        let tracked = history.filter(registeredQuestions.contains)
        var order = registeredQuestions.subtracting(tracked).sorted() + tracked
        if !registeredQuestions.contains(category.identifier) {
            order.append(category.identifier)
        }
        let kept = Set(order.suffix(Self.limit))

        var categories = registered
        if !registeredQuestions.contains(category.identifier) {
            categories.insert(category)
        }
        self.categories = categories.filter {
            !QuestionCategory.isQuestionCategory($0.identifier) || kept.contains($0.identifier)
        }
        self.history = Array(order.suffix(Self.limit))
    }
}
