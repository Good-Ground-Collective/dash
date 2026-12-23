import Foundation

nonisolated extension DashWebPages {
    static var objectives: URL { page("/objectives") }

    static func objective(id: String) -> URL {
        page(ObjectiveRoute(objectiveId: id).path)
    }
}
