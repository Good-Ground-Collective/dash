import Foundation
import Testing
import UserNotifications

@testable import Dash

struct PushRegistrationTests {
    private func makeRegistration(
        server: StubServer,
        environment: ApnsEnvironment = .sandbox,
        requestAuthorization: @escaping (UNAuthorizationOptions) async throws -> Bool = { _ in true },
        registerForRemoteNotifications: @escaping () -> Void = {}
    ) -> PushRegistration {
        let store = MemoryTokenStore(token: "fake-token")
        return PushRegistration(
            client: DashClient(
                loadToken: store.loadToken,
                deleteToken: store.deleteToken,
                session: server.makeSession(),
                didSignOut: {}
            ),
            environment: environment,
            requestAuthorization: requestAuthorization,
            registerForRemoteNotifications: registerForRemoteNotifications
        )
    }

    @Test(arguments: [true, false])
    func registersWithAppleOnlyWhenAllowedToNotify(isAllowed: Bool) async {
        var asked: [UNAuthorizationOptions] = []
        var registrations = 0
        let registration = makeRegistration(
            server: StubServer { _ in StubResponse(status: 204) },
            requestAuthorization: {
                asked.append($0)
                return isAllowed
            },
            registerForRemoteNotifications: { registrations += 1 }
        )

        await registration.start()

        #expect(asked == [[.alert, .sound, .badge]])
        #expect(registrations == (isAllowed ? 1 : 0))
    }

    @Test(arguments: [ApnsEnvironment.sandbox, .production])
    func putsTheTokenAndEnvironmentWithTheBearer(environment: ApnsEnvironment) async throws {
        let server = StubServer { _ in StubResponse(status: 204, body: Data()) }
        let registration = makeRegistration(server: server, environment: environment)

        await registration.save(deviceToken: Data([0xab, 0x01]))

        let request = try #require(server.requests.first)
        #expect(request.method == "PUT")
        #expect(request.path == "/mc/api/push/apns")
        #expect(request.header("Authorization") == "Bearer fake-token")
        #expect(request.header("Content-Type") == "application/json")
        #expect(request.json?["token"] as? String == "ab01")
        #expect(request.json?["environment"] as? String == environment.rawValue)
        #expect(request.json?.count == 2)
    }
}
