import Foundation
import UniformTypeIdentifiers
import UserNotifications

/// Fetches a push's thumbnail as something a notification can show. The image stays a file from end to
/// end and is never decoded, because a notification extension has very little memory.
nonisolated struct ThumbnailDownload: Sendable {
    private static let timeout: TimeInterval = 15

    let origin: ArtifactOrigin
    let session: URLSession

    /// A session that gives up on a thumbnail after 15 seconds, however slowly it is still arriving.
    static func makeSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = timeout
        configuration.timeoutIntervalForResource = timeout
        return URLSession(configuration: configuration)
    }

    func attachment(from url: URL) async throws -> UNNotificationAttachment {
        let redirectPolicy = ThumbnailRedirectPolicy(origin: origin)
        let (downloaded, response) = try await session.download(from: url, delegate: redirectPolicy)
        let status = (response as? HTTPURLResponse)?.statusCode
        guard status == 200 else {
            throw ThumbnailDownloadFailed(status: status)
        }

        let file = FileManager.default.temporaryDirectory.appending(component: "\(UUID().uuidString).png")
        try FileManager.default.moveItem(at: downloaded, to: file)
        return try UNNotificationAttachment(
            identifier: "thumbnail",
            url: file,
            options: [UNNotificationAttachmentOptionsTypeHintKey: UTType.png.identifier]
        )
    }
}
