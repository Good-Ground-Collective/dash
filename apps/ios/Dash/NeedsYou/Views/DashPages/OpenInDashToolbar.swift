import SwiftUI

/// The "Open in Dash" button every Needs you screen carries in its toolbar.
private struct OpenInDashToolbar: ViewModifier {
    let url: URL

    @State private var isPresented = false

    func body(content: Content) -> some View {
        content
            .toolbar {
                Button("Open in Dash", systemImage: "safari") {
                    isPresented = true
                }
            }
            .dashPageSheet(isPresented: $isPresented, url: url)
    }
}

extension View {
    func openInDash(_ url: URL) -> some View {
        modifier(OpenInDashToolbar(url: url))
    }
}

#Preview {
    NavigationStack {
        Text("Item")
            .openInDash(DashWebPages.home)
    }
}
