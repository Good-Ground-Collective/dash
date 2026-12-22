import SwiftUI

/// Home and Settings. The inbox is read again each time the app comes to the foreground and when a
/// notification arrives, and a tapped notification opens its item.
struct SignedInView: View {
    let client: DashClient
    let router: NotificationRouter
    let pushRegistration: PushRegistration

    @State private var inbox: InboxModel
    @State private var path: [NeedsYouItem] = []
    @State private var showsSettings = false
    @Environment(\.scenePhase) private var scenePhase

    init(client: DashClient, router: NotificationRouter, pushRegistration: PushRegistration) {
        self.client = client
        self.router = router
        self.pushRegistration = pushRegistration
        _inbox = State(initialValue: InboxModel(client: client))
    }

    /// What makes the inbox worth reading again.
    private struct InboxRefreshTrigger: Equatable {
        let scenePhase: ScenePhase
        let arrivalCount: Int
    }

    var body: some View {
        NavigationStack(path: $path) {
            HomeView(inbox: inbox)
                .toolbar {
                    Button("Settings", systemImage: "gearshape") {
                        showsSettings = true
                    }
                }
                .sheet(isPresented: $showsSettings) {
                    NavigationStack {
                        SettingsView(client: client)
                    }
                }
        }
        .task {
            await pushRegistration.start()
        }
        .task(id: InboxRefreshTrigger(scenePhase: scenePhase, arrivalCount: router.arrivalCount)) {
            if scenePhase == .active {
                await inbox.refresh()
            }
        }
        .task(id: router.openRequest) {
            guard let request = router.openRequest else { return }
            showsSettings = false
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
        )
    )
}
