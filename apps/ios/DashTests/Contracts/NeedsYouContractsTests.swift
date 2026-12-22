import Foundation
import Testing

@testable import Dash

nonisolated struct BadField: Sendable {
    let fixture: String
    let field: String
    let value: String?
}

struct NeedsYouContractsTests {
    @Test(arguments: NeedsYouFixtures.itemNames)
    func decodesEveryItemFixture(name: String) throws {
        let data = try NeedsYouFixtures.data(named: name)

        let item = try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)

        #expect(item.isKnown)
    }

    @Test func decodesTheListingAndKeepsEveryKind() throws {
        let listing = try NeedsYouListing.decode(from: NeedsYouFixtures.data(named: "listing"))

        #expect(listing.items.count == NeedsYouFixtures.itemNames.count)
        #expect(listing.items.allSatisfy { $0.isKnown })
    }

    @Test func readsAPlainQuestionAsk() throws {
        let item = try decodeAgentItem(named: "needs-input-plain-question")

        #expect(item.asks.count == 1)
        #expect(item.asks[0].permission == nil)
        #expect(item.asks[0].questions[0].options.map(\.label) == ["Table", "Cards"])
        #expect(item.asks[0].questions[0].multiSelect == false)
        #expect(item.asks[0].links?.repository == "acme/lps-api")
    }

    @Test func readsAPermissionAskWithItsExpiry() throws {
        let item = try decodeAgentItem(named: "needs-input-permission-ask")

        let permission = try #require(item.asks.first?.permission)
        #expect(permission.tool == "Bash")
        #expect(permission.command == "pnpm test")
        #expect(permission.expiresAt == Date(timeIntervalSince1970: 1_795_773_300))
    }

    @Test func readsAMultiSelectAskWithArtifactHistory() throws {
        let item = try decodeAgentItem(named: "needs-input-multi-select-artifacts")

        let ask = try #require(item.asks.first)
        #expect(ask.questions.count == 2)
        #expect(ask.questions[0].multiSelect)
        #expect(ask.questions[0].options[0].variant?.key == "A")
        let artifact = try #require(ask.artifacts?.first)
        #expect(artifact.history.map(\.version) == [2, 3])
        #expect(artifact.variants[1].thumbnails.compact == nil)
        #expect(artifact.variants[0].thumbnails.wide != nil)
    }

    @Test func readsAnItemWithoutWhereSummaryOrAsks() throws {
        let item = try decodeAgentItem(named: "needs-input-without-where-summary-asks")

        #expect(item.where == nil)
        #expect(item.sessionSummary == nil)
        #expect(item.question == nil)
        #expect(item.asks.isEmpty)
    }

    @Test func readsAnOffsetTimestampAsTheSameInstant() throws {
        let data = try NeedsYouFixtures.data(named: "mention")

        let item = try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)

        guard case .mention(let mention) = item else {
            Issue.record("expected a mention")
            return
        }
        #expect(mention.openedAt == Date(timeIntervalSince1970: 1_795_769_100))
    }

    @Test(arguments: [
        ("2026-11-27T09:30:00.000Z", 1_795_771_800.0),
        ("2026-11-27T09:30:00Z", 1_795_771_800.0),
        ("2026-11-27T04:30:00.500-05:00", 1_795_771_800.5),
    ])
    func readsIsoTimestamps(text: String, seconds: Double) {
        #expect(NeedsYouTimestamp.date(from: text) == Date(timeIntervalSince1970: seconds))
    }

    @Test(arguments: ["orphaned_objective", "jira_due_issue", "something_new"])
    func decodesRetiredAndUnknownKindsToUnknown(kind: String) throws {
        let data = Data(#"{"id":"x","kind":"\#(kind)","anything":{"at":"all"}}"#.utf8)

        let item = try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)

        #expect(item == .unknown(kind: kind))
    }

    @Test func skipsUnknownKindsInTheListingAndKeepsTheRest() throws {
        let mention = try NeedsYouFixtures.jsonObject(named: "mention")
        let body: [String: Any] = [
            "items": [["id": "x", "kind": "jira_due_issue"], mention, ["id": "y", "kind": "from_the_future"]],
        ]

        let listing = try NeedsYouListing.decode(from: JSONSerialization.data(withJSONObject: body))

        #expect(listing.items.count == 1)
    }

    @Test(arguments: [
        BadField(fixture: "mention", field: "mention", value: "high"),
        BadField(fixture: "mention", field: "openedAt", value: "7"),
        BadField(fixture: "major-break", field: "workflow", value: "none"),
        BadField(fixture: "artifact-to-look-at", field: "artifactId", value: "not-a-uuid"),
        BadField(fixture: "needs-input-plain-question", field: "openedAt", value: "yesterday"),
        BadField(fixture: "stopped-responding", field: "id", value: nil),
    ])
    func failsOnAKnownKindWithABadField(bad: BadField) throws {
        var object = try NeedsYouFixtures.jsonObject(named: bad.fixture)
        object[bad.field] = bad.value ?? NSNull()
        let data = try JSONSerialization.data(withJSONObject: object)

        #expect(throws: DecodingError.self) {
            try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)
        }
    }

    @Test func failsOnAMentionWhoseUrgencyIsNotANumber() throws {
        var object = try NeedsYouFixtures.jsonObject(named: "mention")
        var mention = try #require(object["mention"] as? [String: Any])
        mention["urgency"] = "high"
        object["mention"] = mention
        let data = try JSONSerialization.data(withJSONObject: object)

        #expect(throws: DecodingError.self) {
            try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)
        }
    }

    @Test func failsTheWholeListingWhenAKnownItemIsMalformed() throws {
        var mention = try NeedsYouFixtures.jsonObject(named: "mention")
        mention.removeValue(forKey: "mention")
        let body: [String: Any] = ["items": [mention]]
        let data = try JSONSerialization.data(withJSONObject: body)

        #expect(throws: DecodingError.self) {
            try NeedsYouListing.decode(from: data)
        }
    }

    @Test func failsOnAnItemWithoutAKind() throws {
        let data = Data(#"{"id":"x"}"#.utf8)

        #expect(throws: DecodingError.self) {
            try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: data)
        }
    }

    @Test(arguments: [
        ("question-closed-answered", NeedsYouQuestionClosed.Closed.Outcome.answered, "terminal"),
        ("question-closed-expired", NeedsYouQuestionClosed.Closed.Outcome.withdrawn, nil),
    ] as [(String, NeedsYouQuestionClosed.Closed.Outcome, String?)])
    func readsAClosedBody(name: String, outcome: NeedsYouQuestionClosed.Closed.Outcome, answeredIn: String?) throws {
        let body = try JSONDecoder().decode(NeedsYouQuestionClosed.self, from: NeedsYouFixtures.data(named: name))

        #expect(body.statusCode == 409)
        #expect(body.code == "QUESTION_CLOSED")
        #expect(body.closed.outcome == outcome)
        #expect(body.closed.answeredIn == answeredIn)
    }

    @Test func encodesAnAnswerTheWayTheEndpointReadsIt() throws {
        let request = NeedsYouAnswerRequest(
            questionId: UUID(uuidString: "C0000000-0000-4000-8000-000000000001")!,
            answers: [NeedsYouAnswer(selected: ["Table"], other: "and a footer")]
        )

        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(request)) as? [String: Any]

        #expect(object?["questionId"] as? String == "C0000000-0000-4000-8000-000000000001")
        #expect(object?["decision"] == nil)
        let answers = object?["answers"] as? [[String: Any]]
        #expect(answers?.first?["selected"] as? [String] == ["Table"])
        #expect(answers?.first?["other"] as? String == "and a footer")
    }

    @Test func encodesADenyDecisionWithItsNote() throws {
        let request = NeedsYouAnswerRequest(
            questionId: UUID(),
            decision: NeedsYouDecision(behavior: .deny, note: "Not that directory")
        )

        let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(request)) as? [String: Any]

        let decision = object?["decision"] as? [String: Any]
        #expect(decision?["behavior"] as? String == "deny")
        #expect(decision?["note"] as? String == "Not that directory")
        #expect((object?["answers"] as? [Any])?.isEmpty == true)
    }

    private func decodeAgentItem(named name: String) throws -> AgentNeedsYouItem {
        let item = try JSONDecoder.needsYou.decode(NeedsYouItem.self, from: NeedsYouFixtures.data(named: name))
        guard case .needsInput(let agent) = item else {
            throw NeedsYouFixtures.MissingFixture(name: name)
        }
        return agent
    }
}
