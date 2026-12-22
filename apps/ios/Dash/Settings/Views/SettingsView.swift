import SwiftUI

struct SettingsView: View {
    let client: DashClient

    @State private var isSigningOut = false

    var body: some View {
        List {
            Button("Sign out", role: .destructive) {
                Task {
                    isSigningOut = true
                    await client.signOut()
                    isSigningOut = false
                }
            }
            .disabled(isSigningOut)
        }
        .navigationTitle("Settings")
    }
}

#Preview {
    NavigationStack {
        SettingsView(client: DashClient(loadToken: { nil }, deleteToken: {}, didSignOut: {}))
    }
}
