package expo.modules.pushoffice

import android.accounts.Account
import android.app.Activity
import android.content.Intent
import android.util.Base64
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CredentialManager
import androidx.credentials.CustomCredential
import androidx.credentials.GetCredentialRequest
import com.google.android.gms.auth.api.identity.AuthorizationRequest
import com.google.android.gms.auth.api.identity.AuthorizationResult
import com.google.android.gms.auth.api.identity.ClearTokenRequest
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.Scope
import com.google.android.gms.tasks.Tasks
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import org.json.JSONObject
import java.net.URL
import java.util.UUID
import java.util.concurrent.TimeUnit
import javax.net.ssl.HttpsURLConnection

internal enum class GoogleCalendarAccess(val scope: String) {
  READ("https://www.googleapis.com/auth/calendar.events.readonly"),
  WRITE("https://www.googleapis.com/auth/calendar.app.created");

  fun allows(method: String, path: String): Boolean {
    if (path.contains("..") || path.contains('#') || path.contains('\\')) return false
    if (path == "/calendars?fields=id") return this == WRITE && method == "POST"
    val match = events.matchEntire(path.substringBefore('?')) ?: return false
    val individual = match.groupValues[2].isNotEmpty()
    if (this == READ) return method == "GET" && !individual
    if (match.groupValues[1].equals("primary", ignoreCase = true)) return false
    // Writes use the app-created scope. An event GET is required for ETag conflict checks.
    return if (individual) method == "GET" || method == "PATCH" else method == "POST"
  }

  companion object {
    private val events = Regex("""/calendars/([a-zA-Z0-9_.-]+(?:%40[a-zA-Z0-9_.-]+)?)/events(/[0-9a-f]{64})?""")
  }
}

/** The one-time Google ID credential goes to Firebase Auth in JS.
 * Calendar access tokens stay in native memory. */
class GoogleCalendarModule : Module() {
  private val identityScope = Scope("openid")
  private val lock = Mutex()
  private var resolution: CompletableDeferred<Intent?>? = null
  private var session: Session? = null
  private class Session(val subject: String, val token: String, val access: GoogleCalendarAccess)
  private val activity get() = appContext.currentActivity ?: error("화면을 다시 열어 주세요.")

