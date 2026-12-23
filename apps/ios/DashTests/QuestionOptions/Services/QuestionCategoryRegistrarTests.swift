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

        let identifier = try #require(await makeRegistrar(store: store).register(options))

        #expect(identifier == QuestionCategory.identifier(for: options.questionId))
        #expect(store.identifiers == ["NEEDS_YOU", identifier])
        #expect(store.history == [identifier])
    }

    @Test func restoresACategoryThatAnotherWriteRemoved() async throws {
        let store = CategoryStore(holding: ["NEEDS_YOU"])
        let registrar = QuestionCategoryRegistrar(
            registeredCategories: { store.categories },
            setCategories: {
                store.set($0)
                if store.writeCount == 1 {
                    let written = ["NEEDS_YOU", "ELSEWHERE"].map {
                        UNNotificationCategory(identifier: $0, actions: [], intentIdentifiers: [])
                    }
                    store.set(Set(written))
                }
            },
            loadHistory: { store.history },
            saveHistory: { store.save(history: $0) },
            pause: {}
        )
        let options = try AnswerOptions.stub()

        let identifier = try #require(await registrar.register(options))

        #expect(store.identifiers == ["NEEDS_YOU", "ELSEWHERE", identifier])
        #expect(store.history == [identifier])
    }

    /// Each read takes its answer and then gives way many times, so registrations that overlapped would
    /// both work from the set as it was before either wrote.
    @Test func overlappingRegistrationsKeepEachOthersCategories() async throws {
        let store = CategoryStore(holding: ["NEEDS_YOU"])
        let registrar = QuestionCategoryRegistrar(
            registeredCategories: {
                let categories = store.categories
                for _ in 0..<1_000 {
                    await Task.yield()
                }
                return categories
            },
            setCategories: { store.set($0) },
            loadHistory: { store.history },
            saveHistory: { store.save(history: $0) },
            pause: {}
        )
        let first = try AnswerOptions.stub()
        let second = try AnswerOptions.stub()

        async let firstIdentifier = registrar.register(first)
        async let secondIdentifier = registrar.register(second)
        let identifiers = await [firstIdentifier, secondIdentifier].compactMap(\.self)

        #expect(identifiers.count == 2)

        #expect(store.identifiers == Set(identifiers + ["NEEDS_YOU"]))
        #expect(store.history.sorted() == identifiers.sorted())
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

        #expect(identifier == nil)
        #expect(pauses.withLock { $0 } == 10)
    }
}
