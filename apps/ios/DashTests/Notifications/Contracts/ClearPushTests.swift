import Foundation
import Testing

@testable import Dash

struct ClearPushTests {
    @Test func readsTheNotificationsToRemove() throws {
        let userInfo = try PushSamples.userInfo(named: "clear")

        #expect(ClearPush.identifiers(in: userInfo) == ["c0000000-0000-4000-8000-000000000003"])
    }

    @Test(arguments: [
        #"{"aps": {"content-available": 1}}"#,
        #"{"aps": {"content-available": 1}, "clear": "c0000000-0000-4000-8000-000000000003"}"#,
        #"{"aps": {"content-available": 1}, "clear": [7]}"#,
    ])
    func ignoresAPushWithNoReadableList(json: String) throws {
        let userInfo = try #require(try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [AnyHashable: Any])

        #expect(ClearPush.identifiers(in: userInfo) == nil)
    }

    @Test func ignoresUserInfoThatIsNotJSON() {
        #expect(ClearPush.identifiers(in: ["clear": Date()]) == nil)
    }
}
