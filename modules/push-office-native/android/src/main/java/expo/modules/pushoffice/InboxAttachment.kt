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
import android.os.SystemClock
import android.system.Os
import android.system.OsConstants
import android.system.StructPollfd
import android.util.LruCache
import androidx.core.app.NotificationCompat
import java.io.ByteArrayOutputStream
import java.util.UUID

/** Never queue the Notification, historical messages, account identifiers or an unbounded set of bitmaps. */
internal class InboxAttachment(private val context: Context) {
  data class Extra(
    val roomKey: String? = null, val roomName: String? = null, val eventKey: String? = null,
    val uri: Uri? = null, val picture: String? = null, val pictureAt: Long? = null
  )

  private val pictures = object : LruCache<String, Bitmap>(8_000_000) {
    override fun sizeOf(key: String, value: Bitmap) = value.allocationByteCount
  }

  fun discard(extra: Extra) { extra.picture?.let { pictures.remove(it) } }
  fun clear() { pictures.evictAll() }

  @Suppress("DEPRECATION")
  fun collect(n: Notification, pkg: String, channelId: String?, title: String, body: String,
    keywords: Set<String>, groups: Boolean, images: Boolean, since: Long, postedAt: Long,
    cutoff: Long = Long.MIN_VALUE): Extra {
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
    // The same message may first arrive as a caption and gain its image on a repost.
    // Keep the deduplication input stable even when room grouping is off.
    val fields = Extra(key, label?.takeIf { key != null && it.isNotBlank() && it.length <= 120 },
      latest?.timestamp?.toString())
    if (!images || (latest != null && latest.timestamp <= cutoff)) return fields
    val description = if (Build.VERSION.SDK_INT >= 31)
      n.extras.getCharSequence(Notification.EXTRA_PICTURE_CONTENT_DESCRIPTION)?.toString() else null
    if (!description.isNullOrBlank() && !InboxAttachmentPolicy.visible(description, keywords)) return fields
    if (latest != null && (latest.dataUri != null || latest.dataMimeType != null)) {
      // A declared attachment is authoritative. A denied or invalid URI never unlocks another image.
      val uri = latest.dataUri?.takeIf { latest.dataMimeType in imageTypes && validUri(it) }
      return fields.copy(uri = uri)
    }

    // An expanded picture is notification-wide. For MessagingStyle, require a single,
    // matching, current photo notice. Never fall back to an older message or an avatar.
    if (n.category != Notification.CATEGORY_MESSAGE || !photoNotice.matches(body.trim())) return fields
    // A repost may have a fresh post time. Never use a notification-wide time as a message ID.
    val pictureAt = n.`when`.takeIf { it > 0 }
    if (pictureAt != null && (pictureAt !in since..postedAt || pictureAt <= cutoff)) return fields
    if (!n.extras.getParcelableArray(Notification.EXTRA_HISTORIC_MESSAGES).isNullOrEmpty()) return fields
    if (style != null || n.extras.containsKey(Notification.EXTRA_MESSAGES)) {
      if (style == null || latest == null || style.messages.size != 1 || style.historicMessages.isNotEmpty() ||
        n.`when` != latest.timestamp || latest.text?.toString()?.trim() != body.trim()) return fields
    }
    val bitmap = n.extras.getParcelable<Bitmap>(Notification.EXTRA_PICTURE)
      ?: (if (Build.VERSION.SDK_INT >= 31) {
        val icon = n.extras.getParcelable<Icon>(Notification.EXTRA_PICTURE_ICON)
        if (icon?.type == Icon.TYPE_URI) return fields.copy(uri = icon.uri?.takeIf { validUri(it) }, pictureAt = pictureAt)
        if (icon?.type == Icon.TYPE_BITMAP) (icon.loadDrawable(context) as? BitmapDrawable)?.bitmap else null
      } else null) ?: return fields
    if (bitmap.isRecycled || bitmap.allocationByteCount !in 1..pictures.maxSize() ||
      InboxAttachmentPolicy.sampleSize(bitmap.width, bitmap.height) == null) return fields
    val ticket = UUID.randomUUID().toString()
    pictures.put(ticket, bitmap)
    return fields.copy(picture = ticket, pictureAt = pictureAt)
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

  private fun validUri(uri: Uri) = uri.scheme == "content" && uri.toString().length <= 2048 &&
    !uri.authority.isNullOrBlank() && '@' !in uri.authority.orEmpty() && uri.authority == uri.encodedAuthority

  @Suppress("DEPRECATION")
  private fun read(pkg: String, uri: Uri): Bitmap? {
    val authority = uri.authority ?: return null
    if (!validUri(uri) ||
      context.packageManager.resolveContentProvider(authority, 0)?.packageName != pkg ||
      context.checkUriPermission(uri, Process.myPid(), Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION)
        != PackageManager.PERMISSION_GRANTED) return null
    val descriptor = context.contentResolver.openFileDescriptor(uri, "r") ?: return null
    return decode(descriptor)
  }

  internal fun decode(descriptor: ParcelFileDescriptor): Bitmap? {
    val bytes = ParcelFileDescriptor.AutoCloseInputStream(descriptor).use { stream ->
      val length = descriptor.statSize
      if (length == -1L) {
        val mode = Os.fstat(descriptor.fileDescriptor).st_mode
        if (!OsConstants.S_ISFIFO(mode) && !OsConstants.S_ISSOCK(mode)) return null
      }
      // The single notification consumer must not wait indefinitely for a stalled writer.
      val deadline = SystemClock.elapsedRealtime() + 1_000L
      val poll = arrayOf(StructPollfd().apply {
        fd = descriptor.fileDescriptor
        events = OsConstants.POLLIN.toShort()
      })
      InboxAttachmentPolicy.readBytes(stream, length) {
        val remaining = deadline - SystemClock.elapsedRealtime()
        remaining > 0 && Os.poll(poll, remaining.toInt()) > 0 &&
          (poll[0].revents.toInt() and (OsConstants.POLLIN or OsConstants.POLLHUP)) != 0
      }
    } ?: return null
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
    if (options.outMimeType !in imageTypes) return null
    options.inSampleSize = InboxAttachmentPolicy.sampleSize(options.outWidth, options.outHeight) ?: return null
    options.inJustDecodeBounds = false
    return BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
  }

  private companion object {
    val imageTypes = setOf("image/jpeg", "image/png", "image/webp")
    val photoNotice = Regex(
      """(?:.{1,64}(?:님이|[:：])\s*)?(?:보낸\s*)?(?:사진|이미지)(?:(?:을|를)?\s*보냈(?:습니다|어요))?[.!]?""" +
      """|(?:sent\s+(?:you\s+)?(?:an?\s+)?)?(?:photo|image|picture)[.!]?""", RegexOption.IGNORE_CASE)
  }
}
