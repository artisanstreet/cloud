package st.artisan.passwords

import android.security.keystore.KeyProperties
import android.security.keystore.KeyProtection
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.fragment.app.FragmentActivity
import org.json.JSONObject
import java.nio.ByteBuffer
import java.security.KeyStore
import javax.crypto.Mac
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

class Codes(private val host: FragmentActivity) {
    private val keys get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private var prompt: BiometricPrompt? = null

    private fun alias(input: JSONObject): String {
        val handle = input.getString("handle")
        require(handle.matches(Regex("[a-zA-Z0-9_-]{43}")))
        return "st.artisan.passwords.code.$handle"
    }

    fun has(input: JSONObject) = keys.containsAlias(alias(input))

    fun clear() {
        val store = keys
        store.aliases().toList().filter { it.startsWith("st.artisan.passwords.code.") }.forEach { store.deleteEntry(it) }
    }

    fun remove(input: JSONObject) {
        keys.deleteEntry(alias(input))
    }

    private fun install(input: JSONObject, name: String) {
        check(!keys.containsAlias(name))
        val algorithm = when (input.getString("algorithm")) {
            "SHA1" -> KeyProperties.KEY_ALGORITHM_HMAC_SHA1
            "SHA256" -> KeyProperties.KEY_ALGORITHM_HMAC_SHA256
            "SHA512" -> KeyProperties.KEY_ALGORITHM_HMAC_SHA512
            else -> error("Invalid verification code algorithm")
        }
        val permissions = KeyProtection.Builder(KeyProperties.PURPOSE_SIGN)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build()
        val bytes = Base64.decode(input.getString("secret"), Base64.NO_WRAP)
        val key = runCatching {
            require(bytes.size in 10..128)
            KeyStore.SecretKeyEntry(SecretKeySpec(bytes, algorithm))
        }
        bytes.fill(0)
        keys.setEntry(name, key.getOrThrow(), permissions)
    }

    private fun next(mac: Mac, digits: Int, period: Int): JSONObject {
        val counter = System.currentTimeMillis() / (period * 1000L)
        val hash = mac.doFinal(ByteBuffer.allocate(8).putLong(counter).array())
        val offset = hash.last().toInt() and 15
        val number = ByteBuffer.wrap(hash).getInt(offset) and Int.MAX_VALUE
        hash.fill(0)
        return JSONObject().put("code", number.toString().padStart(digits, '0').takeLast(digits))
            .put("expires", (counter + 1) * period * 1000L)
    }

    fun use(input: JSONObject, setup: Boolean, done: (Any?) -> Unit) {
        check(prompt == null)
        val name = alias(input)
        val digits = input.getInt("digits")
        val period = input.getInt("period")
        require(digits in 6..8 && period in 5..300)
        val options = BiometricPrompt.PromptInfo.Builder()
            .setTitle(if (setup) "Set up phone verification" else "Use verification code")
            .setSubtitle(input.getString("site").take(180))
            .setNegativeButtonText("Cancel")
            .setConfirmationRequired(true)
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .build()
        if (setup) install(input, name)
        fun finish(value: JSONObject?) {
            prompt = null
            if (value == null && setup) runCatching { keys.deleteEntry(name) }
            done(value)
        }
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationError(code: Int, reason: CharSequence) = finish(null)

            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                val interval = period * 1000L
                val until = interval - System.currentTimeMillis() % interval
                val margin = if (input.optBoolean("remote")) minOf(10000L, interval / 3) else minOf(2500L, interval / 5)
                val wait = if (until < margin) until + 50L else 0L
                host.window.decorView.postDelayed({
                    finish(runCatching {
                        check(!host.isDestroyed && !host.isFinishing)
                        check(host.lifecycle.currentState.isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED))
                        next(requireNotNull(result.cryptoObject?.mac), digits, period)
                    }.getOrNull())
                }, wait)
            }
        }
        runCatching {
            val key = keys.getKey(name, null) as SecretKey
            val mac = Mac.getInstance(key.algorithm).apply { init(key) }
            prompt = BiometricPrompt(host, host.mainExecutor, callback).also {
                it.authenticate(options, BiometricPrompt.CryptoObject(mac))
            }
        }.onFailure { finish(null) }
    }
}
