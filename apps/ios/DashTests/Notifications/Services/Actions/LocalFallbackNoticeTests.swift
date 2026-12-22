import Foundation
import Testing

@testable import Dash

struct LocalFallbackNoticeTests {
    @Test func theNoticeNamesTheItemThatFailed() throws {
        let itemId = UUID()

        let content = LocalFallbackNotice.request(for: itemId).content

        #expect(try PushPayload(userInfo: content.userInfo).itemId == itemId)
        #expect(content.body == "Couldn't send. Open Dash to answer.")
    }

    @Test func onlyNoticesForTheSameItemReplaceEachOther() {
        let itemId = UUID()

        let identifier = LocalFallbackNotice.request(for: itemId).identifier

        #expect(identifier == LocalFallbackNotice.request(for: itemId).identifier)
        #expect(identifier != LocalFallbackNotice.request(for: UUID()).identifier)
    }

    @Test func aNoticeWithNoItemNamesNone() throws {
        let request = LocalFallbackNotice.request(for: nil)

        #expect(try PushPayload(userInfo: request.content.userInfo).itemId == nil)
        #expect(!request.identifier.isEmpty)
    }
}
