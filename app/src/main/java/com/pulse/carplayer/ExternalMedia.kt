package com.pulse.carplayer

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.MediaMetadata
import android.media.browse.MediaBrowser
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.util.Log
import androidx.core.app.NotificationManagerCompat

/** Needed only so Android lets us read other apps' media sessions (notification access). */
class MediaListenerService : NotificationListenerService()

/**
 * Finds and controls media playing in *other* apps — most importantly the head unit's
 * Bluetooth music player, so a phone streaming over Bluetooth can be shown and controlled.
 *
 * Two routes:
 *  1. MediaSessionManager.getActiveSessions() — every app that publishes a media session
 *     (BT music apps, Spotify on the unit, radio apps…). Requires notification access.
 *  2. Android's own Bluetooth AVRCP controller (com.android.bluetooth), used by head units
 *     that run the standard Android Bluetooth stack as an A2DP sink. Works without access.
 */
class ExternalMedia(private val context: Context, private val onChange: () -> Unit) {
    companion object {
        private const val TAG = "ExternalMedia"
        private val AVRCP_BROWSER = ComponentName(
            "com.android.bluetooth",
            "com.android.bluetooth.avrcpcontroller.BluetoothMediaBrowserService",
        )
    }

    private val main = Handler(Looper.getMainLooper())
    private val msm = context.getSystemService(Context.MEDIA_SESSION_SERVICE) as MediaSessionManager
    private val listener = ComponentName(context, MediaListenerService::class.java)
    private var controller: MediaController? = null
    private var browser: MediaBrowser? = null
    private var listening = false

    /** Package names of the other apps with active media sessions (for diagnostics). */
    var sessionPackages: List<String> = emptyList()
        private set
    var viaAvrcp = false
        private set
    var avrcpAvailable = false
        private set

    private val sessionsChanged = MediaSessionManager.OnActiveSessionsChangedListener { list ->
        pick(list)
    }

    private val callback = object : MediaController.Callback() {
        override fun onPlaybackStateChanged(state: PlaybackState?) = onChange()
        override fun onMetadataChanged(metadata: MediaMetadata?) = onChange()
        override fun onSessionDestroyed() {
            setController(null, false)
            refresh()
        }
    }

    fun hasAccess(): Boolean =
        NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)

    fun start() {
        avrcpAvailable = try {
            context.packageManager.getServiceInfo(AVRCP_BROWSER, 0)
            true
        } catch (e: PackageManager.NameNotFoundException) {
            false
        }
        refresh()
    }

    /** Re-reads the session list (e.g. after the user grants notification access). */
    fun refresh() {
        if (hasAccess()) {
            try {
                if (!listening) {
                    msm.addOnActiveSessionsChangedListener(sessionsChanged, listener, main)
                    listening = true
                }
                pick(msm.getActiveSessions(listener))
            } catch (e: SecurityException) {
                Log.w(TAG, "No access to media sessions", e)
            }
        }
        if (controller == null) connectAvrcp()
        onChange()
    }

    fun stop() {
        if (listening) {
            try { msm.removeOnActiveSessionsChangedListener(sessionsChanged) } catch (_: Exception) {}
            listening = false
        }
        setController(null, false)
        browser?.disconnect()
        browser = null
    }

    private fun pick(list: List<MediaController>?) {
        val others = list.orEmpty().filter { it.packageName != context.packageName }
        sessionPackages = others.map { it.packageName }
        val best = others.firstOrNull { it.playbackState?.state == PlaybackState.STATE_PLAYING }
            ?: others.firstOrNull { it.packageName.contains("bluetooth", true) || it.packageName.contains(".bt", true) }
            ?: others.firstOrNull()
        if (best != null) setController(best, false)
        else if (!viaAvrcp) { setController(null, false); connectAvrcp() }
        onChange()
    }

    private fun setController(c: MediaController?, avrcp: Boolean) {
        val old = controller
        if (old != null && c != null && old.sessionToken == c.sessionToken) return
        old?.unregisterCallback(callback)
        controller = c
        viaAvrcp = avrcp && c != null
        c?.registerCallback(callback, main)
    }

    private fun connectAvrcp() {
        if (!avrcpAvailable || browser != null) return
        try {
            val b = MediaBrowser(context, AVRCP_BROWSER, object : MediaBrowser.ConnectionCallback() {
                override fun onConnected() {
                    val token = browser?.sessionToken ?: return
                    if (controller == null) {
                        setController(MediaController(context, token), true)
                        onChange()
                    }
                }
                override fun onConnectionFailed() { browser = null }
                override fun onConnectionSuspended() { browser = null }
            }, null)
            browser = b
            b.connect()
        } catch (e: Exception) {
            Log.w(TAG, "AVRCP browser unavailable", e)
            browser = null
        }
    }

    // ------------------------------------------------------------------ state

    val connected: Boolean get() = controller != null
    val packageName: String get() = controller?.packageName ?: ""

    val appLabel: String
        get() {
            val pkg = controller?.packageName ?: return ""
            if (viaAvrcp) return "Bluetooth"
            return try {
                val pm = context.packageManager
                pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString()
            } catch (e: Exception) {
                pkg
            }
        }

    val isPlaying: Boolean
        get() = controller?.playbackState?.state.let {
            it == PlaybackState.STATE_PLAYING || it == PlaybackState.STATE_BUFFERING ||
                it == PlaybackState.STATE_FAST_FORWARDING || it == PlaybackState.STATE_REWINDING
        }

    private val md: MediaMetadata? get() = controller?.metadata

    val title: String get() = md?.getString(MediaMetadata.METADATA_KEY_TITLE)
        ?: md?.getString(MediaMetadata.METADATA_KEY_DISPLAY_TITLE) ?: ""
    val artist: String get() = md?.getString(MediaMetadata.METADATA_KEY_ARTIST)
        ?: md?.getString(MediaMetadata.METADATA_KEY_ALBUM_ARTIST)
        ?: md?.getString(MediaMetadata.METADATA_KEY_DISPLAY_SUBTITLE) ?: ""
    val album: String get() = md?.getString(MediaMetadata.METADATA_KEY_ALBUM) ?: ""
    val durationMs: Long get() = md?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.coerceAtLeast(0) ?: 0

    val artwork: Bitmap?
        get() = md?.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART)
            ?: md?.getBitmap(MediaMetadata.METADATA_KEY_ART)
            ?: md?.getBitmap(MediaMetadata.METADATA_KEY_DISPLAY_ICON)

    /** Current position, extrapolated from the last update the player sent. */
    val positionMs: Long
        get() {
            val s = controller?.playbackState ?: return 0
            if (s.position < 0) return 0
            var p = s.position
            if (s.state == PlaybackState.STATE_PLAYING && s.lastPositionUpdateTime > 0) {
                p += ((SystemClock.elapsedRealtime() - s.lastPositionUpdateTime) * s.playbackSpeed).toLong()
            }
            val d = durationMs
            return if (d > 0) p.coerceIn(0, d) else p
        }

    val canSeek: Boolean
        get() = (controller?.playbackState?.actions ?: 0L) and PlaybackState.ACTION_SEEK_TO != 0L

    // ------------------------------------------------------------------ controls

    private val tc get() = controller?.transportControls

    fun play() { tc?.play() }
    fun pause() { tc?.pause() }
    fun toggle() { if (isPlaying) pause() else play() }
    fun next() { tc?.skipToNext() }
    fun previous() { tc?.skipToPrevious() }
    fun seekTo(ms: Long) { if (canSeek) tc?.seekTo(ms) }
}
