import OSLog
import UIKit
import UserNotifications

/// Builds what the app runs on and takes the launch and push callbacks SwiftUI has no form of. A
/// notification action or a background push can launch the app with no screen, so none of this waits for
/// one.
final class AppDelegate: NSObject, UIApplicationDelegate {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "push-registration")

    let signInState: SignInState
    let client: DashClient
    let signIn: SignIn
    let router: NotificationRouter
    let pushRegistration: PushRegistration
    let signOut: SignOut
    let notificationReconciler: NotificationReconciler
    private let clearPushHandler: ClearPushHandler
    private let notificationDelegate: NotificationCenterDelegate

    override init() {
        let environment: ApnsEnvironment
        do {
            environment = try ApnsEnvironment.ofRunningBuild()
        } catch {
            preconditionFailure("The APNs environment could not be read from the provisioning profile: \(error)")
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
        let notificationReconciler = NotificationReconciler(
            deliveredNotifications: {
                await UNUserNotificationCenter.current().deliveredNotifications().map(DeliveredNotification.init)
            },
            removeDelivered: { UNUserNotificationCenter.current().removeDeliveredNotifications(withIdentifiers: $0) },
            setBadgeCount: { try await UNUserNotificationCenter.current().setBadgeCount($0) }
        )
        self.notificationReconciler = notificationReconciler
        clearPushHandler = ClearPushHandler(
            reconciler: notificationReconciler,
            openItems: { try await actionClient.needsYou() }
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
        Task {
            await NotificationCategories.register(
                reading: { await center.notificationCategories() },
                writing: { center.setNotificationCategories($0) }
            )
        }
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

    /// A silent push. The completion handler waits for the clearing work, so iOS keeps the app running
    /// until it is done. For a push with `clear`, that work removes the named notifications, then reads
    /// the Needs you list again and sets the badge from it. A list that cannot be read leaves the badge as
    /// it is, and a push without `clear` does nothing. The completion handler is called from the main
    /// actor for the reason given on `NotificationCenterDelegate`.
    nonisolated func application(
        _ application: UIApplication,
        didReceiveRemoteNotification userInfo: [AnyHashable: Any],
        fetchCompletionHandler completionHandler: @escaping @Sendable (UIBackgroundFetchResult) -> Void
    ) {
        let identifiers = ClearPush.identifiers(in: userInfo)
        Task { @MainActor in
            await clearPushHandler.run(identifiers)
            completionHandler(.noData)
        }
    }
}
