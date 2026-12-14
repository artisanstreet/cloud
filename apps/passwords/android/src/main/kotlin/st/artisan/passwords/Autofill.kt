package st.artisan.passwords

import android.app.PendingIntent
import android.app.assist.AssistStructure
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.CancellationSignal
import android.service.autofill.AutofillService
import android.service.autofill.Dataset
import android.service.autofill.FillCallback
import android.service.autofill.FillRequest
import android.service.autofill.FillResponse
import android.service.autofill.SaveCallback
import android.service.autofill.SaveRequest
import android.text.InputType
import android.util.Base64
import android.view.View
import android.view.autofill.AutofillId
import android.widget.RemoteViews
import java.security.MessageDigest
import java.security.SecureRandom

internal data class Client(val id: String, val name: String, val signature: String)

internal fun identify(context: Context, id: String): Client {
    val manager = context.packageManager
    val info = manager.getPackageInfo(id, PackageManager.GET_SIGNING_CERTIFICATES)
    val signing = requireNotNull(info.signingInfo).apkContentsSigners.single()
    val digest = MessageDigest.getInstance("SHA-256").digest(signing.toByteArray())
    val certificate = Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
    val name = manager.getApplicationLabel(requireNotNull(info.applicationInfo)).toString()
    return Client(id, name, certificate)
}

internal fun presentation(context: Context) = RemoteViews(context.packageName, android.R.layout.simple_list_item_1).apply {
    setTextViewText(android.R.id.text1, "Artisan Passwords")
}

private enum class Field { Username, Password, Code }
private typealias Node = AssistStructure.ViewNode

private fun kind(node: Node): Field? {
    val hints = node.autofillHints.orEmpty().map { it.lowercase() }
    val variation = node.inputType and InputType.TYPE_MASK_VARIATION
    val field_type = node.inputType and InputType.TYPE_MASK_CLASS
    return when {
        node.visibility != View.VISIBLE || node.autofillType != View.AUTOFILL_TYPE_TEXT || !node.isEnabled -> null
        hints.any { it == "newpassword" || it == "newusername" } -> null
        hints.any { it == "smsotp" || it == "smsotpcode" || it == "onetimecode" || it == "one-time-code" } -> Field.Code
        hints.contains("password") -> Field.Password
        hints.any { it == "emailaddress" || it == "username" } -> Field.Username
        field_type == InputType.TYPE_CLASS_TEXT && variation == InputType.TYPE_TEXT_VARIATION_PASSWORD -> Field.Password
        field_type == InputType.TYPE_CLASS_TEXT && variation == InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS -> Field.Username
        else -> null
    }
}

private fun fields(structure: AssistStructure): Map<Field, AutofillId> {
    val result = linkedMapOf<Field, AutofillId>()
    val roots = ArrayDeque<Node>()
    for (i in 0 until structure.windowNodeCount) roots.add(structure.getWindowNodeAt(i).rootViewNode)
    var count = 0
    while (roots.isNotEmpty() && count++ < 3000) {
        val node = roots.removeFirst()
        if (node.webDomain != null || node.className == "android.webkit.WebView") return emptyMap()
        val key = kind(node)
        val id = node.autofillId
        if (key != null && id != null) {
            if (result.contains(key)) return emptyMap()
            result[key] = id
        }
        for (index in 0 until node.childCount) roots.add(node.getChildAt(index))
    }
    if (roots.isNotEmpty()) return emptyMap()
    return if (Field.Code in result) result.filterKeys { it == Field.Code } else result
}

class Autofill : AutofillService() {
    override fun onFillRequest(request: FillRequest, cancellation: CancellationSignal, callback: FillCallback) {
        if (cancellation.isCanceled) return
        val response = runCatching {
            val structure = request.fillContexts.last().structure
            val package_id = structure.activityComponent.packageName
            require(package_id != packageName)
            val client = identify(this, package_id)
            val targets = fields(structure)
            if (targets.isEmpty()) return@runCatching null
            val intent = Intent(this, Fill::class.java)
                .putExtra("target", client.id)
                .putExtra("certificate", client.signature)
            val dataset = Dataset.Builder(presentation(this))
            targets.forEach { (field, id) ->
                intent.putExtra(field.name, id)
                dataset.setValue(id, null)
            }
            val authorization = PendingIntent.getActivity(this, SecureRandom().nextInt(), intent, PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE)
            dataset.setAuthentication(authorization.intentSender)
            FillResponse.Builder().addDataset(dataset.build()).build()
        }.getOrNull()
        if (!cancellation.isCanceled) callback.onSuccess(response)
    }

    override fun onSaveRequest(request: SaveRequest, callback: SaveCallback) {
        callback.onSuccess()
    }
}
