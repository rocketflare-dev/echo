package dev.rocketflare.push

import java.math.BigInteger
import java.security.KeyFactory
import java.security.PrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECParameterSpec
import java.security.spec.ECPoint
import java.security.spec.ECPublicKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyAgreement
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * Opens what the server encrypted for this phone alone (RFC 8291, `aes128gcm`, one record): the other half of
 * `encryptPush` in `apps/web/src/messaging/server/notifications/web-push.ts`. Nothing of Android's, so it is tested
 * on any machine.
 */
object Sealed {
  const val POINT_BYTES = 65
  private const val HEADER_BYTES = 21
  private const val LAST_RECORD: Byte = 2

  /** Throws when it was not made for these keys, or was changed on the way. */
  fun open(body: ByteArray, own: PrivateKey, ownPoint: ByteArray, auth: ByteArray, curve: ECParameterSpec): ByteArray {
    require(body.size > HEADER_BYTES + POINT_BYTES && body[20].toInt() == POINT_BYTES) { "Not a sealed notification" }
    val salt = body.copyOfRange(0, 16)
    val serverPoint = body.copyOfRange(HEADER_BYTES, HEADER_BYTES + POINT_BYTES)
    val record = body.copyOfRange(HEADER_BYTES + POINT_BYTES, body.size)

    val shared = KeyAgreement.getInstance("ECDH").run {
      init(own)
      doPhase(publicKey(serverPoint, curve), true)
      generateSecret()
    }
    val secret = hkdf(auth, shared, "WebPush: info\u0000".toByteArray() + ownPoint + serverPoint, 32)
    val key = hkdf(salt, secret, "Content-Encoding: aes128gcm\u0000".toByteArray(), 16)
    val nonce = hkdf(salt, secret, "Content-Encoding: nonce\u0000".toByteArray(), 12)

    val padded = Cipher.getInstance("AES/GCM/NoPadding").run {
      init(Cipher.DECRYPT_MODE, SecretKeySpec(key, "AES"), GCMParameterSpec(128, nonce))
      doFinal(record)
    }
    val end = padded.indexOfLast { it.toInt() != 0 }
    require(end >= 0 && padded[end] == LAST_RECORD) { "Not a whole notification" }
    return padded.copyOfRange(0, end)
  }

  /** The uncompressed point, as a browser gives its own. */
  fun point(key: ECPublicKey): ByteArray = byteArrayOf(4) + fixed(key.w.affineX) + fixed(key.w.affineY)

  private fun fixed(value: BigInteger): ByteArray {
    val bytes = value.toByteArray().let { if (it.size > 32) it.copyOfRange(it.size - 32, it.size) else it }
    return ByteArray(32 - bytes.size) + bytes
  }

  private fun publicKey(point: ByteArray, curve: ECParameterSpec) = KeyFactory.getInstance("EC").run {
    require(point[0].toInt() == 4) { "Not an uncompressed point" }
    val x = BigInteger(1, point.copyOfRange(1, 33))
    val y = BigInteger(1, point.copyOfRange(33, POINT_BYTES))
    generatePublic(ECPublicKeySpec(ECPoint(x, y), curve))
  }

  /** One block is enough: nothing here is longer than 32 bytes. */
  private fun hkdf(salt: ByteArray, secret: ByteArray, info: ByteArray, length: Int): ByteArray =
    hmac(hmac(salt, secret), info + 1).copyOf(length)

  private fun hmac(key: ByteArray, value: ByteArray): ByteArray =
    Mac.getInstance("HmacSHA256").run {
      init(SecretKeySpec(key, "HmacSHA256"))
      doFinal(value)
    }
}
