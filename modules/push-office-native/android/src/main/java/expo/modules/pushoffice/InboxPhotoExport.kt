package expo.modules.pushoffice

import android.content.ContentValues
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import java.io.ByteArrayOutputStream

internal object InboxPhotoExport {
  fun display(context: Context, id: String, thumbnail: Boolean): String? {
    val jpeg = InboxStore.photo(context, id) ?: return null
    val data = if (!thumbnail) jpeg else {
      val options = BitmapFactory.Options().apply { inSampleSize = 4 }
      val bitmap = BitmapFactory.decodeByteArray(jpeg, 0, jpeg.size, options) ?: return null
      try {
        val buffer = ByteArrayOutputStream()
        if (!bitmap.compress(Bitmap.CompressFormat.JPEG, 78, buffer)) return null
        buffer.toByteArray()
      } finally { bitmap.recycle() }
    }
    return "data:image/jpeg;base64," + Base64.encodeToString(data,Base64.NO_WRAP)
  }

  fun fileName() = "PushOffice-" + System.currentTimeMillis() + ".jpg"

  fun save(context: Context, id: String, picked: Uri? = null) {
    val jpeg = InboxStore.photo(context, id) ?: error("사진이 만료됐거나 알림 접근이 꺼져 있어요.")
    val resolver = context.contentResolver
    if (Build.VERSION.SDK_INT < 29) {
      require(picked != null && picked.scheme == "content")
      checkNotNull(resolver.openOutputStream(picked)).use { it.write(jpeg) }
      return
    }
    val values = ContentValues().apply {
      put(MediaStore.Images.Media.DISPLAY_NAME, fileName())
      put(MediaStore.Images.Media.MIME_TYPE,"image/jpeg")
      put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Push Office")
      put(MediaStore.Images.Media.IS_PENDING,1)
    }
    val uri = checkNotNull(resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI,values))
    try {
      checkNotNull(resolver.openOutputStream(uri)).use { it.write(jpeg) }
      values.clear()
      values.put(MediaStore.Images.Media.IS_PENDING,0)
      check(resolver.update(uri,values,null,null) == 1)
    } catch (e: Exception) {
      // This URI is the unpublished row we just allocated, never a user-selected file.
      runCatching { resolver.delete(uri,null,null) }
      throw e
    }
  }
}
