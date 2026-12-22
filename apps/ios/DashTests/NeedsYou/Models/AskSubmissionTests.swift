import Testing

@testable import Dash

struct AskSubmissionTests {
    @Test func closesWhenTheQuestionWasAnsweredElsewhere() async throws {
        let body = try NeedsYouFixtures.data(named: "question-closed-expired")
        let server = StubServer { request in
            request.method == "POST" ? StubResponse(status: 409, body: body) : .json(#"{"items":[]}"#)
        }
        let model = InboxModel.stubbed(by: server)
        let item = try NeedsYouFixtures.item(named: "needs-input-permission-ask")
        let itemId = try #require(item.itemId)
        let ask = try #require(item.openAsks.first)
        let submission = AskSubmission(ask: ask) { try await model.answer(itemId: itemId, request: $0) }

        await submission.allow()

        #expect(submission.state == .closed("Expired or withdrawn"))
        #expect(server.requests.map(\.method) == ["POST", "GET"])
    }

    @Test func sendsNothingWhileTheDraftIsInvalid() async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-plain-question")
        var sends = 0
        let submission = AskSubmission(ask: ask) { _ in sends += 1 }

        await submission.submitAnswers()

        #expect(sends == 0)
        let unanswered = AnswerDraftError.unanswered(header: ask.questions[0].header)
        #expect(submission.state == .failed(unanswered.localizedDescription))
    }
}
