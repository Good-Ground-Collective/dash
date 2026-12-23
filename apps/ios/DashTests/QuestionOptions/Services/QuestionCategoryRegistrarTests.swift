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

    /// The first read is held after it has taken its answer, so a registration that overlapped it would
    /// write before the first one did, and then lose what it wrote.
    @MainActor
    @Test(.timeLimit(.minutes(1))) func overlappingRegistrationsKeepEachOthersCategories() async throws {
        let store = CategoryStore(holding: ["NEEDS_YOU"])
        let gate = StubGate()
        let reads = Counter()
        let registrar = QuestionCategoryRegistrar(
            registeredCategories: {
                let categories = store.categories
                if reads.increment() == 1 {
                    await gate.holdUntilOpened()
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

        let firstRegistration = Task.immediate { await registrar.register(first) }
        await gate.waitUntilHeld()
        let secondRegistration = Task.immediate { await registrar.register(second) }
        gate.open()
        let identifiers = await [firstRegistration.value, secondRegistration.value].compactMap(\.self)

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
