import Foundation

/// The body of `PUT /api/push/apns`: where Apple delivers this phone's pushes.
nonisolated struct ApnsRegistration: Encodable, Equatable, Sendable {
    let token: String
    let environment: ApnsEnvironment
}

nonisolated extension ApnsRegistration {
    init(deviceToken: Data, environment: ApnsEnvironment) {
        let hex = deviceToken.map { byte in
            let digits = String(byte, radix: 16)
            return byte < 16 ? "0" + digits : digits
        }
        self.init(token: hex.joined(), environment: environment)
    }
}
