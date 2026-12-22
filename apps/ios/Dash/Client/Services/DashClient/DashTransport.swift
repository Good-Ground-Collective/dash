import Foundation

/// HTTP to Mission Control, shared by the bearer client and the sign-in calls.
nonisolated enum DashTransport {
    static let productionBaseURL: URL = {
        guard let url = URL(string: "https://dash.doublel.studio/mc") else {
            preconditionFailure("The Mission Control base URL is not a URL")
        }
        return url
    }()

    static let webOrigin = "https://dash.doublel.studio"

    /// Where a bearer asks the server to forget its device token.
    static let signOutPath = "/api/auth/device-tokens/sign-out"

    /// Builds a request for `path` under the base URL.
    ///
    /// Bearer calls pass `bearer`; sign-in calls pass `origin`.
    static func makeRequest(
        baseURL: URL,
        method: String,
        path: String,
        body: Data?,
        bearer: String? = nil,
        origin: String? = nil
    ) -> URLRequest {
        guard let url = URL(string: baseURL.absoluteString + path) else {
            preconditionFailure("Mission Control path is not part of a URL: \(path)")
        }
        var request = URLRequest(url: url)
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

    /// Sends `request` and returns the body of a 2xx answer.
    ///
    /// Any other answer throws `DashClientError`.
    static func send(_ request: URLRequest, using session: URLSession) async throws -> Data {
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw DashClientError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw DashClientError.decoding(response: http, body: data)
        }
        return data
    }

    static func decode<Response: Decodable>(
        _ type: Response.Type,
        from data: Data,
        using decoder: JSONDecoder = JSONDecoder()
    ) throws -> Response {
        do {
            return try decoder.decode(type, from: data)
        } catch {
            throw DashClientError.invalidResponse
        }
    }
}
