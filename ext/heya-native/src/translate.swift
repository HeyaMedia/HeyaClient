// Lyrics translation by macOS on this machine (Translation framework). Nothing leaves it.
// `translate.rs` calls these. Every call answers through `done`, exactly once.
import Foundation
import Translation

public typealias HeyaAnswer = @convention(c) (UnsafeMutableRawPointer, UnsafePointer<CChar>?) -> Void

private func answer(_ done: HeyaAnswer, _ context: UnsafeMutableRawPointer, _ text: String?) {
    guard let text else { return done(context, nil) }
    text.withCString { done(context, $0) }
}

/// The request that runs: a new one, or a cancel, ends it.
private final class Running: @unchecked Sendable {
    private let lock = NSLock()
    private var cancel: (() -> Void)?
    func replace(with next: (() -> Void)?) {
        lock.lock()
        let old = cancel
        cancel = next
        lock.unlock()
        old?()
    }
}
private let running = Running()

@_cdecl("heya_translation_status")
public func heyaTranslationStatus(
    _ source: UnsafePointer<CChar>, _ target: UnsafePointer<CChar>,
    _ context: UnsafeMutableRawPointer, _ done: HeyaAnswer
) {
    // A session without its own interface starts with macOS 26.
    guard #available(macOS 26.0, *) else { return answer(done, context, "unavailable") }
    let from = Locale.Language(identifier: String(cString: source))
    let to = Locale.Language(identifier: String(cString: target))
    Task.detached {
        switch await LanguageAvailability().status(from: from, to: to) {
        case .installed: answer(done, context, "installed")
        case .supported: answer(done, context, "supported")
        default: answer(done, context, "unavailable")
        }
    }
}

/// `lines` is one line of text per row; the answer has the same rows, translated.
@_cdecl("heya_translate")
public func heyaTranslate(
    _ source: UnsafePointer<CChar>, _ target: UnsafePointer<CChar>,
    _ lines: UnsafePointer<CChar>,
    _ context: UnsafeMutableRawPointer, _ done: HeyaAnswer
) {
    guard #available(macOS 26.0, *) else { return answer(done, context, nil) }
    let from = Locale.Language(identifier: String(cString: source))
    let to = Locale.Language(identifier: String(cString: target))
    let rows = String(cString: lines).components(separatedBy: "\n")
    let task = Task.detached {
        let session = TranslationSession(installedSource: from, target: to)
        do {
            let answers = try await session.translations(
                from: rows.map { TranslationSession.Request(sourceText: $0) })
            try Task.checkCancellation()
            answer(
                done, context,
                answers.map { $0.targetText.replacingOccurrences(of: "\n", with: " ") }
                    .joined(separator: "\n"))
        } catch {
            answer(done, context, nil)
        }
    }
    running.replace(with: { task.cancel() })
}

@_cdecl("heya_translate_cancel")
public func heyaTranslateCancel() {
    running.replace(with: nil)
}
