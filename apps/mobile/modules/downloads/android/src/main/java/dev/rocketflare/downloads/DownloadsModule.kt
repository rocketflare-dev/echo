package dev.rocketflare.downloads

import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File

/**
 * Puts a copy of one of the app's own files in the phone's Downloads. Android asks no permission for that from version
 * 10 on. No Expo package does it: expo-intent-launcher (58.0.3) loses the address that Android's "Save to" screen gives.
 */
class DownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Downloads")

    Constant("available") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q }

    AsyncFunction("save") { uri: String, name: String, type: String ->
      check(Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) { "Android is too old" }
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val source = File(requireNotNull(Uri.parse(uri).path))
      val own = context.cacheDir.canonicalPath + File.separator
      require(source.canonicalPath.startsWith(own)) { "Not a file of this app's cache" }

      val files = context.contentResolver
      val about = ContentValues().apply {
        put(MediaStore.Downloads.DISPLAY_NAME, name)
        put(MediaStore.Downloads.MIME_TYPE, type)
        put(MediaStore.Downloads.IS_PENDING, 1)
      }
      val saved = checkNotNull(files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, about))
      try {
        checkNotNull(files.openOutputStream(saved)).use { to ->
          source.inputStream().use { it.copyTo(to) }
        }
        files.update(saved, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
      } catch (error: Throwable) {
        // Half a file is worse than none.
        files.delete(saved, null, null)
        throw error
      }
      Unit
    }
  }
}
