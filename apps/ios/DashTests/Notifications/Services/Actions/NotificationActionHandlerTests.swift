import Foundation
import Security
import Testing

@testable import Dash

struct NotificationActionHandlerTests {
    private final class Effects {
        var held = 0
        var released = 0
        var notices: [UUID?] = []
        var answered = 0
        var opened: [UUID?] = []
    }

    private let effects = Effects()
    private let itemId = UUID()
    private let request = NeedsYouAnswerRequest(questionId: UUID(), reply: .decision(.allow))

    private func makeHandler(
        sendAnswer: @escaping (UUID, NeedsYouAnswerRequest) async throws -> Void
    ) -> NotificationActionHandler {
        NotificationActionHandler(
            sendAnswer: sendAnswer,
            holdBackgroundTime: { [effects] in
                effects.held += 1
                return { effects.released += 1 }
            },
            postFallbackNotice: { [effects] in effects.notices.append($0) },
            didAnswer: { [effects] in effects.answered += 1 },
            openItem: { [effects] in effects.opened.append($0) }
        )
    }

    private func makeHandler(
        server: StubServer,
        loadToken: @escaping () throws -> String?
    ) -> NotificationActionHandler {
        let client = DashClient(
            loadToken: loadToken,
            deleteToken: {},
            session: server.makeSession(),
            didSignOut: {}
        )
        return makeHandler { try await client.answer(itemId: $0, request: $1) }
    }

    @Test func sendsTheAnswerInBackgroundTime() async throws {
        let server = StubServer { _ in .json("{}") }

        await makeHandler(server: server, loadToken: { "fake-token" })
            .run(.answer(itemId: itemId, request: request))

        let sent = try #require(server.requests.first)
        #expect(sent.method == "POST")
        #expect(sent.path == "/mc/api/needs-you/\(itemId.uuidString.lowercased())/answer")
        #expect(effects.held == 1)
        #expect(effects.released == 1)
        #expect(effects.notices.isEmpty)
        #expect(effects.answered == 1)
    }

    @Test(arguments: [
        (409, "QUESTION_CLOSED", true),
        (409, "OTHER_CONFLICT", false),
        (500, "SERVER_ERROR", false),
    ])
    func postsTheNoticeUnlessTheQuestionHadClosed(status: Int, code: String, isClosed: Bool) async {
        let server = StubServer { _ in .json(#"{"code":"\#(code)"}"#, status: status) }

        await makeHandler(server: server, loadToken: { "fake-token" })
            .run(.answer(itemId: itemId, request: request))

        #expect(effects.notices == (isClosed ? [] : [itemId]))
        #expect(effects.answered == (isClosed ? 1 : 0))
        #expect(effects.released == 1)
    }

    @Test func postsTheNoticeWhenTheKeychainCannotBeRead() async {
        let server = StubServer { _ in .json("{}") }
        let handler = makeHandler(server: server) {
            throw KeychainFailure(status: errSecInteractionNotAllowed)
        }

        await handler.run(.answer(itemId: itemId, request: request))

        #expect(server.requests.isEmpty)
        #expect(effects.notices == [itemId])
        #expect(effects.answered == 0)
    }

    @Test func staysQuietWhenTheSendIsCancelled() async {
        await makeHandler { _, _ in throw CancellationError() }
            .run(.answer(itemId: itemId, request: request))

        #expect(effects.notices.isEmpty)
        #expect(effects.answered == 0)
        #expect(effects.released == 1)
    }

    @Test func postsTheNoticeForAnAnswerThatCannotBeSent() async {
        await makeHandler { _, _ in }.run(.unsendable(itemId: itemId))

        #expect(effects.notices == [itemId])
        #expect(effects.answered == 0)
        #expect(effects.released == 1)
    }

    @Test func queuesTheQuestionAndPostsTheNoticeForAnUnmatchedOption() async {
        await makeHandler { _, _ in }.run(.unmatchedOption(itemId: itemId))

        #expect(effects.opened == [itemId])
        #expect(effects.notices == [itemId])
        #expect(effects.answered == 0)
        #expect(effects.released == 1)
    }

    @Test func opensTheItemWithoutBackgroundTime() async {
        await makeHandler { _, _ in }.run(.open(itemId: itemId))

        #expect(effects.opened == [itemId])
        #expect(effects.held == 0)
        #expect(effects.answered == 0)
    }

    @Test func ignoringDoesNothing() async {
        await makeHandler { _, _ in }.run(.ignore)

        #expect(effects.held == 0)
        #expect(effects.notices.isEmpty)
        #expect(effects.answered == 0)
    }
}
