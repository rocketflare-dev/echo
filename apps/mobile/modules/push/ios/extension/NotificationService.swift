import UserNotifications

/// iOS starts this for each notification from Apple, with the app closed too, and shows what it hands back.
final class NotificationService: UNNotificationServiceExtension {
  private var deliver: ((UNNotificationContent) -> Void)?
  private var asItCame: UNNotificationContent?

  override func didReceive(
    _ request: UNNotificationRequest,
    withContentHandler contentHandler: @escaping (UNNotificationContent) -> Void
  ) {
    deliver = contentHandler
    asItCame = request.content
    guard let content = request.content.mutableCopy() as? UNMutableNotificationContent else {
      return contentHandler(request.content)
    }
    // Unread, it says what Apple was given: "New message".
    _ = Said.put(into: content)
    contentHandler(content)
  }

  override func serviceExtensionTimeWillExpire() {
    if let asItCame { deliver?(asItCame) }
  }
}
