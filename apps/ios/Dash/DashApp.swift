import SwiftUI

@main
struct DashApp: App {
    @UIApplicationDelegateAdaptor(AppDelegate.self) private var appDelegate

    var body: some Scene {
        WindowGroup {
            AppRootView(
                signInState: appDelegate.signInState,
                client: appDelegate.client,
                signIn: appDelegate.signIn,
                router: appDelegate.router,
                pushRegistration: appDelegate.pushRegistration,
                notificationReconciler: appDelegate.notificationReconciler,
                signOut: appDelegate.signOut.run
            )
        }
    }
}
