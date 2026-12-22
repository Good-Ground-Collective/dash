import Foundation
import Testing
import UserNotifications

@testable import Dash

nonisolated struct NotificationDeliveryTests {
    private let origin: ArtifactOrigin
    private let url: URL
    private let log = DeliveryLog()
    private let plain = DeliveryLog.Entry(title: "Pick a chart", attachments: [])

    init() throws {
        origin = try #require(
            ArtifactOrigin(infoDictionary: [ArtifactOrigin.infoKey: "https://artifacts.doublel.studio"])
        )
        url = try #require(URL(string: "https://artifacts.doublel.studio/t/abc.png"))
    }

    private func makeDelivery() -> NotificationDelivery {
        let content = UNMutableNotificationContent()
        content.title = "Pick a chart"
        return NotificationDelivery(content: content) { [log] in log.record($0) }
    }

    private func makeDownload(from server: StubServer) -> ThumbnailDownload {
        ThumbnailDownload(origin: origin, session: server.makeSession())
    }

    @Test func deliversTheThumbnailOnceItArrives() async {
        let server = StubServer { _ in .thumbnail }
        let delivery = makeDelivery()

        delivery.fetchThumbnail(at: url, using: makeDownload(from: server))
        await log.waitForDelivery()
        delivery.deliver()

        #expect(log.entries == [DeliveryLog.Entry(title: "Pick a chart", attachments: ["thumbnail"])])
    }

    @Test func deliversTheOriginalWhenTheDownloadFails() async {
        let server = StubServer { _ in .json("{}", status: 500) }

        makeDelivery().fetchThumbnail(at: url, using: makeDownload(from: server))
        await log.waitForDelivery()

        #expect(log.entries == [plain])
    }

    @Test func deliversTheOriginalAtOnceWithoutAThumbnail() {
        let server = StubServer { _ in .thumbnail }

        makeDelivery().fetchThumbnail(at: nil, using: makeDownload(from: server))

        #expect(log.entries == [plain])
        #expect(server.requests.isEmpty)
    }

    @Test func deliversTheOriginalOnceWhenTimeRunsOut() async {
        let gate = StubGate()
        let server = StubServer { _ in
            var response = StubResponse.thumbnail
            response.gate = gate
            return response
        }
        let delivery = makeDelivery()
        delivery.fetchThumbnail(at: url, using: makeDownload(from: server))
        await gate.waitUntilHeld()

        delivery.deliver()
        delivery.deliver()

        #expect(log.entries == [plain])
    }

    /// A download holds on to its delivery until it has finished, so once the delivery is gone every
    /// request it was going to make has reached the server.
    @Test(.timeLimit(.minutes(1))) func startsNoDownloadAfterDelivering() async {
        let server = StubServer { _ in .thumbnail }
        var delivery: NotificationDelivery? = makeDelivery()
        weak let released = delivery

        delivery?.deliver()
        delivery?.fetchThumbnail(at: url, using: makeDownload(from: server))
        delivery = nil
        while released != nil {
            await Task.yield()
        }

        #expect(server.requests.isEmpty)
        #expect(log.entries == [plain])
    }
}
