import ExpoModulesCore
import UIKit
import UserNotifications

/// The app's side of its notifications: on, off, and which one was tapped. As `PushModule.kt`, for Apple.
public class PushModule: Module {
  public func definition() -> ModuleDefinition {
    Name("Push")
    Events("onOpened")

    OnStartObserving {
      Tapped.shared.listen { [weak self] url in self?.sendEvent("onOpened", ["url": url]) }
    }
    OnStopObserving { Tapped.shared.listen(nil) }

    Function("state") { () -> [String: Any?] in
      ["on": Kept.on, "allowed": Shown.allowed(), "token": Kept.token]
    }

    /// Asks the person, once: afterwards iOS answers by itself.
    AsyncFunction("askPermission") { () async throws -> Bool in
      try await UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound])
    }

    /// Makes the keys, or finds them, and asks Apple for this phone's token.
    AsyncFunction("register") { () async throws -> [String: Any] in
      let token = try await PhoneToken.ask()
      let keys = try Kept.keysOrNew()
      try Kept.keepToken(token)
      return [
        "kind": "ios",
        "token": token,
        "keys": ["p256dh": keys.own.publicKey.x963Representation.base64Url, "auth": keys.auth.base64Url],
      ]
    }

    /// The keys first: what still arrives cannot be read.
    AsyncFunction("forget") { () async in
      Kept.drop()
      Shown.clear(nil)
      await MainActor.run { UIApplication.shared.unregisterForRemoteNotifications() }
    }

    Function("hideWords") { (hide: Bool) in
      // Those already there have their words.
      if hide && !Kept.hidesWords { Shown.clear(nil) }
      if hide != Kept.hidesWords { Kept.hidesWords = hide }
    }

    Function("clear") { (channelId: String) in Shown.clear(channelId) }

    Function("openSettings") {
      DispatchQueue.main.async {
        guard let url = URL(string: UIApplication.openNotificationSettingsURLString) else { return }
        UIApplication.shared.open(url)
      }
    }

    /// What was tapped to start the app, once.
    Function("takeOpened") { () -> String? in Tapped.shared.take() }
  }
}

/// The notifications on the phone's own list.
enum Shown {
  /// Whether iOS would show one. It answers on a thread of its own, at once.
  static func allowed() -> Bool {
    let answered = DispatchSemaphore(value: 0)
    var allowed = false
    UNUserNotificationCenter.current().getNotificationSettings { settings in
      allowed = [.authorized, .provisional, .ephemeral].contains(settings.authorizationStatus)
      answered.signal()
    }
    _ = answered.wait(timeout: .now() + 1)
    return allowed
  }

  /// Takes away those of one conversation, or all of them.
  static func clear(_ channelId: String?) {
    let center = UNUserNotificationCenter.current()
    guard let channelId = channelId?.lowercased() else { return center.removeAllDeliveredNotifications() }
    center.getDeliveredNotifications { all in
      let gone = all.filter { $0.request.content.threadIdentifier == channelId }.map(\.request.identifier)
      center.removeDeliveredNotifications(withIdentifiers: gone)
    }
  }
}
