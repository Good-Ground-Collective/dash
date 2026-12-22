import OSLog
import UIKit
import UserNotifications

/// Builds what the app runs on and takes the launch and push registration callbacks SwiftUI has no
/// form of. A notification action can launch the app with no screen, so none of this waits for one.
final class AppDelegate: NSObject, UIApplicationDelegate {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "push-registration")

    let signInState: SignInState
    let client: DashClient
    let signIn: SignIn
    let router: NotificationRouter
    let pushRegistration: PushRegistration
    let signOut: SignOut
    private let notificationDelegate: NotificationCenterDelegate

    override init() {
        guard let environment = ApnsEnvironment(infoDictionary: Bundle.main.infoDictionary) else {
            preconditionFailure("Info.plist names no APNs environment")
        }
        let store = KeychainDeviceTokenStore()
        let signInState = SignInState(loadToken: store.loadToken)
        let client = DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            didSignOut: { signInState.markSignedOut() }
        )
        let actionClient = DashClient(
            loadToken: store.loadToken,
            deleteToken: store.deleteToken,
            session: DashClient.makeBackgroundActionSession(),
            didSignOut: { signInState.markSignedOut() }
        )
        let router = NotificationRouter()

        self.signInState = signInState
        self.client = client
        self.router = router
        signOut = SignOut(client: client)
        signIn = SignIn(authenticate: PlatformPasskeyCeremony().authenticate, saveToken: store.saveToken)
        pushRegistration = PushRegistration(
            client: client,
            environment: environment,
            requestAuthorization: { try await UNUserNotificationCenter.current().requestAuthorization(options: $0) },
            registerForRemoteNotifications: { UIApplication.shared.registerForRemoteNotifications() }
        )
        notificationDelegate = NotificationCenterDelegate(
            router: router,
            actions: NotificationActionHandler(
                sendAnswer: { try await actionClient.answer(itemId: $0, request: $1) },
                holdBackgroundTime: { BackgroundTaskHold().release },
                postFallbackNotice: LocalFallbackNotice.post,
                didAnswer: router.noteInboxChanged,
                openItem: router.open
            )
        )
        super.init()
    }

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        let center = UNUserNotificationCenter.current()
        center.delegate = notificationDelegate
        center.setNotificationCategories(NotificationCategories.all)
        return true
    }

    func application(
        _ application: UIApplication,
        didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
    ) {
        Task {
            await pushRegistration.save(deviceToken: deviceToken)
        }
    }

    func application(
        _ application: UIApplication,
        didFailToRegisterForRemoteNotificationsWithError error: any Error
    ) {
        Self.logger.error("Registering with Apple failed: \(String(describing: error), privacy: .private)")
    }
}
