package app.hypersynced.android

import org.json.JSONObject
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

data class SignedInUser(
    val username: String,
    val displayName: String,
    val email: String,
)

class HyperSyncedApi(private val store: SecureStore) {
    private val baseUrl = BuildConfig.API_BASE_URL.trimEnd('/')
    private val jsonType = "application/json; charset=utf-8".toMediaType()
    private val client = OkHttpClient.Builder()
        .cookieJar(store.cookieJar)
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(20, TimeUnit.SECONDS)
        .callTimeout(30, TimeUnit.SECONDS)
        .build()

    suspend fun signIn(identifier: String, password: String, remember: Boolean): SignedInUser =
        withContext(Dispatchers.IO) {
            val body = JSONObject()
                .put("username", identifier.trim())
                .put("password", password)
                .put("remember_me", remember)
            authenticate("/auth/login", body, remember)
        }

    suspend fun register(
        username: String,
        email: String,
        password: String,
        remember: Boolean,
    ): SignedInUser = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("username", username.trim())
            .put("email", email.trim())
            .put("password", password)
            .put("remember_me", remember)
        authenticate("/auth/register", body, remember)
    }

    suspend fun restoreSession(): SignedInUser? = withContext(Dispatchers.IO) {
        val token = store.readAccessToken() ?: return@withContext null
        val profile = execute("/users/me", token = token)
        if (profile.first == 200) return@withContext profile.second?.let(::parseUser)
        if (profile.first != 401) return@withContext null

        val refreshed = execute(
            "/auth/refresh",
            method = "POST",
            body = JSONObject(),
            includeAuth = false,
        )
        val refreshedToken = refreshed.second?.optString("access_token").orEmpty()
        if (refreshed.first !in 200..299 || refreshedToken.isBlank()) {
            store.clearSession()
            return@withContext null
        }
        store.saveAccessToken(refreshedToken, remember = store.shouldRememberSession())
        val refreshedProfile = execute("/users/me", token = refreshedToken)
        if (refreshedProfile.first !in 200..299) return@withContext null
        refreshedProfile.second?.let(::parseUser)
    }

    suspend fun signOut() = withContext(Dispatchers.IO) {
        val token = store.readAccessToken()
        runCatching { execute("/auth/logout", method = "POST", body = JSONObject(), token = token) }
        store.clearSession()
    }

    private suspend fun authenticate(
        path: String,
        body: JSONObject,
        remember: Boolean,
    ): SignedInUser {
        store.setRememberSession(remember)
        val response = execute(path, method = "POST", body = body, includeAuth = false)
        if (response.first !in 200..299) throw IOException(errorMessage(response.second, response.first))
        val token = response.second?.optString("access_token").orEmpty()
        if (token.isBlank()) throw IOException("The server did not return an access token.")
        store.saveAccessToken(token, remember)
        return response.second?.optJSONObject("user")?.let(::parseUser)
            ?: throw IOException("The server returned an incomplete account profile.")
    }

    private fun execute(
        path: String,
        method: String = "GET",
        body: JSONObject? = null,
        token: String? = store.readAccessToken(),
        includeAuth: Boolean = true,
    ): Pair<Int, JSONObject?> {
        val builder = Request.Builder().url(baseUrl + path)
        if (includeAuth && !token.isNullOrBlank()) builder.header("Authorization", "Bearer $token")
        if (method == "POST") builder.post((body ?: JSONObject()).toString().toRequestBody(jsonType))
        else builder.get()

        client.newCall(builder.build()).execute().use { response ->
            val responseText = response.body?.string()
            val data = responseText?.takeIf { it.isNotBlank() }?.let {
                runCatching { JSONObject(it) }.getOrNull()
            }
            return response.code to data
        }
    }

    private fun parseUser(json: JSONObject) = SignedInUser(
        username = json.optString("username", "listener"),
        displayName = json.optString("display_name").ifBlank { json.optString("username", "listener") },
        email = json.optString("email"),
    )

    private fun errorMessage(data: JSONObject?, status: Int): String {
        val detail = data?.opt("detail")
        return when (detail) {
            is String -> detail
            null -> "HyperSynced request failed (HTTP $status)."
            else -> detail.toString()
        }
    }
}
