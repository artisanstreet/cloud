package st.artisan.passwords

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

object Remote {
    private val path = Regex("/v1/passwords/[a-z-]+")
    private val credential = Regex("Passwords [a-zA-Z0-9_-]{43}")

    fun send(input: JSONObject): JSONObject {
        val route = input.getString("path")
        val method = input.getString("method")
        val header = input.optString("authorization", "")
        require(path.matches(route) && (method == "GET" || method == "POST"))
        require(header.isEmpty() || credential.matches(header))
        val connection = URL(BuildConfig.API_ORIGIN + route).openConnection() as HttpURLConnection
        return runCatching {
            connection.instanceFollowRedirects = false
            connection.useCaches = false
            connection.connectTimeout = 10000
            connection.readTimeout = 30000
            connection.requestMethod = method
            connection.setRequestProperty("Accept", "application/json")
            if (header.isNotEmpty()) connection.setRequestProperty("Authorization", header)
            if (method == "POST") {
                val data = input.getString("body").toByteArray()
                require(data.size <= 25165824)
                connection.doOutput = true
                connection.setFixedLengthStreamingMode(data.size)
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(data) }
            }
            val status = connection.responseCode
            require(status in 200..299 || status in 400..599)
            val stream = if (status < 300) connection.inputStream else connection.errorStream
            val body = stream?.bufferedReader()?.use { it.readText() } ?: ""
            JSONObject().put("status", status).put("body", body)
        }.also { connection.disconnect() }.getOrThrow()
    }
}
