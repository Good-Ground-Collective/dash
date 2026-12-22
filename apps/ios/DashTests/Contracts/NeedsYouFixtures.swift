import Foundation

/// The golden JSON Mission Control's tests write into `DashTests/Fixtures`.
nonisolated enum NeedsYouFixtures {
    private final class BundleToken {}

    static let itemNames = [
        "needs-input-plain-question",
        "needs-input-permission-ask",
        "needs-input-multi-select-artifacts",
        "needs-input-without-where-summary-asks",
        "stopped-responding",
        "major-break",
        "mention",
        "artifact-to-look-at",
    ]

    static let closedNames = [
        "question-closed-answered",
        "question-closed-expired",
    ]

    static func data(named name: String) throws -> Data {
        let bundle = Bundle(for: BundleToken.self)
        guard let url = bundle.url(forResource: name, withExtension: "json")
            ?? bundle.url(forResource: name, withExtension: "json", subdirectory: "Fixtures")
        else {
            throw MissingFixture(name: name)
        }
        return try Data(contentsOf: url)
    }

    static func jsonObject(named name: String) throws -> [String: Any] {
        let object = try JSONSerialization.jsonObject(with: data(named: name))
        guard let dictionary = object as? [String: Any] else {
            throw MissingFixture(name: name)
        }
        return dictionary
    }

    nonisolated struct MissingFixture: Error {
        let name: String
    }
}
