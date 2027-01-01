import Foundation
import UserNotifications

/// What a notification says and opens, once it is opened. Nothing of it is ever logged.
enum Said {
  /// What a tap opens: the `url` it was sent with.
  static let opens = "opens"

  /// Puts the words in the place of the ones Apple was given. `false`: they could not be read, and stay out.
  static func put(into content: UNMutableNotificationContent) -> Bool {
    guard let sealed = (content.userInfo["e"] as? String).flatMap(Data.init(base64Url:)), let keys = Kept.keys(),
      let opened = try? Sealed.open(sealed, own: keys.own, auth: keys.auth),
      let said = try? JSONSerialization.jsonObject(with: opened) as? [String: Any],
      let title = said["title"] as? String, let body = said["body"] as? String, let url = said["url"] as? String
    else { return false }
    let place = Place(title: title, url: url)
    // iOS shows those of one conversation as one stack.
    content.threadIdentifier = place.conversation ?? "echo"
    content.userInfo = [opens: url]
    if !Kept.hidesWords {
      content.title = place.sender
      content.subtitle = place.channel ?? ""
      content.body = body
    }
    return true
  }
}
