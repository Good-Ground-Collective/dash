import Foundation

/// The pages of Dash on the web that the app links to.
nonisolated enum DashWebPages {
    /// The Needs you panel on the web's home page.
    static var home: URL { page("/?needsYou=open") }

    static func question(_ id: UUID) -> URL {
        page("/questions/\(id.uuidString.lowercased())")
    }

    static func artifact(_ id: UUID) -> URL {
        page("/artifacts/\(id.uuidString.lowercased())")
    }

    /// - Parameter path: The path and query, already percent-encoded.
    static func page(_ path: String) -> URL {
        guard let url = URL(string: DashTransport.webOrigin + path) else {
            preconditionFailure("Dash web path is not part of a URL: \(path)")
        }
        return url
    }
}
