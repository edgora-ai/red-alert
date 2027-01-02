package com.futurewar.redalert

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.res.Configuration
import android.graphics.Color
import android.hardware.display.DisplayManager
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewClientCompat
import org.json.JSONObject
import java.io.File
import kotlin.math.roundToInt

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var webViewDestroyed = false
    private var webViewPaused = false
    private var pendingStopTimers = false
    private var pendingPauseRunnable: Runnable? = null
    private var lastBackPressMs = 0L
    private var lastDisplayRotation = -1
    private var displayListener: DisplayManager.DisplayListener? = null
    private var noisyReceiver: BroadcastReceiver? = null
    private var lastLoadedDeepLinkQuery = ""
    private var audioFocusRequest: AudioFocusRequest? = null
    private val mainHandler = Handler(Looper.getMainLooper())
    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { change ->
        val state = when (change) {
            AudioManager.AUDIOFOCUS_LOSS,
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> "loss"
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> "duck"
            AudioManager.AUDIOFOCUS_GAIN -> "gain"
            else -> return@OnAudioFocusChangeListener
        }
        evalJsSafely("try{window.__onAndroidAudioFocus&&window.__onAndroidAudioFocus('$state');}catch(e){}")
    }

    @Volatile private var safeTopDp = 0
    @Volatile private var safeBottomDp = 0
    @Volatile private var safeLeftDp = 0
    @Volatile private var safeRightDp = 0

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        volumeControlStream = AudioManager.STREAM_MUSIC

        WindowCompat.setDecorFitsSystemWindows(window, false)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            window.attributes.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
        }
        window.decorView.setBackgroundColor(Color.parseColor("#07111C"))

        webView = WebView(this).apply {
            setBackgroundColor(Color.parseColor("#07111C"))
            overScrollMode = View.OVER_SCROLL_NEVER
            isHorizontalScrollBarEnabled = false
            isVerticalScrollBarEnabled = false
            isHapticFeedbackEnabled = false
            setLayerType(View.LAYER_TYPE_HARDWARE, null)
            setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        }
        setContentView(webView)
        applyImmersiveMode()

        ViewCompat.setOnApplyWindowInsetsListener(webView) { _, insets ->
            val cut = insets.getInsets(WindowInsetsCompat.Type.displayCutout())
            val gestures = insets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures())
            val density = resources.displayMetrics.density.coerceAtLeast(1f)
            safeTopDp = (cut.top / density).roundToInt()
            safeBottomDp = (maxOf(cut.bottom, gestures.bottom) / density).roundToInt()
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
                    target.endsWith(".woff2") -> resp.mimeType = "font/woff2"
                    target.endsWith(".json") -> resp.mimeType = "application/json"
                    target.endsWith(".mp3") -> resp.mimeType = "audio/mpeg"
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
            mediaPlaybackRequiresUserGesture = false
            useWideViewPort = true
            loadWithOverviewMode = true
            textZoom = 100
            setSupportZoom(false)
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            builtInZoomControls = false
            displayZoomControls = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            userAgentString = "$userAgentString FutureWarAndroid/${appVersionName()}"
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

            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                runOnUiThread {
                    webViewDestroyed = true
                    runCatching {
                        (view.parent as? ViewGroup)?.removeView(view)
                        view.destroy()
                    }
                    if (!isFinishing && !isDestroyed) recreate()
                }
                return true
            }
        }

        webView.addJavascriptInterface(AndroidNativeBridge(), "AndroidNative")
        val initialQuery = extractDeepLinkQuery(intent)
        lastLoadedDeepLinkQuery = initialQuery
        val startUrl = if (initialQuery.isNotEmpty()) "https://$APP_HOST/index.html?$initialQuery" else "https://$APP_HOST/index.html"
        webView.loadUrl(startUrl)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webViewDestroyed) {
                    finish()
                    return
                }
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

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val query = extractDeepLinkQuery(intent)
        if (query.isNotEmpty() && query != lastLoadedDeepLinkQuery && !webViewDestroyed && ::webView.isInitialized) {
            lastLoadedDeepLinkQuery = query
            val url = "https://$APP_HOST/index.html?$query"
            runCatching {
                webView.evaluateJavascript("try{window.__onAndroidBeforeReload&&window.__onAndroidBeforeReload();}catch(e){}") {
                    if (!webViewDestroyed) runCatching { webView.loadUrl(url) }
                }
            }.onFailure {
                if (!webViewDestroyed) runCatching { webView.loadUrl(url) }
            }
        }
    }

    private fun extractDeepLinkQuery(src: Intent?): String {
        val uri = src?.data ?: return ""
        val allowed = setOf("game", "p2p", "lan", "ws", "seed", "mode", "map", "diff", "fund", "grace", "mut", "faction", "doctrine", "lang", "mission", "rival", "arena", "live", "seat", "arenaUrl")
        val pairs = mutableListOf<String>()
        runCatching {
            for (k in uri.queryParameterNames) {
                if (k !in allowed) continue
                val v = uri.getQueryParameter(k) ?: continue
                pairs.add("${android.net.Uri.encode(k)}=${android.net.Uri.encode(v)}")
            }
        }
        return pairs.joinToString("&")
    }

    private fun appVersionName(): String = runCatching {
        packageManager.getPackageInfo(packageName, 0).versionName ?: "1.2.0"
    }.getOrDefault("1.2.0")

    private fun appVersionCode(): Long = runCatching {
        val pi = packageManager.getPackageInfo(packageName, 0)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) pi.longVersionCode else @Suppress("DEPRECATION") pi.versionCode.toLong()
    }.getOrDefault(3L)

    private fun evalJsSafely(js: String) {
        if (webViewDestroyed || !::webView.isInitialized) return
        webView.post {
            if (!webViewDestroyed) runCatching { webView.evaluateJavascript(js, null) }
        }
    }

    private fun pushSafeInsetsToJs() {
        val js = "try{var r=document.documentElement.style;" +
            "r.setProperty('--sat','${safeTopDp}px');" +
            "r.setProperty('--sab','${safeBottomDp}px');" +
            "r.setProperty('--sal','${safeLeftDp}px');" +
            "r.setProperty('--sar','${safeRightDp}px');}catch(e){}"
        evalJsSafely(js)
    }

    private fun applyImmersiveMode() {
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        controller.hide(WindowInsetsCompat.Type.systemBars())
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) {
            applyImmersiveMode()
            ViewCompat.requestApplyInsets(webView)
        }
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        applyImmersiveMode()
        ViewCompat.requestApplyInsets(webView)
    }

    override fun onStart() {
        super.onStart()
        cancelPendingPause()
        if (!webViewDestroyed) runCatching { webView.resumeTimers() }
        val dm = getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        if (dm != null && displayListener == null) {
            lastDisplayRotation = currentDisplayRotation()
            val listener = object : DisplayManager.DisplayListener {
                override fun onDisplayAdded(displayId: Int) {}
                override fun onDisplayRemoved(displayId: Int) {}
                override fun onDisplayChanged(displayId: Int) {
                    val rot = currentDisplayRotation()
                    if (rot != lastDisplayRotation) {
                        lastDisplayRotation = rot
                        applyImmersiveMode()
                        if (!webViewDestroyed) ViewCompat.requestApplyInsets(webView)
                    }
                }
            }
            dm.registerDisplayListener(listener, mainHandler)
            displayListener = listener
        }
        if (noisyReceiver == null) {
            val rx = object : BroadcastReceiver() {
                override fun onReceive(context: Context?, intent: Intent?) {
                    if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY && !webViewDestroyed) {
                        evalJsSafely("try{window.__onAndroidAudioFocus&&window.__onAndroidAudioFocus('loss');}catch(e){}")
                    }
                }
            }
            runCatching {
                ContextCompat.registerReceiver(
                    this,
                    rx,
                    IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                    ContextCompat.RECEIVER_NOT_EXPORTED
                )
                noisyReceiver = rx
            }
        }
    }

    private fun requestGameAudioFocus(): Boolean {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return true
        if (audioFocusRequest == null) {
            val attrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
            audioFocusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setAcceptsDelayedFocusGain(false)
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
                .build()
        }
        val req = audioFocusRequest ?: return true
        return runCatching { am.requestAudioFocus(req) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED }.getOrDefault(true)
    }

    private fun abandonGameAudioFocus() {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        audioFocusRequest?.let { runCatching { am.abandonAudioFocusRequest(it) } }
    }

    private fun cancelPendingPause() {
        pendingPauseRunnable?.let { mainHandler.removeCallbacks(it) }
        pendingPauseRunnable = null
        pendingStopTimers = false
    }

    override fun onResume() {
        super.onResume()
        cancelPendingPause()
        webViewPaused = false
        val granted = requestGameAudioFocus()
        applyImmersiveMode()
        if (!webViewDestroyed && ::webView.isInitialized) {
            ViewCompat.requestApplyInsets(webView)
            runCatching { webView.onResume() }
            val focusState = if (granted) "gain" else "loss"
            evalJsSafely("try{window.__onAndroidAudioFocus&&window.__onAndroidAudioFocus('$focusState');window.__onAndroidLifecycle&&window.__onAndroidLifecycle('resume');}catch(e){}")
        }
    }

    override fun onPause() {
        if (!isInMultiWindowMode) {
            abandonGameAudioFocus()
            pauseWebViewAfterJs(
                alsoPauseTimers = false,
                pauseJs = "try{window.__onAndroidLifecycle&&window.__onAndroidLifecycle('pause');}catch(e){}"
            )
        }
        super.onPause()
    }

    private fun pauseWebViewAfterJs(
        alsoPauseTimers: Boolean,
        pauseJs: String = "try{window.__onAndroidLifecycle&&window.__onAndroidLifecycle('pause');}catch(e){}"
    ) {
        if (webViewDestroyed || !::webView.isInitialized) return
        if (alsoPauseTimers) pendingStopTimers = true
        if (webViewPaused) {
            if (pendingStopTimers) {
                pendingStopTimers = false
                runCatching { webView.pauseTimers() }
            }
            return
        }
        if (pendingPauseRunnable != null) return
        var completed = false
        val finishPause = Runnable {
            if (completed || webViewDestroyed) return@Runnable
            completed = true
            pendingPauseRunnable = null
            val shouldPause = !lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)
            if (shouldPause && !webViewPaused) {
                webViewPaused = true
                runCatching { webView.onPause() }
                if (pendingStopTimers) {
                    pendingStopTimers = false
                    runCatching { webView.pauseTimers() }
                }
            } else {
                pendingStopTimers = false
            }
        }
        pendingPauseRunnable = finishPause
        mainHandler.postDelayed(finishPause, 120L)
        runCatching {
            webView.evaluateJavascript(pauseJs) {
                mainHandler.removeCallbacks(finishPause)
                finishPause.run()
            }
        }.onFailure {
            mainHandler.removeCallbacks(finishPause)
            finishPause.run()
        }
    }

    override fun onStop() {
        val dm = getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        displayListener?.let { dm?.unregisterDisplayListener(it) }
        displayListener = null
        noisyReceiver?.let { runCatching { unregisterReceiver(it) } }
        noisyReceiver = null
        if (!webViewDestroyed && ::webView.isInitialized) {
            if (isInMultiWindowMode) {
                if (!webViewPaused) {
                    abandonGameAudioFocus()
                    pauseWebViewAfterJs(
                        alsoPauseTimers = true,
                        pauseJs = "try{window.__onAndroidLifecycle&&window.__onAndroidLifecycle('pause');}catch(e){}"
                    )
                } else {
                    runCatching { webView.pauseTimers() }
                }
            } else if (pendingPauseRunnable != null) {
                pendingStopTimers = true
            } else {
                runCatching { webView.pauseTimers() }
            }
        }
        super.onStop()
    }

    private fun currentDisplayRotation(): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            display?.rotation ?: -1
        } else {
            @Suppress("DEPRECATION")
            windowManager.defaultDisplay?.rotation ?: -1
        }
    }

    override fun onDestroy() {
        cancelPendingPause()
        webViewPaused = false
        abandonGameAudioFocus()
        val dm = getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager
        displayListener?.let { dm?.unregisterDisplayListener(it) }
        displayListener = null
        noisyReceiver?.let { runCatching { unregisterReceiver(it) } }
        noisyReceiver = null
        if (!webViewDestroyed && ::webView.isInitialized) {
            webViewDestroyed = true
            runCatching {
                webView.removeJavascriptInterface("AndroidNative")
                webView.stopLoading()
                (webView.parent as? ViewGroup)?.removeView(webView)
                webView.destroy()
            }
        }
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
                "tap", "light" -> VibrationEffect.createOneShot(10L, 85)
                "select" -> VibrationEffect.createOneShot(18L, 120)
                "command" -> VibrationEffect.createOneShot(24L, 175)
                "heavy" -> VibrationEffect.createOneShot(46L, 240)
                "boom" -> VibrationEffect.createOneShot(56L, 255)
                "warning", "alert" -> VibrationEffect.createWaveform(longArrayOf(0L, 35L, 55L, 45L), -1)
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
                put("versionName", appVersionName())
                put("versionCode", appVersionCode())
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
        fun copyText(text: String?): Boolean {
            val body = text?.takeIf { it.isNotEmpty() } ?: return false
            return runCatching {
                val cm = getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager ?: return false
                cm.setPrimaryClip(ClipData.newPlainText(getString(R.string.app_name), body))
                true
            }.getOrDefault(false)
        }

        @JavascriptInterface
        fun shareText(title: String?, text: String?): Boolean {
            val body = text?.takeIf { it.isNotBlank() } ?: return false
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
            return true
        }

        @JavascriptInterface
        fun shareImageDataUrl(filename: String?, dataUrl: String?, title: String?): Boolean {
            val raw = dataUrl?.takeIf { it.startsWith("data:image/") } ?: return false
            val comma = raw.indexOf(',')
            if (comma < 0 || comma + 1 >= raw.length) return false
            return runCatching {
                val bytes = Base64.decode(raw.substring(comma + 1), Base64.DEFAULT)
                if (bytes.isEmpty()) return false
                val dir = File(cacheDir, "posters").apply { mkdirs() }
                // Clean stale cached posters (>6 files) so cacheDir stays tiny
                dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(6)?.forEach { it.delete() }
                val safeName = (filename ?: "future-war-poster.png")
                    .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                    .let { if (it.endsWith(".png", ignoreCase = true)) it else "$it.png" }
                val outFile = File(dir, safeName)
                outFile.writeBytes(bytes)
                val uri = FileProvider.getUriForFile(this@MainActivity, "$packageName.fileprovider", outFile)
                val sendIntent = Intent(Intent.ACTION_SEND).apply {
                    type = "image/png"
                    putExtra(Intent.EXTRA_STREAM, uri)
                    putExtra(Intent.EXTRA_SUBJECT, title ?: getString(R.string.app_name))
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
                runOnUiThread {
                    runCatching {
                        startActivity(Intent.createChooser(sendIntent, title ?: getString(R.string.app_name)))
                    }
                }
                true
            }.getOrDefault(false)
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
