import Foundation
import OSLog

/// Mission Control's API as a signed-in phone calls it.
///
/// Every call carries the stored device token as a bearer and no cookie. A 401 means the server no
/// longer knows this phone, so the token is deleted and the phone is reported signed out.
final class DashClient {
    private static let logger = Logger(subsystem: "studio.doublel.dash", category: "client")

    private let baseURL: URL
    private let loadToken: () throws -> String?
    private let deleteToken: () throws -> Void
    private let session: URLSession
    private let didSignOut: () -> Void

    init(
        baseURL: URL = DashTransport.productionBaseURL,
        loadToken: @escaping () throws -> String?,
        deleteToken: @escaping () throws -> Void,
        session: URLSession = DashClient.makeBearerSession(),
        didSignOut: @escaping () -> Void
    ) {
        self.baseURL = baseURL
        self.loadToken = loadToken
        self.deleteToken = deleteToken
        self.session = session
        self.didSignOut = didSignOut
    }

    /// A session that never stores or sends cookies.
    static func makeBearerSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }

    func get<Response: Decodable>(
        _ path: String,
        as type: Response.Type,
        decoder: JSONDecoder = JSONDecoder()
    ) async throws -> Response {
        let data = try await sendWithBearer(method: "GET", path: path, body: nil)
        return try DashTransport.decode(type, from: data, using: decoder)
    }

    func post<Body: Encodable, Response: Decodable>(
        _ path: String,
        body: Body,
        as type: Response.Type
    ) async throws -> Response {
        let data = try await sendWithBearer(method: "POST", path: path, body: JSONEncoder().encode(body))
        return try DashTransport.decode(type, from: data)
    }

    func post<Response: Decodable>(
        _ path: String,
        as type: Response.Type,
        decoder: JSONDecoder = JSONDecoder()
    ) async throws -> Response {
        let data = try await sendWithBearer(method: "POST", path: path, body: nil)
        return try DashTransport.decode(type, from: data, using: decoder)
    }

    func put<Body: Encodable>(_ path: String, body: Body) async throws {
        _ = try await sendWithBearer(method: "PUT", path: path, body: JSONEncoder().encode(body))
    }

    func delete(_ path: String, signsOutOnUnauthorized: Bool = true) async throws {
        _ = try await sendWithBearer(
            method: "DELETE",
            path: path,
            body: nil,
            signsOutOnUnauthorized: signsOutOnUnauthorized
        )
    }

    /// Tells the server to forget this phone, then deletes the token whether or not that worked.
    func signOut() async {
        do {
            _ = try await sendWithBearer(
                method: "POST",
                path: DashTransport.signOutPath,
                body: Data("{}".utf8),
                signsOutOnUnauthorized: false
            )
        } catch {
            Self.logger.error("Server sign-out failed: \(String(describing: error), privacy: .private)")
        }
        signOutLocally()
    }

    private func sendWithBearer(
        method: String,
        path: String,
        body: Data?,
        signsOutOnUnauthorized: Bool = true
    ) async throws -> Data {
        guard let token = try loadToken() else {
            throw DashClientError.notSignedIn
        }

        let request = DashTransport.makeRequest(
            baseURL: baseURL,
            method: method,
            path: path,
            body: body,
            bearer: token
        )

        do {
            return try await DashTransport.send(request, using: session)
        } catch let error as DashClientError where error.status == 401 && signsOutOnUnauthorized {
            signOutLocally()
            throw error
        }
    }

    private func signOutLocally() {
        do {
            try deleteToken()
        } catch {
            Self.logger.error("Deleting the device token failed: \(String(describing: error), privacy: .public)")
        }
        didSignOut()
    }
}
