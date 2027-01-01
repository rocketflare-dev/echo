import CryptoKit
import Foundation

/// Opens what the server encrypted for this phone alone (RFC 8291, `aes128gcm`, one record): the other half of
/// `encryptPush` in `apps/web/src/messaging/server/notifications/web-push.ts`.
enum Sealed {
  struct Refused: Error {}

  private static let pointBytes = 65
  private static let headerBytes = 21
  private static let tagBytes = 16

  /// Throws when it was not made for these keys, or was changed on the way.
  static func open(_ body: Data, own: P256.KeyAgreement.PrivateKey, auth: Data) throws -> Data {
    let body = Data(body)
    guard body.count > headerBytes + pointBytes + tagBytes, body[20] == UInt8(pointBytes) else { throw Refused() }
    let salt = body.subdata(in: 0..<16)
    let serverPoint = body.subdata(in: headerBytes..<(headerBytes + pointBytes))
    let record = body.subdata(in: (headerBytes + pointBytes)..<body.count)

    let server = try P256.KeyAgreement.PublicKey(x963Representation: serverPoint)
    let shared = try own.sharedSecretFromKeyAgreement(with: server)
    let secret = shared.hkdfDerivedSymmetricKey(
      using: SHA256.self,
      salt: auth,
      sharedInfo: Data("WebPush: info\0".utf8) + own.publicKey.x963Representation + serverPoint,
      outputByteCount: 32
    )
    func derived(_ info: String, _ count: Int) -> SymmetricKey {
      HKDF<SHA256>.deriveKey(inputKeyMaterial: secret, salt: salt, info: Data(info.utf8), outputByteCount: count)
    }
    let nonce = derived("Content-Encoding: nonce\0", 12).withUnsafeBytes { Data($0) }
    let box = try AES.GCM.SealedBox(
      nonce: AES.GCM.Nonce(data: nonce),
      ciphertext: record.dropLast(tagBytes),
      tag: record.suffix(tagBytes)
    )
    let padded = try AES.GCM.open(box, using: derived("Content-Encoding: aes128gcm\0", 16))
    // The text, a 2 for the last record, and zeros.
    guard let end = padded.lastIndex(where: { $0 != 0 }), padded[end] == 2 else { throw Refused() }
    return Data(padded[padded.startIndex..<end])
  }
}

extension Data {
  init?(base64Url text: String) {
    let plain = text.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    self.init(base64Encoded: plain + String(repeating: "=", count: (4 - plain.count % 4) % 4))
  }

  var base64Url: String {
    base64EncodedString()
      .replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_")
      .replacingOccurrences(of: "=", with: "")
  }
}
