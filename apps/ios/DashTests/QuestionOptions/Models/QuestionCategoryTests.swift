import Foundation
import Testing
import UserNotifications

@testable import Dash

struct QuestionCategoryTests {
    @Test(arguments: [
        ["Table"],
        ["Table", "Cards"],
        ["Table", "Cards", "List"],
        ["Table", "Cards", "List", String(repeating: "A long label ", count: 20)],
    ])
    func offersEachOptionAsAButtonThatRequiresUnlocking(labels: [String]) throws {
        let options = try AnswerOptions.stub(labels: labels)

        let category = QuestionCategory.category(for: options)

        let identifier = "QSS.\(options.questionId.uuidString)"
        #expect(category.identifier == identifier)
        #expect(category.actions.map(\.title) == labels)
        #expect(category.actions.map(\.identifier) == labels.indices.map { "\(identifier).\($0)" })
        #expect(category.actions.allSatisfy { $0.options == [.authenticationRequired] })
    }
}
