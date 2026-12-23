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

        delivery.deliver(withThumbnailAt: url, using: makeDownload(from: server))
        await log.waitForDelivery()
        delivery.deliver()

        #expect(log.entries == [DeliveryLog.Entry(title: "Pick a chart", attachments: ["thumbnail"])])
    }

    @Test func deliversWithItsOwnCategoryAndTheThumbnail() async {
        let server = StubServer { _ in .thumbnail }

        makeDelivery().deliver(withThumbnailAt: url, using: makeDownload(from: server)) { "QSS.1" }
        await log.waitForDelivery()

        let expected = DeliveryLog.Entry(title: "Pick a chart", attachments: ["thumbnail"], category: "QSS.1")
        #expect(log.entries == [expected])
    }

    @Test func deliversWithItsOwnCategoryWithoutAThumbnail() async {
        makeDelivery().deliver(withThumbnailAt: nil, using: nil) { "QSS.1" }
        await log.waitForDelivery()

        #expect(log.entries == [DeliveryLog.Entry(title: "Pick a chart", attachments: [], category: "QSS.1")])
    }

    @Test func keepsThePushedCategoryWhenNoneIsNamed() async {
        let server = StubServer { _ in .thumbnail }
        let delivery = makeDelivery()

        delivery.deliver(withThumbnailAt: url, using: makeDownload(from: server)) { nil }
        await log.waitForDelivery()
        delivery.deliver()

        #expect(log.entries == [DeliveryLog.Entry(title: "Pick a chart", attachments: ["thumbnail"])])
    }

    @Test(.timeLimit(.minutes(1))) func deliversTheOriginalOnceWhenTimeRunsOutBeforeTheCategory() async {
        let gate = StubGate()
        let delivery = makeDelivery()
        async let preparation: Void = TaskWitness.waitForTasks {
            delivery.deliver(withThumbnailAt: nil, using: nil) {
                await withCheckedContinuation { continuation in
                    gate.hold { continuation.resume(returning: "QSS.1") }
                }
            }
        }
        await gate.waitUntilHeld()

        delivery.deliver()
        delivery.deliver()
        gate.open()
        await preparation

        #expect(log.entries == [plain])
    }

    @Test func deliversTheOriginalWhenTheDownloadFails() async {
        let server = StubServer { _ in .json("{}", status: 500) }

        makeDelivery().deliver(withThumbnailAt: url, using: makeDownload(from: server))
        await log.waitForDelivery()

        #expect(log.entries == [plain])
    }

    @Test func deliversTheOriginalAtOnceWithoutAThumbnail() {
        let server = StubServer { _ in .thumbnail }

        makeDelivery().deliver(withThumbnailAt: nil, using: makeDownload(from: server))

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
        delivery.deliver(withThumbnailAt: url, using: makeDownload(from: server))
        await gate.waitUntilHeld()

        delivery.deliver()
        delivery.deliver()

        #expect(log.entries == [plain])
    }

    @Test(.timeLimit(.minutes(1))) func startsNoDownloadAfterDelivering() async {
        let server = StubServer { _ in .thumbnail }
        let delivery = makeDelivery()
        delivery.deliver()

        await TaskWitness.waitForTasks {
            delivery.deliver(withThumbnailAt: url, using: makeDownload(from: server))
        }

        #expect(server.requests.isEmpty)
        #expect(log.entries == [plain])
    }
}
