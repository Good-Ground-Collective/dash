import Foundation

/// The golden JSON Mission Control's tests write into `DashTests/NeedsYou/Fixtures`.
nonisolated enum NeedsYouFixtures {
    private final class BundleToken {}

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

    static let closedNames = [
        "question-closed-answered",
        "question-closed-expired",
    ]

    static let listingName = "listing"

    /// JSON Schemas of the wire contracts. They are committed so that a loosened field shows as a change, and
    /// are never decoded.
    static let schemaNames = [
        "needs-you-items.schema",
        "question-closed.schema",
    ]

    static var bundledNames: Set<String> {
        let urls = bundle.urls(forResourcesWithExtension: "json", subdirectory: nil) ?? []
        return Set(urls.map { $0.deletingPathExtension().lastPathComponent })
    }

    private static var bundle: Bundle {
        Bundle(for: BundleToken.self)
    }

    static func data(named name: String) throws -> Data {
        guard let url = bundle.url(forResource: name, withExtension: "json") else {
            throw MissingFixture(name: name)
        }
        return try Data(contentsOf: url)
    }

    static func jsonObject(named name: String) throws -> [String: Any] {
        let object = try JSONSerialization.jsonObject(with: data(named: name))
        guard let dictionary = object as? [String: Any] else {
            throw UnexpectedFixtureShape(name: name, expected: "a JSON object")
        }
        return dictionary
    }

    nonisolated struct MissingFixture: Error {
        let name: String
    }

    nonisolated struct UnexpectedFixtureShape: Error {
        let name: String
        let expected: String
    }
}
