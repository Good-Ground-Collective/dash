import Foundation
import Testing

@testable import Dash

struct AnswerOptionsTests {
    private static let questionId = "c0000000-0000-4000-8000-000000000001"

    private func options(from answer: String) throws -> AnswerOptions? {
        let json = Data(#"{"answer": \#(answer)}"#.utf8)
        let userInfo = try #require(try JSONSerialization.jsonObject(with: json) as? [AnyHashable: Any])
        return AnswerOptions(userInfo: userInfo)
    }

    @Test(arguments: [["A"], ["A", "B"], ["A", "B", "C"], ["A", "B", "C", "D"]])
    func readsOneToFourOptions(labels: [String]) throws {
        let list = labels.map { "\"\($0)\"" }.joined(separator: ",")

        let options = try options(from: #"{"questionId": "\#(Self.questionId)", "options": [\#(list)]}"#)

        #expect(options?.questionId == UUID(uuidString: Self.questionId))
        #expect(options?.labels == labels)
    }

    @Test(arguments: [
        "null",
        #""yes""#,
        #"{"options": ["A"]}"#,
        #"{"questionId": "c0000000-0000-4000-8000-000000000001"}"#,
        #"{"questionId": "not-a-question", "options": ["A"]}"#,
        #"{"questionId": "c0000000-0000-4000-8000-000000000001", "options": []}"#,
        #"{"questionId": "c0000000-0000-4000-8000-000000000001", "options": ["A","B","C","D","E"]}"#,
        #"{"questionId": "c0000000-0000-4000-8000-000000000001", "options": [1]}"#,
    ])
    func readsNothingFromAMalformedAnswer(answer: String) throws {
        #expect(try options(from: answer) == nil)
    }

    @Test func readsNothingWithoutAnAnswer() {
        #expect(AnswerOptions(userInfo: ["itemId": "x"]) == nil)
    }
}
