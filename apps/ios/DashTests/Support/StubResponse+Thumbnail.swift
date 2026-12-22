import Foundation

nonisolated extension StubResponse {
    /// A one-pixel PNG, as the artifact origin serves a thumbnail.
    static var thumbnail: StubResponse {
        let pixel =
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="
        return StubResponse(headers: ["Content-Type": "image/png"], body: Data(base64Encoded: pixel) ?? Data())
    }
}
