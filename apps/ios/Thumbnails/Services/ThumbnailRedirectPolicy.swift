import Foundation

/// Follows a thumbnail's redirects only while they stay on the artifact origin. A refused redirect
/// leaves the redirect response as the download's answer.
nonisolated final class ThumbnailRedirectPolicy: NSObject, URLSessionTaskDelegate {
    private let origin: ArtifactOrigin

    init(origin: ArtifactOrigin) {
        self.origin = origin
    }

    /// `@concurrent` because Swift 6.4 crashes compiling the Objective-C thunk for a delegate method that
    /// runs on its caller's actor.
    @concurrent
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest
    ) async -> URLRequest? {
        guard let url = request.url, origin.serves(url) else {
            return nil
        }
        return request
    }
}
