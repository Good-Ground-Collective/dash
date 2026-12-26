import Foundation
import Testing

@testable import Dash

struct PushPayloadTests {
    @Test(arguments: [
        ("permission-ask", "a0000000-0000-4000-8000-000000000003", "c0000000-0000-4000-8000-000000000003"),
        ("question", "a0000000-0000-4000-8000-000000000001", "c0000000-0000-4000-8000-000000000001"),
    ])
    func readsTheItemAndQuestion(sample: String, itemId: String, questionId: String) throws {
        let payload = try PushPayload(userInfo: PushSamples.userInfo(named: sample))

        #expect(payload.itemId == UUID(uuidString: itemId))
        #expect(payload.questionId == UUID(uuidString: questionId))
        #expect(payload.kind == "needs_input")
        #expect(payload.url?.host() == "dash.doublel.studio")
    }

    @Test func readsTheOptions() throws {
        let payload = try PushPayload(userInfo: PushSamples.userInfo(named: "question"))

        #expect(payload.answer?.questionId == payload.questionId)
        #expect(payload.answer?.labels == ["Table", "Cards"])
    }

    @Test func readsAPushWithNoQuestion() throws {
        let payload = try PushPayload(userInfo: PushSamples.userInfo(named: "needs-you"))

        #expect(payload.itemId == UUID(uuidString: "a0000000-0000-4000-8000-000000000004"))
        #expect(payload.questionId == nil)
    }

    @Test(
        arguments: [
            ("", nil, nil),
            (#", "kind": "something_new""#, "something_new", nil),
            (#", "kind": 7"#, nil, nil),
            (#", "url": 5"#, nil, nil),
            (#", "url": """#, nil, nil),
            (
                #", "url": "https://dash.doublel.studio/?needsYou=open&workspace=d5d2a959-7b8d-51b2-bbb7-30fe41aca000""#,
                nil,
                URL(string: "https://dash.doublel.studio/?needsYou=open&workspace=d5d2a959-7b8d-51b2-bbb7-30fe41aca000")
            ),
        ] as [(String, String?, URL?)]
    )
    func keepsTheItemAndQuestionWhateverElseItHolds(extra: String, kind: String?, url: URL?) throws {
        let itemId = UUID()
        let questionId = UUID()
        let json = #"{"itemId": "\#(itemId)", "questionId": "\#(questionId)"\#(extra)}"#
        let userInfo = try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [AnyHashable: Any])

        let payload = try PushPayload(userInfo: userInfo)

        #expect(payload == PushPayload(itemId: itemId, questionId: questionId, kind: kind, url: url, answer: nil))
    }

    @Test(arguments: [
        ("permission-ask", NotificationCategoryID.permissionAsk),
        ("question", .questionSingleSelect),
        ("needs-you", .needsYou),
    ])
    func samplesNameARegisteredCategory(sample: String, category: NotificationCategoryID) throws {
        let aps = try #require(try PushSamples.userInfo(named: sample)["aps"] as? [String: Any])

        #expect(aps["category"] as? String == category.rawValue)
    }

    @Test func rejectsUserInfoThatIsNotJSON() {
        #expect(throws: UnreadablePushPayload.self) {
            try PushPayload(userInfo: ["itemId": Date()])
        }
    }
}
