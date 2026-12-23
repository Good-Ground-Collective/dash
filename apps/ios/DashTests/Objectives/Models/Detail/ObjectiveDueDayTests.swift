import Foundation
import Testing

@testable import Dash

struct ObjectiveDueDayTests {
    private let now = Date(timeIntervalSince1970: 1_795_694_400)

    @Test(
        arguments: [
            ("2026-12-12", "12 Dec"),
            ("2027-01-15", "15 Jan 2027"),
            ("someday", "someday"),
        ]
    )
    func addsTheYearOnlyWhenItIsNotTheCurrentOne(value: String, label: String) {
        #expect(ObjectiveDueDay.label(for: value, at: now, locale: Locale(identifier: "en_GB")) == label)
    }
}
