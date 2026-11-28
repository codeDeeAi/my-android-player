package com.pulse.carplayer

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.Settings
import android.util.Base64
import android.view.View
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.webkit.WebViewAssetLoader
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.MoreExecutors
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.util.concurrent.Executors

/**
 * Hosts the UI (HTML + Three.js in a WebView) and connects it to [PlaybackService]
 * through a [MediaController]. The JS side talks to us via the `PulseNative` bridge.
 */
@OptIn(UnstableApi::class)
class MainActivity : AppCompatActivity() {

    private lateinit var web: WebView
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor()
    private val prefs by lazy { getSharedPreferences(Prefs.FILE, MODE_PRIVATE) }

    private var controllerFuture: ListenableFuture<MediaController>? = null
    private var controller: MediaController? = null

    private var tracks: List<Track> = emptyList()
    private var queueIsLibrary = false
    private var triedResume = false
    private var lastArtwork: ByteArray? = null

    // Bluetooth / other apps
    private lateinit var ext: ExternalMedia
    private lateinit var tap: ExternalAudioTap
    private lateinit var btApp: HeadUnitBtApp

    // "Now playing" broadcasts some players send (works without media access)
    private var bTitle = ""
    private var bArtist = ""
    private var bAlbum = ""
    private var bPlaying: Boolean? = null
    private var bAt = 0L
    private val metaReceiver = object : BroadcastReceiver() {
        override fun onReceive(c: Context, i: Intent) {
            val t = i.getStringExtra("track") ?: i.getStringExtra("title")
            if (!t.isNullOrBlank()) {
                bTitle = t
                bArtist = i.getStringExtra("artist") ?: ""
                bAlbum = i.getStringExtra("album") ?: ""
            }
            if (i.hasExtra("playing")) bPlaying = i.getBooleanExtra("playing", false)
            else if (i.hasExtra("isPlaying")) bPlaying = i.getBooleanExtra("isPlaying", false)
            bAt = System.currentTimeMillis()
            if (bPlaying == true) setLastActive("external")
            onExternalChanged()
        }
    }
    private val META_ACTIONS = arrayOf(
        "com.android.music.metachanged", "com.android.music.playstatechanged", "com.android.music.playbackcomplete",
        "com.android.music.queuechanged", "com.htc.music.metachanged", "com.sec.android.app.music.metachanged",
        "com.samsung.sec.android.MusicPlayer.metachanged", "com.miui.player.metachanged", "com.sonyericsson.music.metachanged",
        "com.spotify.music.metadatachanged", "com.spotify.music.playbackstatechanged", "com.andrew.apollo.metachanged",
        "com.maxmpz.audioplayer.TRACK_CHANGED", "com.maxmpz.audioplayer.STATUS_CHANGED",
    )
    private var started = false
    /** "auto" | "local" | "external" */
    private var sourceMode = "auto"
    /** Which source played most recently ("local" or "external"). */
    private var lastActive = "local"
    @Volatile private var currentSource = "local"
    private var extArtKey: Any? = null
    @Volatile private var extArtworkDataUrl = ""

    @Volatile private var stateJson = "{}"
    @Volatile private var libraryJson = "[]"
    @Volatile private var artworkDataUrl = ""
    @Volatile private var scanning = false

