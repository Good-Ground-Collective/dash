import Foundation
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

    @Test(arguments: [CancellationError(), URLError(.cancelled)] as [any Error])
    func staysReadyWhenTheSendIsCancelled(cancellation: any Error) async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")
        let submission = AskSubmission(ask: ask) { _ in throw cancellation }

        await submission.allow()

        #expect(submission.state == .ready)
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

    @Test func sendsTheNoteTypedOnADenial() async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-permission-ask")
        var sent: [NeedsYouAnswerRequest] = []
        let submission = AskSubmission(ask: ask) { sent.append($0) }
        var verdict = PermissionDraft(questionId: ask.questionId, permission: try #require(ask.permission))
        verdict.note = "Not that directory"

        submission.draft = .permission(verdict)
        await submission.deny()

        #expect(
            sent == [
                NeedsYouAnswerRequest(
                    questionId: ask.questionId,
                    reply: .decision(.deny(note: "Not that directory"))
                )
            ]
        )
    }

    @Test func sendsTheOptionThatTheChosenVariantStandsFor() async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-multi-select-artifacts")
        var sent: [NeedsYouAnswerRequest] = []
        let submission = AskSubmission(ask: ask) { sent.append($0) }
        let artifactId = try #require(ask.artifacts?.first?.artifactId)
        let shown = ArtifactVariantRef(artifactId: artifactId, key: "B")
        let choice = try #require(VariantChoices(ask: ask).choice(for: shown))
        var answers = QuestionsDraft(ask: ask)
        answers.questions[1].toggle("Dark")
        submission.draft = .questions(answers)

        submission.choose(choice)
        await submission.submitAnswers()

        #expect(
            sent.map(\.reply) == [
                .answers([
                    NeedsYouAnswer(selected: ["Grouped by bench"]),
                    NeedsYouAnswer(selected: ["Dark"]),
                ])
            ]
        )
    }

    @Test func keepsTheAnswersAsSentWhenAVariantIsChosenAfterwards() async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-multi-select-artifacts")
        let submission = AskSubmission(ask: ask) { _ in }
        let artifactId = try #require(ask.artifacts?.first?.artifactId)
        let shown = ArtifactVariantRef(artifactId: artifactId, key: "B")
        let choice = try #require(VariantChoices(ask: ask).choice(for: shown))
        var answers = QuestionsDraft(ask: ask)
        answers.questions[0].toggle("Dense table")
        answers.questions[1].toggle("Dark")
        submission.draft = .questions(answers)
        await submission.submitAnswers()
        try #require(submission.state == .sent)

        submission.choose(choice)

        #expect(submission.questionDrafts == answers.questions)
    }

    @Test func sendsTheAnswerChosenForAQuestion() async throws {
        let ask = try NeedsYouFixtures.ask(named: "needs-input-plain-question")
        var sent: [NeedsYouAnswerRequest] = []
        let submission = AskSubmission(ask: ask) { sent.append($0) }
        var answers = QuestionsDraft(ask: ask)
        answers.questions[0].toggle("Cards")

        submission.draft = .questions(answers)
        await submission.submitAnswers()

        #expect(
            sent == [
                NeedsYouAnswerRequest(
                    questionId: ask.questionId,
                    reply: .answers([NeedsYouAnswer(selected: ["Cards"])])
                )
            ]
        )
    }
}
