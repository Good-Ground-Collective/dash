import Foundation

/// A load whose response waits at a gate.
///
/// `@unchecked Sendable` is safe because its contents never change, and the loader is used again only
/// in a block run on the run loop that started the load.
nonisolated final class HeldLoad: @unchecked Sendable {
    private let loader: StubURLProtocol
    private let url: URL
    private let response: StubResponse
    private let runLoop: CFRunLoop

    init(loader: StubURLProtocol, url: URL, response: StubResponse) {
        self.loader = loader
        self.url = url
        self.response = response
        runLoop = CFRunLoopGetCurrent()
    }

    func resume() {
        CFRunLoopPerformBlock(runLoop, CFRunLoopMode.commonModes.rawValue) {
            self.loader.deliver(self.response, from: self.url)
        }
        CFRunLoopWakeUp(runLoop)
    }
}
