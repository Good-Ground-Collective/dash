import SafariServices
import SwiftUI

/// Safari inside the app, which keeps the person's web sign-in.
struct SafariView: UIViewControllerRepresentable {
    let url: URL

    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }

    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}

#Preview {
    SafariView(url: OpenInDash.home)
}
