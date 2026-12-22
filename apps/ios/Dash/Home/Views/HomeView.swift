import SwiftUI

struct HomeView: View {
    static let title = "Dash"

    var body: some View {
        Text(Self.title)
            .font(.largeTitle)
    }
}

#Preview {
    HomeView()
}
