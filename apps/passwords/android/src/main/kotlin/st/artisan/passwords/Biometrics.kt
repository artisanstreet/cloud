package st.artisan.passwords

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.fragment.app.FragmentActivity
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

class Biometrics(private val host: FragmentActivity, private val factor: Boolean = false) {
    private val alias = if (factor) "st.artisan.passwords.factor" else "st.artisan.passwords.unlock"
    private val strength = BiometricManager.Authenticators.BIOMETRIC_STRONG
    private val storage = host.getSharedPreferences("keys", Context.MODE_PRIVATE)
    private val keys get() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private var prompt: BiometricPrompt? = null

    val supported get() = BiometricManager.from(host).canAuthenticate(strength) == BiometricManager.BIOMETRIC_SUCCESS
    val enrolled get() = storage.contains(alias) && keys.containsAlias(alias)

    private fun store(value: String?) {
        val update = storage.edit()
        if (value == null) update.remove(alias) else update.putString(alias, value)
        check(update.commit())
    }

    fun remove() {
        keys.deleteEntry(alias)
        store(null)
    }

    private fun generate(): SecretKey {
        val purpose = KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        val config = KeyGenParameterSpec.Builder(alias, purpose)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setUserAuthenticationRequired(true)
            .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
            .setInvalidatedByBiometricEnrollment(true)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(config)
            generateKey()
        }
    }

    fun verify(value: String?, result: (String?) -> Unit, disabling: Boolean = false) {
        check(prompt == null && supported)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        val stored = if (value == null) Base64.decode(storage.getString(alias, null), Base64.NO_WRAP) else null
        if (stored != null) {
            require(stored.size > 28)
            cipher.init(Cipher.DECRYPT_MODE, keys.getKey(alias, null), GCMParameterSpec(128, stored, 0, 12))
        } else {
            require(value != null && value.startsWith("AST1-"))
            cipher.init(Cipher.ENCRYPT_MODE, generate())
        }
        val options = BiometricPrompt.PromptInfo.Builder()
            .setTitle(when {
                factor && stored == null -> "Enable Artisan sign-in approval"
                factor && disabling -> "Turn off sign-in approval"
                factor -> "Approve Artisan sign-in"
                stored == null -> "Enable biometric unlock"
                else -> "Unlock Artisan Passwords"
            })
            .setAllowedAuthenticators(strength)
            .setNegativeButtonText("Cancel")
            .setConfirmationRequired(true)
            .build()
        val callback = object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationError(code: Int, reason: CharSequence) {
                prompt = null
                result(null)
            }

            override fun onAuthenticationSucceeded(auth: BiometricPrompt.AuthenticationResult) {
                prompt = null
                result(runCatching {
                    val verified = requireNotNull(auth.cryptoObject?.cipher)
                    if (stored != null) {
                        val plaintext = verified.doFinal(stored, 12, stored.size - 12)
                        plaintext.toString(Charsets.UTF_8).also { plaintext.fill(0) }
                    } else {
                        val plaintext = requireNotNull(value).toByteArray()
                        val sealed = runCatching { verified.iv + verified.doFinal(plaintext) }
                            .also { plaintext.fill(0) }
                            .getOrThrow()
                        store(Base64.encodeToString(sealed, Base64.NO_WRAP))
                        "saved"
                    }
                }.getOrNull())
            }
        }
        prompt = BiometricPrompt(host, host.mainExecutor, callback).also { it.authenticate(options, BiometricPrompt.CryptoObject(cipher)) }
    }
}
