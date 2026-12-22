import SafariServices
import SwiftUI

/// Safari inside the app. It does not share Safari's cookies, so signing in to Dash here is separate
/// from signing in there.
struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

#Preview {
    SafariView(url: DashWebPages.home)
}
