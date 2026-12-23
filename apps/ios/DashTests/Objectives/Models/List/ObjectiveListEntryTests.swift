import Foundation
import Testing

@testable import Dash

struct ObjectiveListEntryTests {
    @Test func nestsEpicsInTheServersOrder() throws {
        let entries = try ObjectiveFixtures.decode(Objectives.self, from: "objectives-list").initiatives
            .map { ObjectiveListEntry($0, now: .now, timeZone: .gmt) }

        #expect(entries.map(\.id) == ["PVT_docs", "PVT_launch", "PVT_billing", "E4"])
        #expect(entries.map { $0.epics.map(\.id) } == [[], ["E2", "E3", "E1"], [], []])
    }

    @Test func listsAStandaloneEpicAsOneRow() throws {
        var body = try #require(
            JSONSerialization.jsonObject(with: GoldenFixtures.data(named: "objectives-list")) as? [String: Any]
        )
        var initiatives = try #require(body["initiatives"] as? [[String: Any]])
        initiatives[1]["standalone"] = true
        body["initiatives"] = initiatives
        let data = try JSONSerialization.data(withJSONObject: body)
        let launch = try JSONDecoder.missionControl.decode(Objectives.self, from: data).initiatives[1]

        let entry = ObjectiveListEntry(launch, now: .now, timeZone: .gmt)

        #expect(entry.id == "PVT_launch")
        #expect(entry.epics.isEmpty)
    }
}
