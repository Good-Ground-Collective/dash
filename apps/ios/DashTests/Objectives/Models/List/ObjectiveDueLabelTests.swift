import Foundation
import Testing

@testable import Dash

struct ObjectiveDueLabelTests {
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

    @Test func leavesOutTheYearWhileItIsStillThatYearForTheViewer() throws {
        let now = try #require(MissionControlTimestamp.date(from: "2027-01-01T03:00:00Z"))
        let timeZone = try #require(TimeZone(identifier: "America/New_York"))

        let due = ObjectiveDueLabel(DueDate(value: "2026-12-31", source: "tracker"), now: now, timeZone: timeZone)

        #expect(due?.text == "Due 31 Dec")
    }

    @Test(arguments: ["soon", "31/12/2026", ""])
    func readsOnlyACalendarDay(value: String) {
        #expect(ObjectiveDueLabel(DueDate(value: value, source: "tracker"), now: .now, timeZone: .gmt) == nil)
    }
}
