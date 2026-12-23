import Foundation
import Testing

@testable import Dash

struct ObjectiveDetailTests {
    @Test func wordsEachEpicsProgressAndNoneWhenThereIsNothingToCount() throws {
        let detail = try detail(at: "2026-12-23T12:00:00Z", timeZone: .gmt)

        #expect(detail.epics.map(\.id) == ["E2", "E3", "E1"])
        #expect(detail.epics.map { $0.progress?.text } == [nil, "1 of 1 done", "1 of 3 done"])
    }

    @Test(arguments: [("GMT", "Due 31 Dec 2026"), ("America/New_York", "Due 31 Dec")])
    func wordsTheDueDateForTheViewersDay(zone: String, text: String) throws {
        let timeZone = try #require(TimeZone(identifier: zone))

        let detail = try detail(at: "2027-01-01T03:00:00Z", timeZone: timeZone)

        #expect(detail.due?.text == text)
    }

    private func detail(at instant: String, timeZone: TimeZone) throws -> ObjectiveDetail {
        let body = try ObjectiveFixtures.decode(ObjectiveResponse.self, from: "objective-initiative")
        let now = try #require(MissionControlTimestamp.date(from: instant))

        return ObjectiveDetail(objective: body.objective, mission: nil, profile: nil, now: now, timeZone: timeZone)
    }
}
