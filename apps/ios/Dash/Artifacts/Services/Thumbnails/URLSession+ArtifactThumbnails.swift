import Foundation

nonisolated extension URLSession {
    /// Loads thumbnails through a cache big enough to keep images. A thumbnail's address is the hash of
    /// its content, so a cached one never goes stale.
    static let artifactThumbnails: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.urlCache = URLCache(
            memoryCapacity: 32 * 1024 * 1024,
            diskCapacity: 256 * 1024 * 1024,
            directory: .cachesDirectory.appending(component: "ArtifactThumbnails")
        )
        return URLSession(configuration: configuration)
    }()
}
