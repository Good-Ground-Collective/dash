import Foundation
import Testing

@testable import Dash

struct MissionControlDecodingTests {
    @Test(arguments: [
        ("2026-11-27T09:30:00.000Z", 1_795_771_800.0),
        ("2026-11-27T09:30:00Z", 1_795_771_800.0),
        ("2026-11-27T04:30:00.500-05:00", 1_795_771_800.5),
        ("2026-11-27T04:30:00-05:00", 1_795_771_800.0),
    ])
    func readsIsoTimestamps(text: String, seconds: Double) {
        #expect(MissionControlTimestamp.date(from: text) == Date(timeIntervalSince1970: seconds))
    }

    @Test(arguments: ["yesterday", "2026-11-27", ""])
    func readsNoTimestampFromOtherText(text: String) {
        #expect(MissionControlTimestamp.date(from: text) == nil)
    }
}
