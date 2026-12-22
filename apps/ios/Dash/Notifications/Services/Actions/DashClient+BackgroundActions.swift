import Foundation

extension DashClient {
    /// A session for answering from a notification, which gives up soon enough to say so.
    ///
    /// Unlike the ephemeral session the app's other calls use, it starts from the default configuration,
    /// which is what work finished in background time runs on. Its cache, cookie storage and credential
    /// storage are removed, so nothing from a bearer call is persisted.
    static func makeBackgroundActionSession() -> URLSession {
        let configuration = URLSessionConfiguration.default
        configuration.timeoutIntervalForRequest = 10
        configuration.timeoutIntervalForResource = 10
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        return URLSession(configuration: configuration)
    }
}
