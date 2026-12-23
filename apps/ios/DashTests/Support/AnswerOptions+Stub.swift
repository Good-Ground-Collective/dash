import Foundation

@testable import Dash

nonisolated extension AnswerOptions {
    static func stub(questionId: UUID = UUID(), labels: [String] = ["Table", "Cards"]) throws -> AnswerOptions {
        let answer: [String: Any] = ["questionId": questionId.uuidString, "options": labels]
        guard let options = AnswerOptions(userInfo: ["answer": answer]) else {
            throw UnreadableStub()
        }
        return options
    }

    private nonisolated struct UnreadableStub: Error {}
}
