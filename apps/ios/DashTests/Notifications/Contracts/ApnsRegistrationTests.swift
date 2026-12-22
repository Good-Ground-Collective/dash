import Foundation
import Testing

@testable import Dash

struct ApnsRegistrationTests {
    @Test func writesTheDeviceTokenAsPaddedLowercaseHex() {
        let registration = ApnsRegistration(deviceToken: Data([0x00, 0x0a, 0x10, 0xff]), environment: .sandbox)

        #expect(registration.token == "000a10ff")
    }
}
