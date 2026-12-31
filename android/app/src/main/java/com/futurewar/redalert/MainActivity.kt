package com.futurewar.redalert

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONObject
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var lastBackPressMs = 0L

    @Volatile private var safeTopDp = 0
    @Volatile private var safeBottomDp = 0
    @Volatile private var safeLeftDp = 0
    @Volatile private var safeRightDp = 0

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        window.decorView.setBackgroundColor(Color.parseColor("#07111C"))

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#07111C"))
            overScrollMode = View.OVER_SCROLL_NEVER
            isHorizontalScrollBarEnabled = false
            isVerticalScrollBarEnabled = false
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        }
        setContentView(webView)
        applyImmersiveMode()

        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeTopDp = (cut.top / density).roundToInt()
            safeBottomDp = (cut.bottom / density).roundToInt()
            safeLeftDp = (cut.left / density).roundToInt()
            safeRightDp = (cut.right / density).roundToInt()
            pushSafeInsetsToJs()
            insets
        }

        val innerAssets = WebViewAssetLoader.AssetsPathHandler(this)
        val wwwHandler = WebViewAssetLoader.PathHandler { rawPath ->
            val clean = rawPath.trimStart('/')
            val target = if (clean.isEmpty()) "www/index.html" else "www/$clean"
            val resp = innerAssets.handle(target)
            if (resp != null) {
                when {
                    target.endsWith(".js") || target.endsWith(".mjs") -> resp.mimeType = "application/javascript"
                    target.endsWith(".css") -> resp.mimeType = "text/css"
                    target.endsWith(".glb") -> resp.mimeType = "model/gltf-binary"
                    target.endsWith(".webmanifest") -> resp.mimeType = "application/manifest+json"
                    target.endsWith(".svg") -> resp.mimeType = "image/svg+xml"
                }
            }
            resp
        }

        val assetLoader = WebViewAssetLoader.Builder()
            .setDomain(APP_HOST)
            .addPathHandler("/", wwwHandler)
            .build()

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            builtInZoomControls = false
            displayZoomControls = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            userAgentString = "$userAgentString FutureWarAndroid/1.0"
        }

        webView.webChromeClient = WebChromeClient()
        webView.webViewClient = object : WebViewClientCompat() {
            override fun shouldInterceptRequest(
                view: WebView,
                request: WebResourceRequest
            ): WebResourceResponse? {
                return assetLoader.shouldInterceptRequest(request.url)
            }

            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val url = request.url
                if (url.host == APP_HOST) return false
                if (url.scheme == "http" || url.scheme == "https") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, url)) }
                    return true
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                pushSafeInsetsToJs()
            }
        }

        webView.addJavascriptInterface(AndroidNativeBridge(), "AndroidNative")
        webView.loadUrl("https://$APP_HOST/index.html")

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                webView.evaluateJavascript(
                    "(function(){ try { return !!(window.__onAndroidBack && window.__onAndroidBack()); } catch(e){ return false; } })()"
                ) { result ->
                    if (result == "true") return@evaluateJavascript
                    val now = System.currentTimeMillis()
                    if (now - lastBackPressMs < 2000L) {
                        finish()
                    } else {
                        lastBackPressMs = now
                        Toast.makeText(
                            this@MainActivity,
                            getString(R.string.press_back_again_exit),
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }
            }
        })
    }

    private fun pushSafeInsetsToJs() {
        val js = "try{var r=document.documentElement.style;" +
            "r.setProperty('--sat','${safeTopDp}px');" +
            "r.setProperty('--sab','${safeBottomDp}px');" +
            "r.setProperty('--sal','${safeLeftDp}px');" +
            "r.setProperty('--sar','${safeRightDp}px');}catch(e){}"
        webView.post { webView.evaluateJavascript(js, null) }
    }

    private fun applyImmersiveMode() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) applyImmersiveMode()
    }

    override fun onResume() {
        super.onResume()
        applyImmersiveMode()
        webView.onResume()
        webView.resumeTimers()
    }

    override fun onPause() {
        webView.onPause()
        webView.pauseTimers()
        super.onPause()
    }

    override fun onDestroy() {
        webView.removeJavascriptInterface("AndroidNative")
        webView.destroy()
        super.onDestroy()
    }

    private fun getVibrator(): Vibrator? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val vm = getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            vm?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    }

    inner class AndroidNativeBridge {
        @JavascriptInterface
        fun vibrate(kind: String?) {
            val vib = getVibrator() ?: return
            if (!vib.hasVibrator()) return
            val effect = when (kind) {
                "select" -> VibrationEffect.createOneShot(18L, 120)
                "command" -> VibrationEffect.createOneShot(24L, 175)
                "heavy" -> VibrationEffect.createOneShot(46L, 240)
                "warning" -> VibrationEffect.createWaveform(longArrayOf(0L, 35L, 55L, 45L), -1)
                "victory" -> VibrationEffect.createWaveform(longArrayOf(0L, 28L, 45L, 32L, 55L, 65L), -1)
                else -> VibrationEffect.createOneShot(12L, 90)
            }
            runCatching { vib.vibrate(effect) }
        }

        @JavascriptInterface
        fun getDeviceProfile(): String {
            val am = getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            val memInfo = ActivityManager.MemoryInfo()
            am?.getMemoryInfo(memInfo)
            val totalMemMb = (memInfo.totalMem / (1024L * 1024L)).toInt()
            val refreshRate = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                display?.refreshRate ?: 60f
            } else {
                @Suppress("DEPRECATION")
                windowManager.defaultDisplay?.refreshRate ?: 60f
            }
            return JSONObject().apply {
                put("sdkInt", Build.VERSION.SDK_INT)
                put("cpuCores", Runtime.getRuntime().availableProcessors())
                put("totalMemMb", totalMemMb)
                put("isLowRamDevice", am?.isLowRamDevice ?: false)
                put("refreshRate", refreshRate.roundToInt())
                put("model", Build.MODEL ?: "")
                put("manufacturer", Build.MANUFACTURER ?: "")
                put("safeTop", safeTopDp)
                put("safeBottom", safeBottomDp)
                put("safeLeft", safeLeftDp)
                put("safeRight", safeRightDp)
            }.toString()
        }

        @JavascriptInterface
        fun setKeepScreenOn(on: Boolean) {
            runOnUiThread {
                if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }

        @JavascriptInterface
        fun shareText(title: String?, text: String?) {
            val body = text?.takeIf { it.isNotBlank() } ?: return
            val sendIntent = Intent(Intent.ACTION_SEND).apply {
                type = "text/plain"
                putExtra(Intent.EXTRA_SUBJECT, title ?: getString(R.string.app_name))
                putExtra(Intent.EXTRA_TEXT, body)
            }
            runOnUiThread {
                runCatching {
                    startActivity(Intent.createChooser(sendIntent, title ?: getString(R.string.app_name)))
                }
            }
        }

        @JavascriptInterface
        fun exitApp() {
            runOnUiThread { finish() }
        }
    }

    companion object {
        private const val APP_HOST = "appassets.androidplatform.net"
    }
}
