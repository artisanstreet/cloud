package st.artisan.passwords

import android.app.Activity
import android.content.Intent
import android.service.autofill.Dataset
import android.view.autofill.AutofillId
import android.view.autofill.AutofillManager
import android.view.autofill.AutofillValue
import org.json.JSONObject

class Fill : Passwords() {
    private fun verified(): Client {
        val client = identify(this, requireNotNull(intent.getStringExtra("target")))
        require(client.signature == intent.getStringExtra("certificate"))
        return client
    }

    override fun context(): JSONObject {
        val client = verified()
        val app = JSONObject()
            .put("name", client.name)
            .put("package", client.id)
            .put("certificate", client.signature)
            .put("action", if (intent.hasExtra("Code")) "factor" else "login")
        return JSONObject().put("application", app)
    }

    override fun fill(input: JSONObject) {
        verified()
        val dataset = Dataset.Builder(presentation(this))
        var count = 0
        for (field in listOf("Username", "Password", "Code")) {
            val id = intent.getParcelableExtra<AutofillId>(field) ?: continue
            val value = input.optString(field.lowercase())
            if (value.isNotEmpty()) {
                dataset.setValue(id, AutofillValue.forText(value))
                count++
            }
        }
        require(count > 0)
        val result = Intent().putExtra(AutofillManager.EXTRA_AUTHENTICATION_RESULT, dataset.build())
        setResult(Activity.RESULT_OK, result)
        finish()
    }
}
