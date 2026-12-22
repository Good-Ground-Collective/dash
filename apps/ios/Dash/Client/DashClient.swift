import Foundation

/**
 Mission Control over HTTPS. Every call after sign-in carries the stored device token as a bearer
 and no cookie. A 401 means the server no longer knows this phone, so the token is deleted and the
 app returns to the sign-in screen.
 */
final class DashClient {
    static let productionBaseURL = URL(string: "https://dash.doublel.studio/mc")!
    static let webOrigin = "https://dash.doublel.studio"

    private let baseURL: URL
    private let tokenStore: any DeviceTokenStoring
    private let session: URLSession
    private let didSignOut: @MainActor () -> Void

    init(
        baseURL: URL = DashClient.productionBaseURL,
        tokenStore: any DeviceTokenStoring,
        session: URLSession = DashClient.makeBearerSession(),
        didSignOut: @escaping @MainActor () -> Void
    ) {
        self.baseURL = baseURL
        self.tokenStore = tokenStore
        self.session = session
        self.didSignOut = didSignOut
    }

    /** A session that never stores or sends cookies. */
    static func makeBearerSession() -> URLSession {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        return URLSession(configuration: configuration)
    }

    func get<Response: Decodable>(_ path: String, as type: Response.Type) async throws -> Response {
        let data = try await sendWithBearer(method: "GET", path: path, body: nil)
        return try Self.decode(type, from: data)
    }

    func post<Body: Encodable, Response: Decodable>(
        _ path: String,
        body: Body,
        as type: Response.Type
    ) async throws -> Response {
        let data = try await sendWithBearer(method: "POST", path: path, body: JSONEncoder().encode(body))
        return try Self.decode(type, from: data)
    }

    /** Tells the server to forget this phone, then deletes the token whether or not that worked. */
    func signOut() async {
        _ = try? await sendWithBearer(
            method: "POST",
            path: "/api/auth/device-tokens/sign-out",
            body: Data("{}".utf8),
            endsSessionOnUnauthorized: false
        )
        endSession()
    }

    /** Builds a request for `path` under the base URL. Bearer calls pass `bearer`; sign-in calls pass `origin`. */
    nonisolated static func makeRequest(
        baseURL: URL,
        method: String,
        path: String,
        body: Data?,
        bearer: String? = nil,
        origin: String? = nil
    ) -> URLRequest {
        var request = URLRequest(url: URL(string: baseURL.absoluteString + path)!)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let bearer {
            request.setValue("Bearer \(bearer)", forHTTPHeaderField: "Authorization")
            request.httpShouldHandleCookies = false
        }
        if let origin {
            request.setValue(origin, forHTTPHeaderField: "Origin")
        }
        return request
    }

    /** Sends `request` and returns the body of a 2xx answer. Anything else throws `DashClientError`. */
    nonisolated static func send(_ request: URLRequest, using session: URLSession) async throws -> Data {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw DashClientError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw DashClientError.decoding(response: http, body: data)
        }
        return data
    }

    nonisolated static func decode<Response: Decodable>(_ type: Response.Type, from data: Data) throws -> Response {
        do {
            return try JSONDecoder().decode(type, from: data)
        } catch {
            throw DashClientError.invalidResponse
        }
    }

    private func sendWithBearer(
        method: String,
        path: String,
        body: Data?,
        endsSessionOnUnauthorized: Bool = true
    ) async throws -> Data {
        guard let token = try tokenStore.loadToken() else {
            throw DashClientError.notSignedIn
        }

        let request = Self.makeRequest(
            baseURL: baseURL,
            method: method,
            path: path,
            body: body,
            bearer: token
        )

        do {
            return try await Self.send(request, using: session)
        } catch let error as DashClientError where error.status == 401 && endsSessionOnUnauthorized {
            endSession()
            throw error
        }
    }

    private func endSession() {
        try? tokenStore.deleteToken()
        didSignOut()
    }
}
