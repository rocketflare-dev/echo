package dev.rocketflare.push

import android.util.Base64
import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

/** Android starts this for a message from Google, with the app closed too. Nothing of it is ever logged. */
class PushService : FirebaseMessagingService() {
  override fun onMessageReceived(message: RemoteMessage) {
    val sealed = message.data["e"] ?: return
    val kept = Kept(this)
    // Signed out, or turned off: what still arrives was not for whoever holds the phone now.
    val keys = kept.keys() ?: return
    val said = try {
      val body = Base64.decode(sealed, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
      JSONObject(String(Sealed.open(body, keys.own, keys.point, keys.auth, keys.own.params)))
    } catch (_: Exception) {
      Log.w("EchoPush", "A notification could not be read")
      return
    }
    Shown(this).show(
      title = said.optString("title"),
      body = said.optString("body"),
      tag = said.optString("tag"),
      url = said.optString("url"),
      // An older server does not say.
      at = said.optLong("at", System.currentTimeMillis()),
      hidesWords = kept.hidesWords
    )
  }

  /** Google changed it. The app tells the server when it next opens. */
  override fun onNewToken(token: String) {
    val kept = Kept(this)
    if (kept.on) kept.keepToken(token)
  }
}
