import Foundation

/// Where a message was said and by whom, from the title and the address it was sent with (`pushPayload` in the server).
struct Place {
  let conversation: String?
  let sender: String
  let channel: String?

  init(title: String, url: String) {
    conversation = Place.conversation(in: url)
    // A channel's name has no space in it, so the last is the one between them.
    if let at = title.range(of: " in #", options: .backwards), at.lowerBound > title.startIndex {
      sender = String(title[..<at.lowerBound])
      channel = "#" + title[at.upperBound...]
    } else {
      sender = title.isEmpty ? "Someone" : title
      channel = nil
    }
  }

  /// Written as a path, or encoded inside another address.
  private static func conversation(in url: String) -> String? {
    guard let at = url.range(of: "channels(/|%2F)[0-9a-f-]{36}", options: [.regularExpression, .caseInsensitive])
    else { return nil }
    return String(url[at].suffix(36)).lowercased()
  }
}
