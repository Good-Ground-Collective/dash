import Foundation

/// A stop asked for over a mission's session, and where it got to.
nonisolated struct MissionStop: Decodable, Sendable, Equatable {
    let requestedAt: Date
    let delivery: Delivery

    nonisolated enum Delivery: Sendable, Equatable {
        case pending
        /// The forwarder wrote the stop to the session's inbox.
        case delivered(Date)
        /// The stop went undelivered too long and is no longer offered.
        case expired(Date)
    }

    private enum CodingKeys: String, CodingKey {
        case requestedAt
        case deliveredAt
        case expiredAt
    }

    init(requestedAt: Date, delivery: Delivery) {
        self.requestedAt = requestedAt
        self.delivery = delivery
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        requestedAt = try container.decode(Date.self, forKey: .requestedAt)

        if let deliveredAt = try container.decodeIfPresent(Date.self, forKey: .deliveredAt) {
            delivery = .delivered(deliveredAt)
        } else if let expiredAt = try container.decodeIfPresent(Date.self, forKey: .expiredAt) {
            delivery = .expired(expiredAt)
        } else {
            delivery = .pending
        }
    }
}