    private val micPermissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) {
            restartTap()
            updateState(push = true)
        }

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { rescan() }

    private val folderPicker =
        registerForActivityResult(ActivityResultContracts.OpenDocumentTree()) { uri: Uri? ->
            if (uri == null) return@registerForActivityResult
            try {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            } catch (_: SecurityException) {
            }
            val folders = prefs.getStringSet(Prefs.FOLDERS, emptySet())!!.toMutableSet()
            folders += uri.toString()
            prefs.edit().putStringSet(Prefs.FOLDERS, folders).apply()
            rescan()
        }

    private val ticker = object : Runnable {
        override fun run() {
            updateState(push = false)
            main.postDelayed(this, 500)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        SpectrumAnalyzer.latencyMs = prefs.getLong(Prefs.LATENCY, 250)
        sourceMode = prefs.getString(Prefs.SOURCE_MODE, "auto") ?: "auto"
        lastActive = prefs.getString(Prefs.LAST_SOURCE, "local") ?: "local"
        ext = ExternalMedia(this) { main.post { onExternalChanged() } }
        tap = ExternalAudioTap(this).apply { mode = prefs.getString(Prefs.VIZ_INPUT, "auto") ?: "auto" }
        btApp = HeadUnitBtApp(this).apply { chosenPkg = prefs.getString(Prefs.BT_APP, null) }
        io.execute { btApp.candidates() } // warm the app list off the main thread

        if (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0) {
            WebView.setWebContentsDebuggingEnabled(true)
        }

        web = WebView(this)
        web.setBackgroundColor(0xFF000000.toInt())
        web.setLayerType(View.LAYER_TYPE_HARDWARE, null)
        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            allowFileAccess = false
        }
        val loader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? =
                loader.shouldInterceptRequest(request.url)
        }
        web.addJavascriptInterface(Bridge(), "PulseNative")
        setContentView(web)
        web.loadUrl("https://appassets.androidplatform.net/assets/index.html")

        hideSystemBars()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.Pulse ? Pulse.onBack() : false") { r ->
                    // Keep playing in the background instead of closing.
                    if (r != "true") moveTaskToBack(true)
                }
            }
        })

        requestPermissionsThenScan()

        // Rescan automatically when a USB stick / SD card is inserted and indexed.
        contentResolver.registerContentObserver(
            MediaStore.Audio.Media.EXTERNAL_CONTENT_URI, true, mediaObserver,
        )
    }

    private val debouncedRescan = Runnable { rescan() }
    private val mediaObserver = object : ContentObserver(main) {
        override fun onChange(selfChange: Boolean) {
            main.removeCallbacks(debouncedRescan)
            main.postDelayed(debouncedRescan, 2500)
        }
    }

    override fun onStart() {
        super.onStart()
        val token = SessionToken(this, ComponentName(this, PlaybackService::class.java))
        val future = MediaController.Builder(this, token).buildAsync()
        controllerFuture = future
        future.addListener({
            val c = try { future.get() } catch (e: Exception) { return@addListener }
            controller = c
            c.addListener(object : Player.Listener {
                override fun onEvents(player: Player, events: Player.Events) = onLocalChanged()
                override fun onMediaMetadataChanged(mediaMetadata: MediaMetadata) = updateArtwork(mediaMetadata)
            })
            queueIsLibrary = queueMatchesLibrary(c)
            updateArtwork(c.mediaMetadata)
            updateState(push = true)
            maybeResume()
        }, MoreExecutors.directExecutor())
        main.post(ticker)
        started = true
        ext.start()
        try {
            ContextCompat.registerReceiver(this, metaReceiver, IntentFilter().apply { META_ACTIONS.forEach { addAction(it) } },
                ContextCompat.RECEIVER_EXPORTED)
        } catch (_: Exception) {}
        updateSource()
    }

    override fun onStop() {
        started = false
        ext.stop()
        try { unregisterReceiver(metaReceiver) } catch (_: Exception) {}
        tap.stop()
        main.removeCallbacks(ticker)
        controllerFuture?.let { MediaController.releaseFuture(it) }
        controllerFuture = null
        controller = null
        super.onStop()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) hideSystemBars()
    }

    override fun onDestroy() {
        contentResolver.unregisterContentObserver(mediaObserver)
        main.removeCallbacks(debouncedRescan)
        web.destroy()
        io.shutdown()
        super.onDestroy()
    }

    private fun hideSystemBars() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    // ---------------------------------------------------------------- library

    private fun requestPermissionsThenScan() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 33) {
            needed += Manifest.permission.READ_MEDIA_AUDIO
            needed += Manifest.permission.POST_NOTIFICATIONS
        } else {
            needed += Manifest.permission.READ_EXTERNAL_STORAGE
        }
        val missing = needed.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        if (missing.isEmpty()) rescan() else permissionLauncher.launch(missing.toTypedArray())
    }

    private var rescanPending = false

    private fun rescan() {
        // A change arriving mid-scan (e.g. USB stick being indexed) must not be lost.
        if (scanning) {
            rescanPending = true
            return
        }
        scanning = true
        rescanPending = false
        emit("scanning")
        val folders = prefs.getStringSet(Prefs.FOLDERS, emptySet())!!.toSet()
        io.execute {
            val found = try {
                MusicLibrary.scan(applicationContext, folders)
            } catch (e: Exception) {
                null
            }
            val json = found?.let { MusicLibrary.toJson(it) }
            main.post {
                if (found != null && json != null) {
                    tracks = found
                    libraryJson = json
                    queueIsLibrary = controller?.let { queueMatchesLibrary(it) } ?: false
                }
                scanning = false
                emit("library")
                maybeResume()
                if (rescanPending) rescan()
            }
        }
    }

    private fun queueMatchesLibrary(c: MediaController): Boolean {
        if (c.mediaItemCount == 0 || c.mediaItemCount != tracks.size) return false
        for (i in tracks.indices) if (c.getMediaItemAt(i).mediaId != tracks[i].id) return false
        return true
    }

    private fun mediaItems(): List<MediaItem> = tracks.map { t ->
        val uri = Uri.parse(t.id)
        MediaItem.Builder()
            .setMediaId(t.id)
            .setUri(uri)
            .setRequestMetadata(MediaItem.RequestMetadata.Builder().setMediaUri(uri).build())
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(t.title)
                    .setArtist(t.artist.ifEmpty { null })
                    .setAlbumTitle(t.album.ifEmpty { null })
                    .setIsPlayable(true)
                    .setIsBrowsable(false)
                    .build(),
            )
            .build()
    }

    /** Ignition on → pick up where we left off. */
    private fun maybeResume() {
        val c = controller ?: return
        if (triedResume || tracks.isEmpty()) return
        triedResume = true
        if (c.mediaItemCount > 0 || !prefs.getBoolean(Prefs.RESUME, true)) return
        val lastId = prefs.getString(Prefs.LAST_ID, null) ?: return
        val idx = tracks.indexOfFirst { it.id == lastId }
        if (idx < 0) return
        val pos = prefs.getLong(Prefs.LAST_POS, 0)
        val dur = tracks[idx].durationMs
        c.setMediaItems(mediaItems(), idx, if (dur > 0 && pos > dur - 3000) 0 else pos)
        queueIsLibrary = true
        c.prepare()
        // Don't steal audio from the phone: if Bluetooth/another app is playing, or was the
        // last thing playing when the car was switched off, only load the song (paused).
        val externalWasLast = prefs.getString(Prefs.LAST_SOURCE, "local") == "external"
        if (!extPlaying() && !externalWasLast) c.play()
    }

    private fun setLastActive(src: String) {
        if (lastActive == src) return
        lastActive = src
        prefs.edit().putString(Prefs.LAST_SOURCE, src).apply()
    }

    // ---------------------------------------------------------------- state → JS

    // ---------------------------------------------------------------- source switching

    private fun localPlaying() = controller?.isPlaying == true

    /** Phone / Bluetooth playing, from the best information we have. */
    private fun extPlaying(): Boolean = when {
        ext.connected -> ext.isPlaying
        bPlaying != null && System.currentTimeMillis() - bAt < 30 * 60_000 -> bPlaying == true
        else -> btApp.assumedPlaying
    }

    /** Can we reach the Bluetooth player at all? */
    // System media keys always reach *something*, so Bluetooth is always selectable.
    private fun extReachable() = true

    private fun effectiveSource(): String = when (sourceMode) {
        "local" -> "local"
        "external" -> "external"
        else -> when {
            localPlaying() -> "local"
            extPlaying() -> "external"
            lastActive == "external" && extReachable() -> "external"
            else -> "local"
        }
    }

    private fun onLocalChanged() {
        if (localPlaying()) {
            setLastActive("local")
            // Starting a song here pauses the phone / Bluetooth player.
            if (sourceMode != "external" && extPlaying()) {
                if (ext.connected) ext.pause() else if (btApp.assumedPlaying || bPlaying == true) btApp.pause()
                btApp.assumedPlaying = false
            }
        }
        updateSource()
        updateState(push = true)
    }

    private fun onExternalChanged() {
        if (extPlaying()) {
            setLastActive("external")
            // Phone started playing over Bluetooth: pause our own player so they don't overlap.
            if (sourceMode != "local" && localPlaying()) controller?.pause()
        }
        tap.externalPlaying = extPlaying()
        updateExternalArtwork()
        updateSource()
        updateState(push = true)
    }

    private fun updateSource() {
        val s = effectiveSource()
        if (s != currentSource) {
            currentSource = s
            emit("art")
        }
        if (s == "external" && started && tap.mode != "sim" && tap.mode != "off") askMic(force = false)
        val wantTap = started && s == "external" && tap.mode != "sim" && tap.mode != "off"
        if (wantTap && !tap.running) tap.start()
        if (!wantTap && tap.running) tap.stop()
    }

    private fun restartTap() {
        tap.stop()
        updateSource()
    }

    private fun updateState(push: Boolean) {
        if (!::ext.isInitialized) return
        val c = controller
        val external = currentSource == "external"
        val json = JSONObject()
            .put("connected", c != null)
            .put("source", currentSource)
            .put("sourceMode", sourceMode)
            .put("sourceLabel", if (external) (if (ext.connected) ext.appLabel else btApp.selected()?.label ?: "").ifEmpty { "Bluetooth" } else "USB / SD")
            .put("device", "Android ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT}) · ${Build.MANUFACTURER} ${Build.MODEL}")
            .put("control", if (ext.connected) "session" else if (btApp.selected() != null) "buttons" else "keys")
            .put("btApp", btApp.toJson())
            .put("broadcast", bAt > 0)
            .put("scanning", scanning)
            .put("latency", SpectrumAnalyzer.latencyMs)
            .put("resume", prefs.getBoolean(Prefs.RESUME, true))
            .put("vizInput", tap.mode)
            .put("tapStatus", if (tap.mode == "sim") "sim" else tap.status)
            .put("micPermission", tap.hasMicPermission())
            .put("ext", JSONObject()
                .put("access", ext.hasAccess())
                .put("connected", ext.connected)
                .put("app", ext.appLabel)
                .put("pkg", ext.packageName)
                .put("sessions", ext.sessionPackages.joinToString(", "))
                .put("avrcp", ext.avrcpAvailable)
                .put("viaAvrcp", ext.viaAvrcp)
                .put("playing", ext.isPlaying)
                .put("canSeek", ext.canSeek))
        if (external && ext.connected) {
            json.put("playing", ext.isPlaying)
                .put("playWhenReady", ext.isPlaying)
                .put("buffering", false)
                .put("id", "ext:" + ext.packageName + ":" + ext.title)
                .put("index", -1)
                .put("title", ext.title)
                .put("artist", ext.artist)
                .put("album", ext.album)
                .put("pos", ext.positionMs)
                .put("dur", ext.durationMs)
                .put("canSeek", ext.canSeek)
                .put("shuffle", false)
                .put("repeat", 0)
        } else if (external) {
            // No media access: controls go out as media-button presses; song info only if broadcast.
            json.put("playing", extPlaying())
                .put("playWhenReady", extPlaying())
                .put("buffering", false)
                .put("id", "ext:bt:" + bTitle)
                .put("index", -1)
                .put("title", bTitle)
                .put("artist", bArtist)
                .put("album", bAlbum)
                .put("pos", 0)
                .put("dur", 0)
                .put("canSeek", false)
                .put("shuffle", false)
                .put("repeat", 0)
        } else if (c != null) {
            val md = c.mediaMetadata
            json.put("playing", c.isPlaying)
                .put("playWhenReady", c.playWhenReady)
                .put("buffering", c.playbackState == Player.STATE_BUFFERING)
                .put("id", c.currentMediaItem?.mediaId ?: "")
                .put("index", if (queueIsLibrary) c.currentMediaItemIndex else -1)
                .put("title", md.title?.toString() ?: "")
                .put("artist", md.artist?.toString() ?: "")
                .put("album", md.albumTitle?.toString() ?: "")
                .put("pos", c.currentPosition)
                .put("dur", c.duration.coerceAtLeast(0))
                .put("canSeek", true)
                .put("shuffle", c.shuffleModeEnabled)
                .put("repeat", c.repeatMode)
        }
        stateJson = json.toString()
        if (push) emit("state")
    }

    private fun updateExternalArtwork() {
        val bmp = ext.artwork
        val key: Any? = bmp?.let { System.identityHashCode(it).toString() + ext.title }
        if (key == extArtKey) return
        extArtKey = key
        if (bmp == null) {
            extArtworkDataUrl = ""
            if (currentSource == "external") emit("art")
            return
        }
        io.execute {
            extArtworkDataUrl = try {
                val scale = 320f / maxOf(bmp.width, bmp.height)
                val small = if (scale < 1f) Bitmap.createScaledBitmap(bmp, (bmp.width * scale).toInt().coerceAtLeast(1),
                    (bmp.height * scale).toInt().coerceAtLeast(1), true) else bmp
                val bytes = ByteArrayOutputStream().also { small.compress(Bitmap.CompressFormat.JPEG, 85, it) }
                "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
            } catch (e: Exception) {
                ""
            }
            main.post { if (currentSource == "external") emit("art") }
        }
    }

    private fun updateArtwork(md: MediaMetadata) {
        val data = md.artworkData
        if (data === lastArtwork || (data != null && lastArtwork != null && data.contentEquals(lastArtwork))) return
        lastArtwork = data
        if (data == null) {
            artworkDataUrl = ""
            emit("art")
            return
        }
        io.execute {
            artworkDataUrl = try {
                val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(data, 0, data.size, opts)
                var sample = 1
                while (opts.outWidth / (sample * 2) >= 320) sample *= 2
                val bmp = BitmapFactory.decodeByteArray(
                    data, 0, data.size, BitmapFactory.Options().apply { inSampleSize = sample },
                )
                val bytes = ByteArrayOutputStream().also { bmp.compress(Bitmap.CompressFormat.JPEG, 85, it) }
                "data:image/jpeg;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP)
            } catch (e: Exception) {
                ""
            }
            main.post { emit("art") }
        }
    }

    private fun emit(event: String) {
        if (!::web.isInitialized) return
        main.post { web.evaluateJavascript("window.Pulse && Pulse.onNative('$event')", null) }
    }

    private fun setSourceModeInternal(mode: String) {
        sourceMode = if (mode == "local" || mode == "external") mode else "auto"
        prefs.edit().putString(Prefs.SOURCE_MODE, sourceMode).apply()
        if (sourceMode == "external") setLastActive("external")
        if (sourceMode == "local") setLastActive("local")
        updateSource()
        updateState(push = true)
    }

    /** Head units often hide this screen; try every known way in. */
    private fun openNotificationAccess() {
        val me = ComponentName(this, MediaListenerService::class.java).flattenToString()
        val attempts = mutableListOf<Intent>()
        if (Build.VERSION.SDK_INT >= 30) {
            attempts += Intent(Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME, me)
        }
        attempts += Intent("android.settings.ACTION_NOTIFICATION_LISTENER_SETTINGS")
        attempts += Intent().setClassName("com.android.settings", "com.android.settings.Settings\$NotificationAccessSettingsActivity")
        attempts += Intent().setClassName("com.android.settings", "com.android.settings.Settings\$ManageApplicationsActivity")
            .putExtra(":settings:show_fragment", "com.android.settings.notification.NotificationAccessSettings")
        attempts += Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
        for (i in attempts) {
            if (i.resolveActivity(packageManager) == null) continue
            try {
                startActivity(i)
                if (i.action == Settings.ACTION_APPLICATION_DETAILS_SETTINGS) {
                    Toast.makeText(this, "Look for “Notification access” or “Special app access” and enable Pulse Player",
                        Toast.LENGTH_LONG).show()
                }
                return
            } catch (_: Exception) {}
        }
        Toast.makeText(this, "This head unit hides that setting. Bluetooth controls still work via media buttons.",
            Toast.LENGTH_LONG).show()
    }

    private fun openAppDetails() {
        openSettings(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, "Couldn't open app settings", Uri.parse("package:$packageName"))
    }

    /** Ask for the microphone; if Android won't show the prompt any more, open the app's settings page. */
    private fun askMic(force: Boolean) {
        if (tap.hasMicPermission()) return
        val asked = prefs.getBoolean(Prefs.MIC_ASKED, false)
        if (!asked || shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) {
            prefs.edit().putBoolean(Prefs.MIC_ASKED, true).apply()
            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        } else if (force) {
            openAppDetails()
            Toast.makeText(this, "Open Permissions and allow Microphone", Toast.LENGTH_LONG).show()
        }
    }

    private fun openSettings(action: String, fallback: String, data: Uri? = null) {
        try {
            startActivity(Intent(action).apply { if (data != null) setData(data) })
        } catch (e: Exception) {
            Toast.makeText(this, fallback, Toast.LENGTH_LONG).show()
        }
    }

    // ---------------------------------------------------------------- JS bridge

    /** Methods called from JavaScript. They run on a WebView thread, so player calls hop to main. */
    inner class Bridge {
        private fun ui(block: (MediaController) -> Unit) = main.post { controller?.let(block) }

        @JavascriptInterface fun getState(): String = stateJson
        @JavascriptInterface fun getLibrary(): String = libraryJson
        @JavascriptInterface fun getArtwork(): String =
            if (currentSource == "external") extArtworkDataUrl else artworkDataUrl

        @JavascriptInterface
        fun getSpectrum(): String {
            val s = (if (currentSource == "external") tap.latest() else SpectrumAnalyzer.latest()) ?: return ""
            val sb = StringBuilder(s.size * 4)
            for (i in s.indices) {
                if (i > 0) sb.append(',')
                sb.append(s[i].toInt() and 0xFF)
            }
            return sb.toString()
        }

        @JavascriptInterface
        fun playIndex(i: Int) = ui { c ->
            if (i !in tracks.indices) return@ui
            if (sourceMode == "external") setSourceModeInternal("auto")
            setLastActive("local")
            if (queueIsLibrary && c.mediaItemCount == tracks.size) {
                c.seekTo(i, 0)
            } else {
                c.setMediaItems(mediaItems(), i, 0)
                queueIsLibrary = true
            }
            c.prepare()
            c.play()
        }

        @JavascriptInterface
        fun togglePlay() = main.post {
            if (currentSource == "external") {
                if (ext.connected) ext.toggle() else { btApp.playPause(); if (btApp.assumedPlaying) controller?.pause() }
                onExternalChanged()
                return@post
            }
            val c = controller ?: return@post
            if (c.mediaItemCount == 0) {
                if (tracks.isNotEmpty()) playIndex(0)
            } else if (c.isPlaying) c.pause() else {
                if (c.playbackState == Player.STATE_IDLE) c.prepare()
                if (c.playbackState == Player.STATE_ENDED) c.seekToDefaultPosition()
                c.play()
            }
        }

        @JavascriptInterface fun next() = main.post {
            if (currentSource != "external") controller?.seekToNext()
            else if (ext.connected) ext.next() else { btApp.next(); onExternalChanged() }
        }
        @JavascriptInterface fun previous() = main.post {
            if (currentSource != "external") controller?.seekToPrevious()
            else if (ext.connected) ext.previous() else { btApp.previous(); onExternalChanged() }
        }

        @JavascriptInterface
        fun setBtApp(pkg: String) = main.post {
            btApp.chosenPkg = pkg.ifEmpty { null }
            prefs.edit().putString(Prefs.BT_APP, btApp.chosenPkg).apply()
            updateState(push = true)
        }

        @JavascriptInterface
        fun openBtApp() = main.post {
            if (!btApp.launch()) Toast.makeText(this@MainActivity, "Couldn't open the Bluetooth app", Toast.LENGTH_SHORT).show()
        }

        @JavascriptInterface fun openAppSettings() = main.post { openAppDetails() }
        @JavascriptInterface fun seekTo(ms: Double) = main.post {
            if (currentSource == "external") ext.seekTo(ms.toLong()) else controller?.seekTo(ms.toLong())
        }

        /** "auto" | "local" | "external" */
        @JavascriptInterface fun setSourceMode(mode: String) = main.post { setSourceModeInternal(mode) }

        /** "auto" | "system" | "mic" | "sim" | "off" */
        @JavascriptInterface
        fun setVizInput(mode: String) = main.post {
            tap.mode = mode
            prefs.edit().putString(Prefs.VIZ_INPUT, mode).apply()
            if ((mode == "auto" || mode == "system" || mode == "mic") && !tap.hasMicPermission()) askMic(force = true)
            else restartTap()
            updateState(push = true)
        }

        @JavascriptInterface
        fun requestMic() = main.post { askMic(force = true) }

        @JavascriptInterface
        fun openMediaAccess() = main.post { openNotificationAccess() }

        @JavascriptInterface
        fun openBluetoothSettings() = main.post {
            openSettings(Settings.ACTION_BLUETOOTH_SETTINGS, "Couldn't open Bluetooth settings on this unit.")
        }

        @JavascriptInterface fun refreshExternal() = main.post { ext.refresh() }
        @JavascriptInterface fun setShuffle(on: Boolean) = ui { it.shuffleModeEnabled = on }

        @JavascriptInterface
        fun cycleRepeat() = ui {
            it.repeatMode = when (it.repeatMode) {
                Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
                Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
                else -> Player.REPEAT_MODE_OFF
            }
        }

        @JavascriptInterface fun rescan() = main.post { this@MainActivity.requestPermissionsThenScan() }

        @JavascriptInterface
        fun addFolder() = main.post {
            try {
                folderPicker.launch(null)
            } catch (e: ActivityNotFoundException) {
                Toast.makeText(this@MainActivity, "This head unit has no folder picker", Toast.LENGTH_LONG).show()
            }
        }

        @JavascriptInterface
        fun clearFolders() = main.post {
            prefs.edit().remove(Prefs.FOLDERS).apply()
            this@MainActivity.rescan()
        }

        @JavascriptInterface
        fun setLatency(ms: Int) {
            SpectrumAnalyzer.latencyMs = ms.toLong().coerceIn(0, 1000)
            prefs.edit().putLong(Prefs.LATENCY, SpectrumAnalyzer.latencyMs).apply()
        }

        @JavascriptInterface
        fun setResume(on: Boolean) = prefs.edit().putBoolean(Prefs.RESUME, on).apply()

        @JavascriptInterface
        fun keepScreenOn(on: Boolean) = main.post {
            if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }
}
