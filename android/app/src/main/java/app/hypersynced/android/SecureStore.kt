package app.hypersynced.android

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import org.json.JSONArray
import org.json.JSONObject

class SecureStore(context: Context) {
    private val preferences: SharedPreferences
    private var transientAccessToken: String? = null
    private var transientCookies: List<Cookie> = emptyList()
    private var rememberSession = true

    init {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        preferences = EncryptedSharedPreferences.create(
            context,
            "hypersynced_secure_store",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
        rememberSession = preferences.getBoolean("remember_session", true)
    }

    fun shouldRememberSession(): Boolean = rememberSession

    fun readAccessToken(): String? =
        if (rememberSession) preferences.getString("access_token", null) else transientAccessToken

    fun setRememberSession(remember: Boolean) {
        val wasRemembering = rememberSession
        rememberSession = remember
        preferences.edit().putBoolean("remember_session", remember).apply()
        if (!remember && wasRemembering) {
            transientAccessToken = null
            transientCookies = emptyList()
            preferences.edit().remove("access_token").remove("cookies").apply()
        }
    }

    fun saveAccessToken(token: String, remember: Boolean) {
        setRememberSession(remember)
        transientAccessToken = if (remember) null else token
        preferences.edit().apply {
            if (remember) putString("access_token", token) else remove("access_token")
        }.apply()
    }

    fun clearSession() {
        transientAccessToken = null
        transientCookies = emptyList()
        rememberSession = true
        preferences.edit()
            .remove("access_token")
            .remove("cookies")
            .putBoolean("remember_session", true)
            .apply()
    }

    val cookieJar: CookieJar = object : CookieJar {
        override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
            if (!rememberSession) {
                val current = transientCookies
                    .associateBy { "${it.name}|${it.domain}|${it.path}" }
                    .toMutableMap()
                cookies.forEach { cookie ->
                    val key = "${cookie.name}|${cookie.domain}|${cookie.path}"
                    if (cookie.expiresAt <= System.currentTimeMillis()) current.remove(key)
                    else current[key] = cookie
                }
                transientCookies = current.values.toList()
                return
            }

            val stored = readCookies()
                .associateBy { "${it.name}|${it.domain}|${it.path}" }
                .toMutableMap()
            cookies.forEach { cookie ->
                val key = "${cookie.name}|${cookie.domain}|${cookie.path}"
                if (cookie.expiresAt <= System.currentTimeMillis()) stored.remove(key)
                else stored[key] = cookie
            }
            val array = JSONArray()
            stored.values.forEach { cookie ->
                array.put(JSONObject().apply {
                    put("name", cookie.name)
                    put("value", cookie.value)
                    put("domain", cookie.domain)
                    put("path", cookie.path)
                    put("expiresAt", cookie.expiresAt)
                    put("secure", cookie.secure)
                    put("httpOnly", cookie.httpOnly)
                    put("hostOnly", cookie.hostOnly)
                })
            }
            preferences.edit().putString("cookies", array.toString()).apply()
        }

        override fun loadForRequest(url: HttpUrl): List<Cookie> =
            (if (rememberSession) readCookies() else transientCookies).filter { it.matches(url) }

        private fun readCookies(): List<Cookie> {
            val raw = preferences.getString("cookies", null) ?: return emptyList()
            return runCatching {
                val array = JSONArray(raw)
                buildList {
                    for (index in 0 until array.length()) {
                        val item = array.getJSONObject(index)
                        val builder = Cookie.Builder()
                            .name(item.getString("name"))
                            .value(item.getString("value"))
                            .path(item.getString("path"))
                            .expiresAt(item.getLong("expiresAt"))
                            .apply {
                                if (item.optBoolean("hostOnly")) hostOnlyDomain(item.getString("domain"))
                                else domain(item.getString("domain"))
                                if (item.optBoolean("secure")) secure()
                                if (item.optBoolean("httpOnly")) httpOnly()
                            }
                        runCatching { builder.build() }.getOrNull()?.let(::add)
                    }
                }
            }.getOrDefault(emptyList())
        }
    }
}
