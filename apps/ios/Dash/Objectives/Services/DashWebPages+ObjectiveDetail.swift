import Foundation

nonisolated extension DashWebPages {
    static func objective(_ route: ObjectiveRoute) -> URL {
        page(route.path)
    }
}
