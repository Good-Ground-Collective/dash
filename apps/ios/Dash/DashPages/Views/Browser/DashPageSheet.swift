import SwiftUI

extension View {
    /// Shows a Dash page over the screen, in Safari inside the app.
    func dashPageSheet(isPresented: Binding<Bool>, url: URL) -> some View {
        self.sheet(isPresented: isPresented) {
            SafariView(url: url)
                .ignoresSafeArea()
        }
    }
}

#Preview {
    @Previewable @State var isPresented = true

    Text("Item")
        .dashPageSheet(isPresented: $isPresented, url: DashWebPages.home)
}
