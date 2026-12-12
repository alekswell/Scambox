package ru.scambox.app

import android.annotation.SuppressLint
import android.app.Activity
import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.wifi.WifiManager
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient

class MainActivity : Activity() {

    private lateinit var web: WebView
    private var trusted = false
    private val connectUrl = "file:///android_asset/connect.html"

    private fun isTv(): Boolean {
        val ui = getSystemService(Context.UI_MODE_SERVICE) as UiModeManager
        return ui.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION ||
            packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK)
    }

    inner class Bridge {
        @JavascriptInterface
        fun isTv(): Boolean = this@MainActivity.isTv()

        @JavascriptInterface
        fun localIp(): String = Net.localIps().firstOrNull() ?: ""

        @JavascriptInterface
        fun startHost() {
            if (!trusted) return
            val i = Intent(this@MainActivity, HostService::class.java)
            if (Build.VERSION.SDK_INT >= 26) startForegroundService(i) else startService(i)
        }

        @JavascriptInterface
        fun hostRunning(): Boolean = HostService.running

        @JavascriptInterface
        fun stopHost() {
            if (!trusted) return
            stopService(Intent(this@MainActivity, HostService::class.java))
            android.os.Process.killProcess(android.os.Process.myPid())
        }

        @JavascriptInterface
        fun saved(): String =
            getSharedPreferences("scambox", MODE_PRIVATE).getString("saved", "") ?: ""

        @JavascriptInterface
        fun open(url: String) {
            if (!trusted) return
            if (!url.startsWith("http://")) return
            getSharedPreferences("scambox", MODE_PRIVATE).edit().putString("saved", url).apply()
            runOnUiThread { web.loadUrl(url) }
        }

        @JavascriptInterface
        fun forget() {
            if (!trusted) return
            getSharedPreferences("scambox", MODE_PRIVATE).edit().remove("saved").apply()
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        web = WebView(this)
        setContentView(web)
        web.setBackgroundColor(0xFF1B0B33.toInt())
        web.isFocusable = true
        web.isFocusableInTouchMode = true

        val s = web.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.mediaPlaybackRequiresUserGesture = false
        s.cacheMode = WebSettings.LOAD_NO_CACHE
        s.allowFileAccess = true
        s.useWideViewPort = true
        s.loadWithOverviewMode = true
        s.mixedContentMode = WebSettings.MIXED_CONTENT_ALWAYS_ALLOW

        web.addJavascriptInterface(Bridge(), "Android")
        web.webChromeClient = WebChromeClient()
        web.webViewClient = object : WebViewClient() {
            override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
                trusted = url.startsWith("file:///android_asset/")
                // экран игры — только горизонтально, пульт и меню — как удобно
                requestedOrientation = if (url.contains("/host") && url.startsWith("http://"))
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
                else android.content.pm.ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }

            @Deprecated("old signature, still used on API < 23")
            override fun onReceivedError(
                view: WebView, errorCode: Int, description: String?, failingUrl: String?
            ) {
                if (failingUrl != null && failingUrl.startsWith("http://")) {
                    view.loadUrl(connectUrl + "?err=1")
                }
            }
        }

        hideBars()
        web.loadUrl(connectUrl)
        web.requestFocus()
    }

    private fun hideBars() {
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
            or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
            or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            or View.SYSTEM_UI_FLAG_LAYOUT_STABLE)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideBars()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        val u = web.url ?: ""
        if (u.startsWith("http://")) {
            web.loadUrl(connectUrl + "?back=1")
        } else {
            @Suppress("DEPRECATION")
            super.onBackPressed()
        }
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }
}
