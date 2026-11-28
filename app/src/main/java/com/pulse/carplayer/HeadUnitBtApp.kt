package com.pulse.carplayer

import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.media.AudioManager
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import org.json.JSONArray
import org.json.JSONObject

/**
 * The head unit's own Bluetooth music app (e.g. "BT Music"), controlled WITHOUT any special
 * permission: we send it the same media-button key presses the steering wheel sends.
 *
 * Many aftermarket head units ship a proprietary Bluetooth app that doesn't publish a normal
 * media session, and hide the notification-access screen needed to read sessions. Media
 * buttons still work, because that's how their own steering-wheel controls reach the app.
 */
class HeadUnitBtApp(private val context: Context) {
    companion object {
        private const val TAG = "HeadUnitBtApp"
        /** Bluetooth system services: no player UI, never the right target. */
        private val STACK_PACKAGES = setOf(
            "com.android.bluetooth", "com.google.android.bluetooth", "com.android.bluetoothmidiservice",
            "com.google.android.bluetoothmidiservice", "com.android.bluetooth.services",
        )
        private val BT_HINT = Regex("(bluetooth|btmusic|bt_music|bt\\.music|\\.bt\\b|\\bbt\\b|\\.bt\\.|a2dp|avrcp|蓝牙|blue)", RegexOption.IGNORE_CASE)
    }

    data class Candidate(
        val pkg: String,
        val label: String,
        val receiver: ComponentName?,
        val launchable: Boolean,
        val system: Boolean,
        val btLike: Boolean,
        val score: Int,
    )

    private val pm = context.packageManager
    private val audio = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private var cache: List<Candidate>? = null

    /** Package chosen by the user; null = pick automatically. */
    var chosenPkg: String? = null

    /** Best guess at whether the phone is playing (we can't read it without access). */
    @Volatile var assumedPlaying = false

    fun candidates(refresh: Boolean = false): List<Candidate> {
        cache?.let { if (!refresh) return it }
        val receivers = HashMap<String, ComponentName>()
        try {
            for (ri in pm.queryBroadcastReceivers(Intent(Intent.ACTION_MEDIA_BUTTON), 0)) {
                val ai = ri.activityInfo ?: continue
                receivers.putIfAbsent(ai.packageName, ComponentName(ai.packageName, ai.name))
            }
        } catch (e: Exception) {
            Log.w(TAG, "queryBroadcastReceivers failed", e)
        }
        val apps = try { pm.getInstalledApplications(0) } catch (e: Exception) { emptyList() }
        val out = ArrayList<Candidate>()
        for (ai in apps) {
            val pkg = ai.packageName
            if (pkg == context.packageName) continue
            val label = try { pm.getApplicationLabel(ai).toString() } catch (e: Exception) { pkg }
            val btLike = BT_HINT.containsMatchIn(pkg) || BT_HINT.containsMatchIn(label)
            val rec = receivers[pkg]
            if (!btLike && rec == null) continue
            val launchable = pm.getLaunchIntentForPackage(pkg) != null
            val system = ai.flags and ApplicationInfo.FLAG_SYSTEM != 0
            var score = 0
            if (btLike) score += 4
            if (label.contains("music", true) || pkg.contains("music", true)) score += 2
            if (rec != null) score += 2
            if (system) score += 1
            if (launchable) score += 1
            if (pkg in STACK_PACKAGES) score -= 6 // the stack itself, not the player UI
            out += Candidate(pkg, label, rec, launchable, system, btLike, score)
        }
        out.sortByDescending { it.score }
        cache = out
        return out
    }

    fun selected(): Candidate? {
        val list = candidates()
        chosenPkg?.let { p -> list.firstOrNull { it.pkg == p }?.let { return it } }
        // Only auto-pick apps that look like Bluetooth players; anything else must be chosen by the user.
        val usable = list.filter { it.btLike && it.pkg !in STACK_PACKAGES }
        // A real BT music player has a screen to open; prefer those, then ones with a button receiver.
        return usable.firstOrNull { it.launchable } ?: usable.firstOrNull { it.receiver != null }
    }

    // ------------------------------------------------------------------ controls

    fun playPause() { send(KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE); assumedPlaying = !assumedPlaying }
    fun play() { send(KeyEvent.KEYCODE_MEDIA_PLAY); assumedPlaying = true }
    fun pause() { send(KeyEvent.KEYCODE_MEDIA_PAUSE); assumedPlaying = false }
    fun next() { send(KeyEvent.KEYCODE_MEDIA_NEXT); assumedPlaying = true }
    fun previous() { send(KeyEvent.KEYCODE_MEDIA_PREVIOUS); assumedPlaying = true }

    private fun send(code: Int) {
        val c = selected()
        val t = SystemClock.uptimeMillis()
        val down = KeyEvent(t, t, KeyEvent.ACTION_DOWN, code, 0)
        val up = KeyEvent(t, t, KeyEvent.ACTION_UP, code, 0)
        if (c?.receiver != null) {
            // Straight to the Bluetooth app's media-button receiver, like its steering-wheel handler.
            for (ev in arrayOf(down, up)) {
                val i = Intent(Intent.ACTION_MEDIA_BUTTON)
                    .setComponent(c.receiver)
                    .putExtra(Intent.EXTRA_KEY_EVENT, ev)
                try { context.sendBroadcast(i) } catch (e: Exception) { Log.w(TAG, "send failed", e) }
            }
            return
        }
        // Fallback: let Android route it to whichever app last played audio.
        audio.dispatchMediaKeyEvent(down)
        audio.dispatchMediaKeyEvent(up)
    }

    fun launch(): Boolean {
        val c = selected() ?: return false
        val i = pm.getLaunchIntentForPackage(c.pkg) ?: return false
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        return try { context.startActivity(i); true } catch (e: Exception) { false }
    }

    fun toJson(): JSONObject {
        val sel = selected()
        val arr = JSONArray()
        candidates().take(12).forEach {
            arr.put(JSONObject().put("pkg", it.pkg).put("label", it.label).put("buttons", it.receiver != null))
        }
        return JSONObject()
            .put("pkg", sel?.pkg ?: "")
            .put("label", sel?.label ?: "")
            .put("buttons", sel?.receiver != null)
            .put("launchable", sel?.launchable ?: false)
            .put("chosen", chosenPkg ?: "")
            .put("candidates", arr)
    }
}
