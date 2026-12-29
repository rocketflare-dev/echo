package dev.rocketflare.push

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.SecureRandom
import java.security.interfaces.ECPrivateKey
import java.security.interfaces.ECPublicKey
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * What the phone keeps for its notifications. The keys are written encrypted by one that never leaves Android's
 * Keystore. They are there exactly while notifications are on: signing out drops them, and with them the means to read
 * whatever still arrives.
 */
class Kept(context: Context) {
  private val store = context.getSharedPreferences("echo.push", Context.MODE_PRIVATE)

  class Keys(val own: ECPrivateKey, val point: ByteArray, val auth: ByteArray)

  val on get() = store.contains(OWN)
  val token: String? get() = store.getString(TOKEN, null)

  /** With the app's own lock on, a notification says only that there is a message. */
  var hidesWords: Boolean
    get() = store.getBoolean(HIDES, false)
    set(value) = store.edit().putBoolean(HIDES, value).apply()

  fun keepToken(token: String) = store.edit().putString(TOKEN, token).apply()

  /** `null` when there are none, or the Keystore has lost its own: then they are made again. */
  fun keys(): Keys? {
    val sealed = store.getString(OWN, null) ?: return null
    return try {
      val all = unwrap(Base64.decode(sealed, Base64.NO_WRAP))
      val point = all.copyOfRange(0, Sealed.POINT_BYTES)
      val auth = all.copyOfRange(Sealed.POINT_BYTES, Sealed.POINT_BYTES + AUTH_BYTES)
      val own = all.copyOfRange(Sealed.POINT_BYTES + AUTH_BYTES, all.size)
      Keys(KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(own)) as ECPrivateKey, point, auth)
    } catch (_: Exception) {
      null
    }
  }

  fun keysOrNew(): Keys = keys() ?: make()

  private fun make(): Keys {
    val pair = KeyPairGenerator.getInstance("EC").run {
      initialize(ECGenParameterSpec("secp256r1"))
      generateKeyPair()
    }
    val own = pair.private as ECPrivateKey
    val point = Sealed.point(pair.public as ECPublicKey)
    val auth = ByteArray(AUTH_BYTES).also { SecureRandom().nextBytes(it) }
    val sealed = Base64.encodeToString(wrap(point + auth + own.encoded), Base64.NO_WRAP)
    check(store.edit().putString(OWN, sealed).commit()) { "The keys were not kept" }
    return Keys(own, point, auth)
  }

  fun drop() {
    // Not `hides`: the lock may still be on when they are made again.
    store.edit().remove(OWN).remove(TOKEN).commit()
    try {
      keystore().deleteEntry(ALIAS)
    } catch (_: Exception) {
      // With nothing left to open, it opens nothing.
    }
  }

  private fun keystore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }

  private fun wrapping(): SecretKey {
    (keystore().getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val purposes = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
    val spec = KeyGenParameterSpec.Builder(ALIAS, purposes)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(spec)
      generateKey()
    }
  }

  private fun wrap(plain: ByteArray): ByteArray = Cipher.getInstance(AES).run {
    init(Cipher.ENCRYPT_MODE, wrapping())
    iv + doFinal(plain)
  }

  private fun unwrap(sealed: ByteArray): ByteArray = Cipher.getInstance(AES).run {
    init(Cipher.DECRYPT_MODE, wrapping(), GCMParameterSpec(128, sealed, 0, IV_BYTES))
    doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES)
  }

  private companion object {
    const val OWN = "own"
    const val TOKEN = "token"
    const val HIDES = "hides"
    const val ALIAS = "echo.push"
    const val AES = "AES/GCM/NoPadding"
    const val IV_BYTES = 12
    const val AUTH_BYTES = 16
  }
}
