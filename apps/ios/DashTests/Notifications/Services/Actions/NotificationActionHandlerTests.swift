import Foundation
import Security
import Testing

@testable import Dash

struct NotificationActionHandlerTests {
    private final class Effects {
        var held = 0
        var released = 0
        var notices = 0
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
            postFallbackNotice: { [effects] in effects.notices += 1 },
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
        #expect(effects.notices == 0)
    }

    @Test(arguments: [
        (409, "QUESTION_CLOSED", 0),
        (409, "OTHER_CONFLICT", 1),
        (500, "SERVER_ERROR", 1),
    ])
    func postsTheNoticeUnlessTheQuestionHadClosed(status: Int, code: String, notices: Int) async {
        let server = StubServer { _ in .json(#"{"code":"\#(code)"}"#, status: status) }

        await makeHandler(server: server, loadToken: { "fake-token" })
            .run(.answer(itemId: itemId, request: request))

        #expect(effects.notices == notices)
        #expect(effects.released == 1)
    }

    @Test func postsTheNoticeWhenTheKeychainCannotBeRead() async {
        let server = StubServer { _ in .json("{}") }
        let handler = makeHandler(server: server) {
            throw KeychainFailure(status: errSecInteractionNotAllowed)
        }

        await handler.run(.answer(itemId: itemId, request: request))

        #expect(server.requests.isEmpty)
        #expect(effects.notices == 1)
    }

    @Test func staysQuietWhenTheSendIsCancelled() async {
        await makeHandler { _, _ in throw CancellationError() }
            .run(.answer(itemId: itemId, request: request))

        #expect(effects.notices == 0)
        #expect(effects.released == 1)
    }

    @Test func postsTheNoticeForAnAnswerThatCannotBeSent() async {
        await makeHandler { _, _ in }.run(.unsendable)

        #expect(effects.notices == 1)
        #expect(effects.released == 1)
    }

    @Test func opensTheItemWithoutBackgroundTime() async {
        await makeHandler { _, _ in }.run(.open(itemId: itemId))

        #expect(effects.opened == [itemId])
        #expect(effects.held == 0)
    }
}
