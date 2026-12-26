package certidesk.sbci.online.core.network

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import certidesk.sbci.online.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import okhttp3.Cookie
import okhttp3.CookieJar
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class SecureSessionCookies @Inject constructor(@ApplicationContext context: Context) : CookieJar {
    private val prefs = context.getSharedPreferences("certidesk_session", Context.MODE_PRIVATE)
    private val origin = BuildConfig.API_BASE_URL.toHttpUrl()
    private val names = setOf(BuildConfig.SESSION_COOKIE_NAME, "cd_sid")
    private val alias = "certidesk.session.v1"
    private val values = linkedMapOf<String, Cookie>()

    init {
        runCatching {
            val saved = prefs.getString("cookies", null) ?: return@runCatching
            val parts = saved.split(':', limit = 2)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)))
            val json = String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), Charsets.UTF_8)
            for (raw in json.lineSequence()) {
                val cookie = Cookie.parse(origin, raw) ?: continue
                if (accepted(cookie)) values[cookie.name] = cookie
            }
        }.onFailure { clear() }
    }

    private fun sameOrigin(url: HttpUrl) = url.isHttps && url.host == origin.host && url.port == origin.port
    private fun accepted(cookie: Cookie) = cookie.name in names && cookie.secure &&
        cookie.httpOnly && cookie.hostOnly && cookie.domain == origin.host && cookie.path == "/"

    @Synchronized
    override fun saveFromResponse(url: HttpUrl, cookies: List<Cookie>) {
        if (!sameOrigin(url)) return
        val sessionCookies = cookies.filter(::accepted)
        if (sessionCookies.isEmpty()) return
        for (cookie in sessionCookies) {
            if (cookie.expiresAt <= System.currentTimeMillis()) values.remove(cookie.name)
            else values[cookie.name] = cookie
        }
        persist()
    }

    @Synchronized
    override fun loadForRequest(url: HttpUrl): List<Cookie> {
        if (!sameOrigin(url)) return emptyList()
        val active = values.values.filter { it.expiresAt > System.currentTimeMillis() && it.matches(url) }
        return if (active.size == names.size) active else emptyList()
    }

    @Synchronized
    fun hasSession() = loadForRequest(origin).map { it.name }.containsAll(names)

    @Synchronized
    fun clear() {
        values.clear()
        prefs.edit().remove("cookies").commit()
    }

    private fun persist() {
        runCatching {
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, key())
            val data = values.values.joinToString("\n").toByteArray(Charsets.UTF_8)
            val encode = { bytes: ByteArray -> Base64.encodeToString(bytes, Base64.NO_WRAP) }
            check(prefs.edit().putString("cookies", encode(cipher.iv) + ":" + encode(cipher.doFinal(data))).commit())
        }.onFailure { clear() }
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build())
        }.generateKey()
    }
}
