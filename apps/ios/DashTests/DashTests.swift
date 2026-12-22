import Testing

@testable import Dash

struct DashTests {
    @Test func homeViewInitializes() {
        _ = HomeView()
    }
}
