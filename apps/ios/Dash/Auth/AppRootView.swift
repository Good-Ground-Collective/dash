import SwiftUI

/** Home when a device token is stored, the sign-in screen when not. */
struct AppRootView: View {
    let session: AuthSession
    let client: DashClient
    let signIn: SignIn

    @State private var showsSettings = false

    var body: some View {
        if session.isSignedIn {
            NavigationStack {
                HomeView()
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
        } else {
            SignInView(signIn: signIn, didSignIn: session.markSignedIn)
        }
    }
}
