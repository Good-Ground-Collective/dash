import Foundation

/// What went wrong talking to Mission Control.
nonisolated enum DashClientError: Error, Equatable {
    /// A call that needs the device token was made with none stored.
    case notSignedIn
    /// The answer was not an HTTP response, or its body was not the shape the app expects.
    case invalidResponse
    case server(ServerFailure)

    /// An error answer from Mission Control, which sends `{code, message}`.
    struct ServerFailure: Equatable {
        let status: Int
        let code: String?
        let message: String?
        /// Seconds to wait, from a 429's `Retry-After`.
        let retryAfterSeconds: Int?
        /// The whole body of a 409, for a caller that reads what else the conflict says.
        let conflictBody: Data?
    }

    /// Mission Control's error code, when it sent one.
    var code: String? {
        if case .server(let failure) = self {
            return failure.code
        }
        return nil
    }

    var status: Int? {
        if case .server(let failure) = self {
            return failure.status
        }
        return nil
    }

    var isRateLimited: Bool {
        status == 429
    }

    var retryAfterSeconds: Int? {
        if case .server(let failure) = self {
            return failure.retryAfterSeconds
        }
        return nil
    }

    /// Reads an error answer: `{code, message}` in the body and `Retry-After` in the headers.
    ///
    /// A body of any other shape, such as a proxy's error page, still reports the status.
    static func decoding(response: HTTPURLResponse, body: Data) -> DashClientError {
        let payload = try? JSONDecoder().decode(Payload.self, from: body)
        let retryAfter = response.value(forHTTPHeaderField: "Retry-After").flatMap {
            Int($0.trimmingCharacters(in: .whitespaces))
        }
        return .server(
            ServerFailure(
                status: response.statusCode,
                code: payload?.code,
                message: payload?.message,
                retryAfterSeconds: retryAfter,
                conflictBody: response.statusCode == 409 ? body : nil
            )
        )
    }

    private struct Payload: Decodable {
        let code: String?
        let message: String?
    }
}
