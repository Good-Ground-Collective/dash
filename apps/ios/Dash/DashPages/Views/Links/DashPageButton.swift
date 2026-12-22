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
        .dashPageSheet(isPresented: $isPresented, url: url)
    }
}

#Preview {
    DashPageButton(title: "Open in Dash", url: DashWebPages.home)
}
