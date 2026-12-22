import Foundation
import Testing

@testable import Dash

struct NeedsYouFailureMessageTests {
    @Test(arguments: [
        (#""answered","answeredIn":"terminal""#, "Already answered in the terminal"),
        (#""answered","answeredIn":"dash""#, "Already answered"),
        (#""withdrawn","answeredIn":null"#, "Expired or withdrawn"),
        (#""cancelled","answeredIn":null"#, "Expired or withdrawn"),
    ])
    func saysHowAClosedQuestionEnded(closed: String, message: String) {
        let body = """
            {"statusCode":409,"code":"QUESTION_CLOSED","error":"Conflict","message":"Closed",
             "closed":{"outcome":\(closed)}}
            """

        #expect(NeedsYouFailureMessage.closedQuestion(for: error(status: 409, body: body)) == message)
    }

    @Test(arguments: [
        ("question-closed-answered", "Already answered in the terminal"),
        ("question-closed-expired", "Expired or withdrawn"),
    ])
    func readsTheGoldenClosedBodies(name: String, message: String) throws {
        let body = String(decoding: try NeedsYouFixtures.data(named: name), as: UTF8.self)

        #expect(NeedsYouFailureMessage.closedQuestion(for: error(status: 409, body: body)) == message)
    }

    @Test(arguments: [
        (409, #"{"code":"NEEDS_YOU_ITEM_ASKED","message":"Asked"}"#, "Answer the open question first"),
        (400, #"{"code":"ANSWER_COUNT_MISMATCH","message":"Wrong count"}"#, "Wrong count"),
        (404, #"{"code":"QUESTION_NOT_FOUND","message":"No agent"}"#, "No agent"),
        (500, #"{"message":"boom"}"#, "Couldn't reach Dash. Try again."),
    ])
    func wordsARefusedAction(status: Int, body: String, message: String) {
        #expect(NeedsYouFailureMessage.action(for: error(status: status, body: body)) == message)
    }

    private func error(status: Int, body: String) -> DashClientError {
        guard
            let response = HTTPURLResponse(
                url: DashTransport.productionBaseURL,
                statusCode: status,
                httpVersion: nil,
                headerFields: nil
            )
        else {
            return .invalidResponse
        }
        return DashClientError.decoding(response: response, body: Data(body.utf8))
    }
}
