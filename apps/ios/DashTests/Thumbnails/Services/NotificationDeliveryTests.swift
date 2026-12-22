import Foundation
import Testing
import UserNotifications

@testable import Dash

nonisolated struct NotificationDeliveryTests {
    private let url: URL
    private let log = DeliveryLog()
    private let plain = DeliveryLog.Entry(title: "Pick a chart", attachments: [])

    init() throws {
        url = try #require(URL(string: "https://artifacts.doublel.studio/t/abc.png"))
    }

    private func makeDelivery() -> NotificationDelivery {
        let content = UNMutableNotificationContent()
        content.title = "Pick a chart"
        return NotificationDelivery(content: content) { [log] in log.record($0) }
    }

    @Test func deliversTheThumbnailOnceItArrives() async {
        let server = StubServer { _ in .thumbnail }
        let delivery = makeDelivery()

        delivery.fetchThumbnail(at: url, using: ThumbnailDownload(session: server.makeSession()))
        await log.waitForDelivery()
        delivery.deliver()

        #expect(log.entries == [DeliveryLog.Entry(title: "Pick a chart", attachments: ["thumbnail"])])
    }

    @Test func deliversTheOriginalWhenTheDownloadFails() async {
        let server = StubServer { _ in .json("{}", status: 500) }

        makeDelivery().fetchThumbnail(at: url, using: ThumbnailDownload(session: server.makeSession()))
        await log.waitForDelivery()

        #expect(log.entries == [plain])
    }

    @Test func deliversTheOriginalAtOnceWithoutAThumbnail() {
        let server = StubServer { _ in .thumbnail }

        makeDelivery().fetchThumbnail(at: nil, using: ThumbnailDownload(session: server.makeSession()))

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
        delivery.fetchThumbnail(at: url, using: ThumbnailDownload(session: server.makeSession()))
        await gate.waitUntilHeld()

        delivery.deliver()
        delivery.deliver()

        #expect(log.entries == [plain])
    }
}
