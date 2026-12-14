package st.artisan.passwords

import android.annotation.SuppressLint
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.os.PersistableBundle
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.widget.FrameLayout
import android.webkit.CookieManager
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.net.toUri
import androidx.fragment.app.FragmentActivity
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executors

open class Passwords : FragmentActivity() {
    private val local = "https://appassets.androidplatform.net"
    private val resources_url = "$local/app/index.html"
    private val workers = Executors.newFixedThreadPool(2)
    private val codes by lazy { Codes(this) }
    private val biometrics by lazy { Biometrics(this) }
    private val factor by lazy { Biometrics(this, factor = true) }
    private val reference = Regex("[A-Za-z0-9_-]{43}(?:\\.[A-Za-z0-9_-]{43})?")
    private lateinit var browser: WebView
    private lateinit var frame: FrameLayout
    private var select: ValueCallback<Array<Uri>>? = null
    private var export: Export? = null
    private data class Export(val bytes: ByteArray, val done: (Any?) -> Unit)

    private val open_file = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        select?.onReceiveValue(uri?.takeIf { it.scheme == "content" }?.let { arrayOf(it) })
        select = null
    }
    private val save_file = registerForActivityResult(ActivityResultContracts.CreateDocument("application/octet-stream")) { uri ->
        val item = export ?: return@registerForActivityResult
        export = null
        workers.execute {
            val saved = runCatching {
                val file = requireNotNull(uri)
                require(file.scheme == "content")
                requireNotNull(contentResolver.openOutputStream(file, "wt")).use { it.write(item.bytes) }
                true
            }.getOrNull()
            item.bytes.fill(0)
            runOnUiThread { item.done(saved) }
        }
    }

    private fun requested(intent: Intent): String? {
        val target = intent.data ?: return null
        return target.lastPathSegment?.takeIf {
            target.scheme == "artisan-passwords" && target.host == "request" && reference.matches(it)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        requested(intent)?.let { code -> browser.evaluateJavascript("location.hash=" + JSONObject.quote("request=$code"), null) }
    }

    override fun onDestroy() {
        workers.shutdownNow()
        export?.bytes?.fill(0)
        select?.onReceiveValue(null)
        if (::browser.isInitialized) browser.destroy()
        super.onDestroy()
    }

    protected open fun context(): JSONObject = JSONObject()
    protected open fun fill(input: JSONObject) = Unit

    private fun appearance(dark: Boolean) {
        frame.setBackgroundColor(if (dark) Color.rgb(9, 9, 9) else Color.rgb(243, 244, 246))
        val light = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
        window.insetsController?.setSystemBarsAppearance(if (dark) 0 else light, light)
    }

    private fun handle(action: String, input: JSONObject, done: (Any?) -> Unit) {
        when (action) {
            "context" -> done(context().put("test", BuildConfig.TEST_DEVICE))
            "theme" -> { appearance(input.getBoolean("dark")); done(true) }
            "code-clear" -> { codes.clear(); done(true) }
            "code-has" -> done(codes.has(input))
            "code-remove" -> { codes.remove(input); done(true) }
            "code-create" -> codes.use(input, true, done)
            "code-use" -> codes.use(input, false, done)
            "supported" -> done(biometrics.supported)
            "enrolled" -> done(biometrics.enrolled)
            "remove" -> { biometrics.remove(); done(true) }
            "factor-store" -> factor.verify(input.getString("value"), done)
            "factor-sign" -> factor.verify(null, done, input.getBoolean("disabling"))
            "factor-remove" -> { factor.remove(); done(true) }
            "store" -> biometrics.verify(input.getString("value"), done)
            "unlock" -> biometrics.verify(null, done)
            "fetch" -> workers.execute {
                val response = runCatching { Remote.send(input) }.getOrNull()
                runOnUiThread { done(response) }
            }
            "copy" -> {
                val clip = ClipData.newPlainText("Passwords", input.getString("value"))
                clip.description.extras = PersistableBundle().apply { putBoolean("android.content.extra.IS_SENSITIVE", true) }
                getSystemService(ClipboardManager::class.java).setPrimaryClip(clip)
                done(true)
            }
            "save" -> {
                check(export == null)
                val name = input.getString("name").substringAfterLast('/').substringAfterLast('\\')
                require(name.isNotBlank() && name.length <= 256)
                export = Export(Base64.decode(input.getString("data"), Base64.NO_WRAP), done)
                save_file.launch(name)
            }
            "link" -> {
                val url = input.getString("url").toUri()
                require(url.scheme == "https" && url.host != null && url.userInfo == null)
                startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
                done(true)
            }
            "autofill" -> {
                startActivity(Intent(Settings.ACTION_REQUEST_SET_AUTOFILL_SERVICE, "package:$packageName".toUri()))
                done(true)
            }
            "fill" -> { fill(input); done(true) }
            "cancel" -> { done(true); finish() }
            else -> done(null)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (!BuildConfig.TEST_DEVICE) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        browser = WebView(this)
        browser.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        browser.isSaveEnabled = false
        WebView.setWebContentsDebuggingEnabled(BuildConfig.TEST_DEVICE)
        CookieManager.getInstance().setAcceptCookie(false)
        with(browser.settings) {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportMultipleWindows(false)
            javaScriptCanOpenWindowsAutomatically = false
        }
        val assets = WebViewAssetLoader.Builder()
            .addPathHandler("/app/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        browser.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
                val url = request.url
                val blocked = WebResourceResponse("text/plain", "utf-8", 403, "Blocked", emptyMap(), ByteArrayInputStream(byteArrayOf()))
                if (url.scheme != "https" || url.authority != "appassets.androidplatform.net" || request.method != "GET") return blocked
                if (request.isForMainFrame && url.path != "/app/index.html") return blocked
                val result = assets.shouldInterceptRequest(url) ?: return blocked
                if (request.isForMainFrame) result.responseHeaders = mapOf(
                    "Content-Security-Policy" to "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
                )
                return result
            }
        }
        browser.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, parameters: FileChooserParams): Boolean {
                select?.onReceiveValue(null)
                select = callback
                open_file.launch(arrayOf("*/*"))
                return true
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(browser,"ArtisanPasswords",setOf(local)) { _, message, origin, main, reply ->
                if (!main || origin.toString() != local) return@addWebMessageListener
                val json = runCatching { JSONObject(message.data ?: "") }.getOrNull() ?: return@addWebMessageListener
                val id = json.optString("id")
                if (!id.matches(Regex("[a-f0-9-]{36}"))) return@addWebMessageListener
                val done: (Any?) -> Unit = { value ->
                    if (!isDestroyed && WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))
                        reply.postMessage(JSONObject().put("id",id).put("result",value ?: JSONObject.NULL).toString())
                }
                runCatching { handle(json.getString("action"), json.getJSONObject("payload"), done) }.onFailure { done(null) }
            }
        } else {
            finish()
            return
        }
        frame = FrameLayout(this).apply {
            addView(browser)
            setOnApplyWindowInsetsListener { view, insets ->
                val edges = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(edges.left, edges.top, edges.right, edges.bottom)
                WindowInsets.CONSUMED
            }
        }
        setContentView(frame)
        appearance(false)
        val hash = requested(intent)?.let { "#request=$it" } ?: ""
        browser.loadUrl(resources_url + hash)
    }
}
