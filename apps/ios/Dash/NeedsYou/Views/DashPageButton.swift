import SwiftUI

/// A button in a screen's content that opens a Dash page in Safari.
struct DashPageButton: View {
    let title: String
    let url: URL

    @State private var isPresented = false

    var body: some View {
        Button(title, systemImage: "safari") {
            isPresented = true
        }
        .sheet(isPresented: $isPresented) {
            SafariView(url: url)
                .ignoresSafeArea()
        }
    }
}

#Preview {
    DashPageButton(title: "Open in Dash", url: OpenInDash.home)
}
