import Foundation

nonisolated extension JSONDecoder {
    /// Reads a notification's `userInfo`, which UIKit hands over as an untyped dictionary.
    func decode<Value: Decodable>(_ type: Value.Type, fromUserInfo userInfo: [AnyHashable: Any]) throws -> Value {
        guard JSONSerialization.isValidJSONObject(userInfo) else {
            throw UnreadablePushPayload()
        }
        return try decode(type, from: JSONSerialization.data(withJSONObject: userInfo))
    }
}
