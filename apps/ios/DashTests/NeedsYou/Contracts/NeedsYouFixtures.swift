import Foundation

/// The golden JSON Mission Control's tests write into `DashTests/NeedsYou/Fixtures`.
nonisolated enum NeedsYouFixtures {
    static let itemNames = [
        "needs-input-plain-question",
        "needs-input-permission-ask",
        "needs-input-multi-select-artifacts",
        "needs-input-several-artifacts",
        "needs-input-wide-only-artifact",
        "needs-input-without-where-summary-asks",
        "stopped-responding",
        "major-break",
        "mention",
        "artifact-to-look-at",
    ]

    private static let closedNames = [
        "question-closed-answered",
        "question-closed-expired",
    ]

    static let listingName = "listing"

    /// JSON Schemas of the wire contracts. They are committed so that a loosened field shows as a change, and
    /// are never decoded.
    private static let schemaNames = [
        "needs-you-items.schema",
        "question-closed.schema",
    ]

    static var allNames: [String] {
        itemNames + closedNames + schemaNames + [listingName]
    }

    static func data(named name: String) throws -> Data {
        try GoldenFixtures.data(named: name)
    }

    static func jsonObject(named name: String) throws -> [String: Any] {
        let object = try JSONSerialization.jsonObject(with: data(named: name))
        guard let dictionary = object as? [String: Any] else {
            throw UnexpectedFixtureShape(name: name, expected: "a JSON object")
        }
        return dictionary
    }

    nonisolated struct UnexpectedFixtureShape: Error {
        let name: String
        let expected: String
    }
}
