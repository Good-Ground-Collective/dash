import Foundation

/// The sample pushes beside this file, which `xcrun simctl push` also takes.
nonisolated enum PushSamples {
    private final class BundleToken {}

    static func userInfo(named name: String) throws -> [AnyHashable: Any] {
        guard let url = Bundle(for: BundleToken.self).url(forResource: name, withExtension: "apns") else {
            throw MissingSample(name: name)
        }
        let object = try JSONSerialization.jsonObject(with: Data(contentsOf: url))
        guard let userInfo = object as? [AnyHashable: Any] else {
            throw MissingSample(name: name)
        }
        return userInfo
    }

    nonisolated struct MissingSample: Error {
        let name: String
    }
}
