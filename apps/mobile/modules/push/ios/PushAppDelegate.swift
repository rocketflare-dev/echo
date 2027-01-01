import ExpoModulesCore
import UIKit
import UserNotifications

/// What iOS tells the app itself of its notifications: the phone's token, and which one was tapped.
public class PushAppDelegate: ExpoAppDelegateSubscriber {
  private static let installed = "echo.push.installed"

  public func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    // The keychain outlives the app: what an earlier copy left there is not this one's.
    if !UserDefaults.standard.bool(forKey: Self.installed) {
      Kept.drop()
      UserDefaults.standard.set(true, forKey: Self.installed)
    }
    // Before the app has started, or the tap that started it is lost.
    UNUserNotificationCenter.current().delegate = Tapped.shared
    return true
  }

  public func application(
    _ application: UIApplication,
    didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data
  ) {
    PhoneToken.came(.success(deviceToken.map { String(format: "%02x", $0) }.joined()))
  }

  public func application(
    _ application: UIApplication,
    didFailToRegisterForRemoteNotificationsWithError error: Error
  ) {
    PhoneToken.came(.failure(error))
  }
}

/// Apple's answer to being asked for this phone's token, which comes to the app and not to who asked. Main thread only.
enum PhoneToken {
  struct Late: LocalizedError {
    var errorDescription: String? { "Apple did not answer. Try again in a moment." }
  }

  private static var waiting: [UUID: CheckedContinuation<String, Error>] = [:]

  @MainActor
  static func ask() async throws -> String {
    try await withCheckedThrowingContinuation { asked in
      let id = UUID()
      waiting[id] = asked
      UIApplication.shared.registerForRemoteNotifications()
      DispatchQueue.main.asyncAfter(deadline: .now() + 20) {
        waiting.removeValue(forKey: id)?.resume(throwing: Late())
      }
    }
  }

  static func came(_ answer: Result<String, Error>) {
    let all = waiting.values
    waiting = [:]
    for one in all { one.resume(with: answer) }
  }
}

/// The notification that was tapped. Main thread only, but for `take`.
final class Tapped: NSObject, UNUserNotificationCenterDelegate {
  static let shared = Tapped()
  private let lock = NSLock()
  private var waiting: String?
  private var hear: ((String) -> Void)?

  /// Once: whoever takes it opens it.
  func take() -> String? {
    lock.withLock {
      defer { waiting = nil }
      return waiting
    }
  }

  func listen(_ next: ((String) -> Void)?) {
    lock.withLock { hear = next }
    // One may have come while the screens were being built.
    if let next, let url = take() { next(url) }
  }

  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    didReceive response: UNNotificationResponse,
    withCompletionHandler done: @escaping () -> Void
  ) {
    if let url = response.notification.request.content.userInfo[Said.opens] as? String {
      let heard = lock.withLock { () -> ((String) -> Void)? in
        if hear == nil { waiting = url }
        return hear
      }
      heard?(url)
    }
    done()
  }

  /// With the app open too, as on Android.
  func userNotificationCenter(
    _ center: UNUserNotificationCenter,
    willPresent notification: UNNotification,
    withCompletionHandler show: @escaping (UNNotificationPresentationOptions) -> Void
  ) {
    show([.banner, .list, .sound])
  }
}
