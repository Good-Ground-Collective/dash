import Foundation
import Testing
import UniformTypeIdentifiers
import UserNotifications

@testable import Dash

struct ThumbnailDownloadTests {
    private let origin: ArtifactOrigin
    private let url: URL

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.doublel.studio"])
        )
        url = try #require(URL(string: "https://artifacts.doublel.studio/t/abc.png"))
    }

    private func makeDownload(from server: StubServer) -> ThumbnailDownload {
        ThumbnailDownload(origin: origin, session: server.makeSession())
    }

    @Test func attachesAValidImageAsAPNGFile() async throws {
        let server = StubServer { _ in .thumbnail }

        let attachment = try await makeDownload(from: server).attachment(from: url)

        #expect(attachment.identifier == "thumbnail")
        #expect(attachment.type == UTType.png.identifier)
        #expect(attachment.url.pathExtension == "png")
        #expect(server.requests.map(\.url) == [url])
    }

    @Test func failsOnAStatusOtherThan200() async {
        let server = StubServer { _ in .json("{}", status: 404) }
        let download = makeDownload(from: server)

        await #expect(throws: ThumbnailDownloadFailed(status: 404)) {
            _ = try await download.attachment(from: url)
        }
    }

    @Test func followsARedirectWithinTheOrigin() async throws {
        let target = try #require(URL(string: "https://artifacts.doublel.studio/t/def.png"))
        let server = StubServer { [url] request in
            request.url == url ? .redirect(to: target.absoluteString) : .thumbnail
        }

        let attachment = try await makeDownload(from: server).attachment(from: url)

        #expect(attachment.identifier == "thumbnail")
        #expect(server.requests.map(\.url) == [url, target])
    }

    @Test(arguments: [
        "https://example.com/t/abc.png",
        "https://artifacts.doublel.studio:8443/t/abc.png",
        "http://artifacts.doublel.studio/t/abc.png",
    ])
    func refusesARedirectAwayFromTheOrigin(location: String) async {
        let server = StubServer { [url] request in
            request.url == url ? .redirect(to: location) : .thumbnail
        }
        let download = makeDownload(from: server)

        await #expect(throws: ThumbnailDownloadFailed(status: 302)) {
            _ = try await download.attachment(from: url)
        }
        #expect(server.requests.map(\.url) == [url])
    }
}
