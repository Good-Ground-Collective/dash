import SwiftUI

/// Home, Objectives and Settings. The inbox is read again each time the app comes to the foreground and, while it is
/// there, when a notification arrives or one is answered from the notification. Each of those three reads,
/// when it succeeds, also clears the notifications the list no longer backs and updates the badge. A
/// tapped notification opens its item on the inbox's tab.
struct SignedInView: View {
    let client: DashClient
    let router: NotificationRouter
    let pushRegistration: PushRegistration
    let notificationReconciler: NotificationReconciler
    let signOut: () async -> Void

    @State private var inbox: InboxModel
    @State private var objectives: ObjectivesStore
    @State private var tab = SignedInTab.needsYou
    @State private var path: [NeedsYouItem] = []
    @State private var showsSettings = false
    @Environment(\.scenePhase) private var scenePhase

    init(
        client: DashClient,
        router: NotificationRouter,
        pushRegistration: PushRegistration,
        notificationReconciler: NotificationReconciler,
        signOut: @escaping () async -> Void
    ) {
        self.client = client
        self.router = router
        self.pushRegistration = pushRegistration
        self.notificationReconciler = notificationReconciler
        self.signOut = signOut
        _inbox = State(initialValue: InboxModel(client: client))
        _objectives = State(initialValue: ObjectivesStore(client: client))
    }

    private enum SignedInTab {
        case needsYou
        case objectives
    }

    /// What makes the inbox worth reading again.
    private struct InboxRefreshTrigger: Equatable {
        let scenePhase: ScenePhase
        let inboxChangeCount: Int
    }

    var body: some View {
        TabView(selection: $tab) {
            Tab("Needs you", systemImage: "tray", value: SignedInTab.needsYou) {
                NavigationStack(path: $path) {
                    HomeView(inbox: inbox)
                        .toolbar {
                            Button("Settings", systemImage: "gearshape") {
                                showsSettings = true
                            }
                        }
                        .sheet(isPresented: $showsSettings) {
                            NavigationStack {
                                SettingsView(signOut: signOut)
                            }
                        }
                }
            }
            Tab("Objectives", systemImage: "target", value: SignedInTab.objectives) {
                NavigationStack {
                    ObjectivesScreen(store: objectives, client: client)
                }
            }
        }
        .task {
            await pushRegistration.start()
        }
        .task(id: InboxRefreshTrigger(scenePhase: scenePhase, inboxChangeCount: router.inboxChangeCount)) {
            if scenePhase == .active {
                await inbox.refresh(reconciling: notificationReconciler)
            }
        }
        .task(id: router.openRequest) {
            guard let request = router.openRequest else { return }
            showsSettings = false
            tab = .needsYou
            guard let destination = await inbox.refreshedPath(to: request.itemId) else { return }
            path = destination
            router.finish(request)
        }
    }
}

#Preview {
    let client = DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {})
    SignedInView(
        client: client,
        router: NotificationRouter(),
        pushRegistration: PushRegistration(
            client: client,
            environment: .sandbox,
            requestAuthorization: { _ in false },
            registerForRemoteNotifications: {}
        ),
        notificationReconciler: NotificationReconciler(
            deliveredNotifications: { [] },
            removeDelivered: { _ in },
            setBadgeCount: { _ in }
        ),
        signOut: {}
    )
}
