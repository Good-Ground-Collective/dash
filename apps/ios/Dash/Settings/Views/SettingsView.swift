import SwiftUI

struct SettingsView: View {
    let signOut: () async -> Void

    @State private var isSigningOut = false

    var body: some View {
        List {
            Button("Sign out", role: .destructive) {
                Task {
                    isSigningOut = true
                    await signOut()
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
        SettingsView(signOut: {})
    }
}
