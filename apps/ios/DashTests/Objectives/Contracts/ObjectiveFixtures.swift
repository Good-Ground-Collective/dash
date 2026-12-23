import Foundation

@testable import Dash

/// The golden JSON Mission Control's tests write into `DashTests/Objectives/Fixtures`.
nonisolated enum ObjectiveFixtures {
    private static let objectiveNames = [
        "objectives-list",
        "objective-initiative",
        "objective-epic",
        "objective-detail-initiative",
        "objective-detail-epic",
    ]

    private static let missionNames = [
        "mission-running-epic",
        "mission-initiative",
        "mission-unknown-action",
        "mission-complete",
        "mission-stop-pending",
        "mission-stop-delivered",
        "mission-stop-expired",
        "mission-none",
    ]

    /// JSON Schemas of the wire contracts. They are committed so that a loosened field shows as a change, and
    /// are never decoded.
    private static let schemaNames = [
        "objectives.schema",
        "objective.schema",
        "objective-detail.schema",
        "objective-mission.schema",
    ]

    static var allNames: [String] {
        objectiveNames + missionNames + schemaNames
    }

    static func decode<Body: Decodable>(_ type: Body.Type, from name: String) throws -> Body {
        try JSONDecoder.missionControl.decode(type, from: GoldenFixtures.data(named: name))
    }
}
