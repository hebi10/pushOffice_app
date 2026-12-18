package expo.modules.pushoffice

import android.app.Notification
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.Icon
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.Process
import android.util.LruCache
import androidx.core.app.NotificationCompat
import java.io.ByteArrayOutputStream
import java.util.UUID

/** Never queue the Notification, historical messages, account identifiers or an unbounded set of bitmaps. */
internal class InboxAttachment(private val context: Context) {
  data class Extra(
    val roomKey: String? = null, val roomName: String? = null, val eventKey: String? = null,
    val uri: Uri? = null, val picture: String? = null
  )

  private val pictures = object : LruCache<String, Bitmap>(8_000_000) {
    override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
  }

  fun discard(extra: Extra) { extra.picture?.let { pictures.remove(it) } }
  fun clear() { pictures.evictAll() }

  @Suppress("DEPRECATION")
  fun collect(n: Notification, pkg: String, channelId: String?, title: String, body: String,
    keywords: Set<String>, groups: Boolean, images: Boolean, since: Long, postedAt: Long): Extra {
    if ((!groups && !images) || n.visibility == Notification.VISIBILITY_SECRET ||
      !InboxAttachmentPolicy.visible(body, keywords) ||
      (title.isNotBlank() && !InboxAttachmentPolicy.visible(title, keywords))) return Extra()
    val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(n)
    val latest = style?.messages?.lastOrNull()
    if (latest == null && channelId == null && n.category != Notification.CATEGORY_MESSAGE) return Extra()
    if (latest != null) {
      // Null sender denotes an outgoing message. Ignore stale history and updates from before opt-in.
      if (latest.person == null || latest.timestamp !in since..postedAt) return Extra()
      val text = latest.text?.toString()
      if (!text.isNullOrBlank() && !InboxAttachmentPolicy.visible(text, keywords)) return Extra()
    }
    val conversation = n.extras.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE)?.toString()?.trim()
      ?.takeIf { it.isNotEmpty() }
    // A group member is not the group. Prefer the conversation title and never use an
    // individual participant's name for a group with no title.
    val sender = if (groups && conversation == null && style?.isGroupConversation != true)
      latest?.person?.name?.toString()?.trim()?.takeIf { it.isNotEmpty() } else null
    val label = conversation ?: sender ?: title.trim().takeUnless { style?.isGroupConversation == true }
    if (!label.isNullOrEmpty() && !InboxAttachmentPolicy.visible(label, keywords)) return Extra()
    val id = channelId?.takeIf { it.isNotBlank() } ?: n.shortcutId?.takeIf { latest != null }
    val account = style?.user?.key ?: style?.user?.uri
    val key = when {
      !groups || (account?.length ?: 0) > 1024 -> null
      !id.isNullOrBlank() -> InboxAttachmentPolicy.roomKey(pkg, account, id)
      label.isNullOrBlank() || label.length > 120 -> null
      conversation != null || sender != null -> InboxConversation.nameKey(pkg, label, account)
      // Plain messenger titles are already in the archive. Resolve them at read time for old and new rows alike.
      else -> null
    }
    val fields = Extra(key, label?.takeIf { key != null && it.isNotBlank() && it.length <= 120 },
      latest?.timestamp?.takeIf { groups }?.toString())
    if (!images) return fields
    if (latest != null) {
      val uri = latest.dataUri?.takeIf { latest.dataMimeType in imageTypes && it.scheme == "content" &&
        it.toString().length <= 2048 && !it.authority.isNullOrBlank() && '@' !in it.authority.orEmpty() }
      return fields.copy(uri = uri, eventKey = if (uri != null) latest.timestamp.toString() else fields.eventKey)
    }

    // Only expanded message content, never the large icon, sender avatar or application icon.
    if (n.category != Notification.CATEGORY_MESSAGE || !photoCue.containsMatchIn(body)) return fields
    val description = if (Build.VERSION.SDK_INT >= 31)
      n.extras.getCharSequence(Notification.EXTRA_PICTURE_CONTENT_DESCRIPTION)?.toString() else null
    if (!description.isNullOrBlank() && !InboxAttachmentPolicy.visible(description, keywords)) return fields
    val bitmap = n.extras.getParcelable<Bitmap>(Notification.EXTRA_PICTURE)
      ?: (if (Build.VERSION.SDK_INT >= 31) {
        val icon = n.extras.getParcelable<Icon>(Notification.EXTRA_PICTURE_ICON)
        if (icon?.type == Icon.TYPE_BITMAP) (icon.loadDrawable(context) as? BitmapDrawable)?.bitmap else null
      } else null) ?: return fields
    if (bitmap.isRecycled || bitmap.allocationByteCount !in 1..pictures.maxSize() ||
      InboxAttachmentPolicy.sampleSize(bitmap.width, bitmap.height) == null) return fields
    val ticket = UUID.randomUUID().toString()
    pictures.put(ticket, bitmap)
    return fields.copy(picture = ticket)
  }

  /** Executed by the single background consumer. A revoked grant or invalid picture leaves text intact. */
  fun resolve(pkg: String, extra: Extra): ByteArray? {
    val inline = extra.picture?.let { pictures.remove(it) }
    val bitmap = inline ?: extra.uri?.let { read(pkg, it) } ?: return null
    try {
      val edge = maxOf(bitmap.width, bitmap.height)
      val scaled = if (edge <= InboxAttachmentPolicy.MAX_EDGE) bitmap else {
        val ratio = InboxAttachmentPolicy.MAX_EDGE.toDouble() / edge
        Bitmap.createScaledBitmap(bitmap, maxOf(1, (bitmap.width * ratio).toInt()),
          maxOf(1, (bitmap.height * ratio).toInt()), true)
      }
      try {
        val out = ByteArrayOutputStream()
        for (quality in listOf(85, 65, 45)) {
          out.reset()
          if (scaled.compress(Bitmap.CompressFormat.JPEG, quality, out) && out.size() in 1..512_000)
            return out.toByteArray()
        }
      } finally { if (scaled !== bitmap) scaled.recycle() }
    } finally { if (inline == null) bitmap.recycle() }
    return null
  }

  @Suppress("DEPRECATION")
  private fun read(pkg: String, uri: Uri): Bitmap? {
    val authority = uri.authority ?: return null
    if (uri.scheme != "content" || '@' in authority || authority != uri.encodedAuthority ||
      context.packageManager.resolveContentProvider(authority, 0)?.packageName != pkg ||
      context.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
        != PackageManager.PERMISSION_GRANTED) return null
    val descriptor = context.contentResolver.openFileDescriptor(uri, "r") ?: return null
    val bytes = ParcelFileDescriptor.AutoCloseInputStream(descriptor).use { stream ->
      val length = descriptor.statSize
      if (length !in 1L..4_000_000L) return null
      val buffer = ByteArray(length.toInt())
      var used = 0
      while (used < buffer.size) {
        val n = stream.read(buffer, used, buffer.size - used)
        if (n <= 0) return null
        used += n
      }
      buffer
    }
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    if (options.outMimeType !in imageTypes) return null
    options.inSampleSize = InboxAttachmentPolicy.sampleSize(options.outWidth, options.outHeight) ?: return null
    options.inJustDecodeBounds = false
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
  }

  private companion object {
    val imageTypes = setOf("image/jpeg", "image/png", "image/webp")
    val photoCue = Regex("사진|이미지|photo|image|picture", RegexOption.IGNORE_CASE)
  }
}
