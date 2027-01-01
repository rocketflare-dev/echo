import CryptoKit
import Foundation
import Security

/// What the phone keeps for its notifications, in the keychain, where the app and its extension both find it and no
/// other app does. It never leaves this phone. The keys are there exactly while notifications are on: signing out drops
/// them, and with them the means to read whatever still arrives.
enum Kept {
  struct Keys {
    let own: P256.KeyAgreement.PrivateKey
    let auth: Data
  }

  struct NotKept: Error {
    let status: OSStatus
  }

  private static let keysName = "keys"
  private static let tokenName = "token"
  private static let hidesName = "hides"
  private static let authBytes = 16

  static var on: Bool { keys() != nil }

  static func keys() -> Keys? {
    guard let held = read(keysName), held.count > authBytes,
      let own = try? P256.KeyAgreement.PrivateKey(rawRepresentation: held.dropFirst(authBytes))
    else { return nil }
    return Keys(own: own, auth: Data(held.prefix(authBytes)))
  }

  static func keysOrNew() throws -> Keys {
    if let held = keys() { return held }
    let made = Keys(
      own: P256.KeyAgreement.PrivateKey(),
      auth: SymmetricKey(size: .bits128).withUnsafeBytes { Data($0) }
    )
    try write(keysName, made.auth + made.own.rawRepresentation)
    return made
  }

  static var token: String? { read(tokenName).flatMap { String(data: $0, encoding: .utf8) } }
  static func keepToken(_ token: String) throws { try write(tokenName, Data(token.utf8)) }

  /// With the app's own lock on, a notification says only that there is a message. Until it is known, it does too.
  static var hidesWords: Bool {
    get { read(hidesName) != Data([0]) }
    set { try? write(hidesName, Data([newValue ? 1 : 0])) }
  }

  static func drop() {
    // Not `hides`: the lock may still be on when they are made again.
    for name in [keysName, tokenName] { SecItemDelete(query(name) as CFDictionary) }
  }

  private static func query(_ name: String) -> [CFString: Any] {
    var query: [CFString: Any] = [
      kSecClass: kSecClassGenericPassword,
      kSecAttrService: "echo.push",
      kSecAttrAccount: name,
      kSecUseDataProtectionKeychain: true,
    ]
    // The team's prefix is known only once the app is signed, so the build writes the whole name.
    if let group = Bundle.main.object(forInfoDictionaryKey: "PushKeychainGroup") as? String {
      query[kSecAttrAccessGroup] = group
    }
    return query
  }

  private static func read(_ name: String) -> Data? {
    var asked = query(name)
    asked[kSecReturnData] = true
    var found: CFTypeRef?
    guard SecItemCopyMatching(asked as CFDictionary, &found) == errSecSuccess else { return nil }
    return found as? Data
  }

  private static func write(_ name: String, _ value: Data) throws {
    let set: [CFString: Any] = [
      kSecValueData: value,
      // A notification comes with the phone locked too, and is read once it has been unlocked since it started.
      kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
    ]
    var status = SecItemUpdate(query(name) as CFDictionary, set as CFDictionary)
    if status == errSecItemNotFound {
      status = SecItemAdd(query(name).merging(set) { $1 } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { throw NotKept(status: status) }
  }
}