  override fun definition() = ModuleDefinition {
    Name("PushOfficeGoogleCalendar")
    OnActivityResult { _, result ->
      if (result.requestCode == REQUEST) {
        resolution?.complete(if (result.resultCode == Activity.RESULT_OK) result.data else null)
      }
    }
    OnDestroy {
      resolution?.cancel()
      session = null
    }
    AsyncFunction("googleCredential") Coroutine { clientId: String ->
      safe {
        val host = activity
        val nonce = UUID.randomUUID().toString()
        val option = GetSignInWithGoogleOption.Builder(clientId).setNonce(nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        val response = withContext(Dispatchers.Main) {
          CredentialManager.create(host).getCredential(host, request)
        }
        val credential = response.credential as CustomCredential
        require(credential.type == GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL)
        val google = GoogleIdTokenCredential.createFrom(credential.data)
        // Bind the response to this request. Firebase Auth verifies the ID token.
        val payload = Base64.decode(google.idToken.split('.')[1], Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
        val claims = JSONObject(String(payload, Charsets.UTF_8))
        require(claims.getString("nonce") == nonce && claims.getLong("exp") > System.currentTimeMillis() / 1000)
        require(claims.getString("iss") in setOf("accounts.google.com", "https://accounts.google.com"))
        require(claims.getString("aud") == clientId && claims.getBoolean("email_verified"))
        require(claims.getString("email").equals(google.id, ignoreCase = true))
        session = null
        google.idToken
      }
    }
    AsyncFunction("authorizeCalendar") Coroutine { subject: String, email: String, access: String, interactive: Boolean ->
      safe {
        session = null
        val required = when (access) {
          "read" -> GoogleCalendarAccess.READ
          "write" -> GoogleCalendarAccess.WRITE
          else -> error("캘린더 권한 종류를 확인해 주세요.")
        }
        val host = activity
        val client = Identity.getAuthorizationClient(host)
        val request = AuthorizationRequest.builder().setAccount(Account(email, "com.google"))
          .setRequestedScopes(listOf(identityScope, Scope(required.scope))).build()
        var grant = Tasks.await(client.authorize(request), 30, TimeUnit.SECONDS)
        if (grant.hasResolution()) {
          if (!interactive) return@safe false
          grant = resolve(host, grant) ?: return@safe false
        }
        // Play services may omit implicit identity grants from the granted data scopes.
        if (required.scope !in grant.grantedScopes) return@safe false
        val token = grant.accessToken ?: return@safe false
        val (status, profile) = call("https://openidconnect.googleapis.com/v1/userinfo", token, "GET", "", "")
        if (status == 401) {
          client.clearToken(ClearTokenRequest.builder().setToken(token).build())
          return@safe false
        }
        require(status == 200 && JSONObject(profile).getString("sub") == subject)
        // Even when Play services returns previously granted scopes, a read request stays read-only.
        session = Session(subject, token, required)
        true
      }
    }
    AsyncFunction("endWrite") Coroutine { subject: String ->
      safe {
        if (session?.subject == subject && session?.access == GoogleCalendarAccess.WRITE) session = null
        true
      }
    }
    AsyncFunction("request") Coroutine { subject: String, method: String, path: String, json: String, etag: String ->
      safe {
        val current = session?.takeIf { it.subject == subject } ?: error("계정을 확인해 주세요.")
        require(current.access.allows(method, path))
        val (status, body) = call("https://www.googleapis.com/calendar/v3" + path, current.token, method, json, etag)
        if (status == 401) {
          session = null
          Identity.getAuthorizationClient(activity).clearToken(ClearTokenRequest.builder().setToken(current.token).build())
        }
        mapOf("status" to status, "body" to body)
      }
    }
    AsyncFunction("disconnect") Coroutine { email: String, revoke: Boolean ->
      safe {
        session = null
        val host = activity
        if (revoke) {
          val request = RevokeAccessRequest.builder().setAccount(Account(email, "com.google"))
            .setScopes(listOf(identityScope, Scope(GoogleCalendarAccess.READ.scope), Scope(GoogleCalendarAccess.WRITE.scope))).build()
          Tasks.await(Identity.getAuthorizationClient(host).revokeAccess(request), 30, TimeUnit.SECONDS)
        } else {
          CredentialManager.create(host).clearCredentialState(ClearCredentialStateRequest())
        }
        true
      }
    }
  }

  private suspend fun resolve(host: Activity, grant: AuthorizationResult): AuthorizationResult? {
    val pending = grant.pendingIntent ?: return null
    val result = CompletableDeferred<Intent?>()
    try {
      withContext(Dispatchers.Main) {
        resolution = result
        host.startIntentSenderForResult(pending.intentSender, REQUEST, null, 0, 0, 0)
      }
      val data = withTimeout(180_000L) { result.await() } ?: return null
      return Identity.getAuthorizationClient(host).getAuthorizationResultFromIntent(data)
    } finally {
      resolution = null
    }
  }

  private suspend fun <T> safe(block: suspend () -> T): T = withContext(Dispatchers.IO) {
    lock.withLock {
      try {
        block()
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        // Never expose provider errors containing a user identity or access token.
        error("Google 요청을 완료하지 못했습니다.")
      }
    }
  }

  private fun call(url: String, token: String, method: String, json: String, etag: String): Pair<Int, String> {
    val connection = URL(url).openConnection() as HttpsURLConnection
    try {
      connection.instanceFollowRedirects = false
      connection.useCaches = false
      connection.connectTimeout = 15_000
      connection.readTimeout = 20_000
      connection.requestMethod = if (method == "PATCH") "POST" else method
      if (method == "PATCH") {
        require(etag.isNotBlank() && etag != "*")
        connection.setRequestProperty("X-HTTP-Method-Override", "PATCH")
        connection.setRequestProperty("If-Match", etag)
      }
      connection.setRequestProperty("Authorization", "Bearer " + token)
      if (method != "GET") {
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json; charset=UTF-8")
        val bytes = json.toByteArray(Charsets.UTF_8)
        connection.setFixedLengthStreamingMode(bytes.size)
        connection.outputStream.use { it.write(bytes) }
      }
      val status = connection.responseCode
      return status to if (status in 200..299) connection.inputStream.bufferedReader().use { it.readText() } else ""
    } finally {
      connection.disconnect()
    }
  }

  private companion object { const val REQUEST = 59308 }
}
