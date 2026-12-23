import Foundation
import Synchronization
import Testing
import UserNotifications

@testable import Dash

nonisolated struct QuestionCategoryRegistrarTests {
    private func makeRegistrar(store: CategoryStore) -> QuestionCategoryRegistrar {
        QuestionCategoryRegistrar(
            registeredCategories: { store.categories },
            setCategories: { store.set($0) },
            loadHistory: { store.history },
            saveHistory: { store.save(history: $0) },
            pause: {}
        )
    }

    @Test func registersTheCategoryBesideTheOthers() async throws {
        let store = CategoryStore(holding: ["NEEDS_YOU"])
        let options = try AnswerOptions.stub()

        let identifier = await makeRegistrar(store: store).register(options)

        #expect(identifier == QuestionCategory.identifier(for: options.questionId))
        #expect(store.identifiers == ["NEEDS_YOU", identifier])
        #expect(store.history == [identifier])
    }

    @Test func stopsLookingForACategoryThatNeverAppears() async throws {
        let pauses = Mutex(0)
        let registrar = QuestionCategoryRegistrar(
            registeredCategories: { [] },
            setCategories: { _ in },
            loadHistory: { [] },
            saveHistory: { _ in },
            pause: { pauses.withLock { $0 += 1 } }
        )
        let options = try AnswerOptions.stub()

        let identifier = await registrar.register(options)

        #expect(identifier == QuestionCategory.identifier(for: options.questionId))
        #expect(pauses.withLock { $0 } == 10)
    }
}
