import Foundation
import Testing
import UniformTypeIdentifiers
import UserNotifications

@testable import Dash

struct ThumbnailDownloadTests {
    private let url: URL

    init() throws {
        url = try #require(URL(string: "https://artifacts.doublel.studio/t/abc.png"))
    }

    @Test func attachesAValidImageAsAPNGFile() async throws {
        let server = StubServer { _ in .thumbnail }

        let attachment = try await ThumbnailDownload(session: server.makeSession()).attachment(from: url)

        #expect(attachment.identifier == "thumbnail")
        #expect(attachment.type == UTType.png.identifier)
        #expect(attachment.url.pathExtension == "png")
        #expect(server.requests.map(\.url) == [url])
    }

    @Test func failsOnAStatusOtherThan200() async {
        let server = StubServer { _ in .json("{}", status: 404) }
        let download = ThumbnailDownload(session: server.makeSession())

        await #expect(throws: ThumbnailDownloadFailed(status: 404)) {
            _ = try await download.attachment(from: url)
        }
    }
}
