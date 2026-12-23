import Foundation

/// The golden JSON Mission Control's tests write into each feature's `Fixtures` folder. The test bundle holds them
/// flat, so no two features share a file name.
nonisolated enum GoldenFixtures {
    private final class BundleToken {}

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

    private nonisolated struct MissingFixture: Error {
        let name: String
    }
}
