import Foundation
import Testing

@testable import Dash

struct ObjectiveRowModelTests {
    private let initiatives: [InitiativeObjective]

    init() throws {
        initiatives = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list").initiatives
    }

    @Test(arguments: [
        ("PVT_launch", "0 of 3 done"),
        ("E1", "1 of 3 done"),
        ("PVT_docs", "40%"),
    ])
    func wordsProgressByItsSource(id: String, text: String) throws {
        let row = try row(id)

        #expect(row.progress?.text == text)
    }

    @Test(arguments: ["E2", "PVT_billing"])
    func showsNoProgressWhenNothingIsLinked(id: String) throws {
        #expect(try row(id).progress == nil)
    }

    @Test(arguments: [Dash.Progress.unknown, .tracker(done: 0, review: 0, doing: 0, total: 0)])
    func showsNoProgressItCannotCount(progress: Dash.Progress) {
        #expect(ObjectiveProgressDisplay(progress) == nil)
    }

    @Test(arguments: [
        ("E2", "Due 1 Dec", true),
        ("PVT_launch", "Due 31 Dec", false),
        ("E1", "Due 15 Jan 2027", false),
    ])
    func marksADayBeforeTodayOverdue(id: String, text: String, isOverdue: Bool) throws {
        let due = try #require(try row(id).due)

        #expect(due.text == text)
        #expect(due.isOverdue == isOverdue)
    }

    @Test(arguments: [
        ("2026-12-31T23:00:00Z", "GMT", false),
        ("2026-12-31T23:00:00Z", "Asia/Tokyo", true),
        ("2027-01-01T03:00:00Z", "America/New_York", false),
    ])
    func decidesTodayInTheViewersTimeZone(instant: String, zone: String, isOverdue: Bool) throws {
        let now = try #require(MissionControlTimestamp.date(from: instant))
        let timeZone = try #require(TimeZone(identifier: zone))

        let due = ObjectiveDueLabel(DueDate(value: "2026-12-31", source: "tracker"), now: now, timeZone: timeZone)

        #expect(due?.isOverdue == isOverdue)
    }

    @Test func carriesThePriorityAndNextTicket() throws {
        let row = try row("E1")

        #expect(row.priority == "P2")
        #expect(row.nextTicketTitle == "Ticket T3")
    }

    private func row(_ id: String) throws -> ObjectiveRowModel {
        let now = try #require(MissionControlTimestamp.date(from: "2026-12-23T12:00:00Z"))
        let summaries = initiatives.map(\.summary) + initiatives.flatMap { $0.epics.map(\.summary) }
        let summary = try #require(summaries.first { $0.id == id })
        return ObjectiveRowModel(summary, now: now, timeZone: .gmt)
    }
}
