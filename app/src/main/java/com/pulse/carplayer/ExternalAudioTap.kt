package com.pulse.carplayer

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.audiofx.Visualizer
import android.os.Handler
import android.os.Looper
import android.util.Log
import androidx.core.content.ContextCompat
import kotlin.math.hypot
import kotlin.math.max

/**
 * Gets a spectrum for audio that is NOT played by our own player (e.g. Bluetooth music).
 *
 *  - "system": Android's Visualizer on the global output mix. Works when the head unit's
 *    Bluetooth app plays through Android's audio system; silent when BT audio is routed
 *    in hardware straight to the amplifier.
 *  - "mic": the head unit's microphone listening to the cabin. Noisy, but bass/beat comes through.
 *  - "auto": system first; if it stays silent while something is playing, switch to mic.
 *  - "sim"/"off": no capture (the UI animates a simulated beat for "sim").
 */
class ExternalAudioTap(private val context: Context) {
    companion object {
        private const val TAG = "ExternalAudioTap"
        private const val SILENT_SWITCH_MS = 4000L
    }

    private val main = Handler(Looper.getMainLooper())

    @Volatile var mode = "auto"
    @Volatile var status = "off"
        private set
    /** Set by the activity: is the external player currently playing? */
    @Volatile var externalPlaying = false

    @Volatile private var latest: ByteArray? = null
    @Volatile private var latestAt = 0L

    private var visualizer: Visualizer? = null
    private var vizStartedAt = 0L
    private var lastLoudAt = 0L
    private val lo = IntArray(PcmAnalyzer.BANDS)
    private val hi = IntArray(PcmAnalyzer.BANDS)
    private var mags = FloatArray(0)

    @Volatile private var micRunning = false
    private var micThread: Thread? = null
    var running = false
        private set

    fun hasMicPermission(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED

    fun latest(): ByteArray? {
        val l = latest ?: return null
        return if (System.nanoTime() / 1_000_000 - latestAt < 400) l else null
    }

    private fun publish(bands: ByteArray) {
        latest = bands
        latestAt = System.nanoTime() / 1_000_000
    }

    fun start() {
        stop()
        running = true
        when (mode) {
            "auto", "system" -> startSystem()
            "mic" -> startMic()
            else -> status = mode
        }
    }

    fun stop() {
        running = false
        visualizer?.let {
            try { it.enabled = false } catch (_: Exception) {}
            it.release()
        }
        visualizer = null
        micRunning = false
        micThread?.join(300)
        micThread = null
        latest = null
        if (status != "sim") status = "off"
    }

    // ------------------------------------------------------------------ system output mix

    private fun startSystem() {
        if (!hasMicPermission()) {
            // The Visualizer needs RECORD_AUDIO too.
            status = "system:no-permission"
            return
        }
        try {
            val v = Visualizer(0)
            v.enabled = false
            v.captureSize = Visualizer.getCaptureSizeRange()[1]
            v.scalingMode = Visualizer.SCALING_MODE_NORMALIZED
            val sr = v.samplingRate / 1000 // reported in milli-Hertz
            PcmAnalyzer.bandEdges(if (sr > 0) sr else 44100, v.captureSize, lo, hi)
            mags = FloatArray(v.captureSize / 2)
            v.setDataCaptureListener(object : Visualizer.OnDataCaptureListener {
                override fun onWaveFormDataCapture(vis: Visualizer?, waveform: ByteArray?, samplingRate: Int) {}
                override fun onFftDataCapture(vis: Visualizer?, fft: ByteArray?, samplingRate: Int) {
                    if (fft != null) onSystemFft(fft)
                }
            }, Visualizer.getMaxCaptureRate(), false, true)
            v.enabled = true
            visualizer = v
            vizStartedAt = now()
            lastLoudAt = 0
            status = "system:waiting"
        } catch (e: Exception) {
            Log.w(TAG, "Global Visualizer unavailable", e)
            status = "system:unavailable"
            if (mode == "auto") startMic()
        }
    }

    private fun onSystemFft(fft: ByteArray) {
        val n = fft.size
        var peak = 0f
        // Layout: [0]=DC, [1]=Nyquist, then (re, im) pairs for bins 1..n/2-1. Values are 8-bit.
        for (k in 1 until n / 2) {
            val m = hypot(fft[2 * k].toFloat(), fft[2 * k + 1].toFloat()) / 128f
            mags[k] = m
            if (m > peak) peak = m
        }
        val t = now()
        if (peak > 0.02f) {
            lastLoudAt = t
            status = "system:ok"
            val out = ByteArray(PcmAnalyzer.BANDS)
            PcmAnalyzer.bandsFromMagnitudes(mags, lo, hi, out)
            publish(out)
        } else if (externalPlaying && t - max(lastLoudAt, vizStartedAt) > SILENT_SWITCH_MS) {
            status = "system:silent"
            // Bluetooth audio probably bypasses Android here. Fall back to the microphone.
            if (mode == "auto" && hasMicPermission()) main.post {
                if (running && mode == "auto" && visualizer != null) {
                    visualizer?.release()
                    visualizer = null
                    startMic()
                }
            }
        }
    }

    // ------------------------------------------------------------------ microphone

    @SuppressLint("MissingPermission")
    private fun startMic() {
        if (!hasMicPermission()) {
            status = "mic:no-permission"
            return
        }
        val rate = 44100
        val minBuf = AudioRecord.getMinBufferSize(rate, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        if (minBuf <= 0) {
            status = "mic:unavailable"
            return
        }
        val rec = try {
            // VOICE_RECOGNITION skips most call-style noise suppression, which would eat the music.
            AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT, max(minBuf, 4096) * 2)
        } catch (e: Exception) {
            null
        }
        if (rec == null || rec.state != AudioRecord.STATE_INITIALIZED) {
            rec?.release()
            status = "mic:unavailable"
            return
        }
        val pcm = PcmAnalyzer { publish(it) }
        pcm.configure(rate)
        micRunning = true
        status = "mic:ok"
        micThread = Thread({
            val buf = ShortArray(1024)
            try {
                rec.startRecording()
                while (micRunning) {
                    val n = rec.read(buf, 0, buf.size)
                    if (n <= 0) break
                    for (i in 0 until n) pcm.push(buf[i] / 32768f)
                }
            } catch (e: Exception) {
                Log.w(TAG, "Mic capture stopped", e)
                status = "mic:unavailable"
            } finally {
                try { rec.stop() } catch (_: Exception) {}
                rec.release()
            }
        }, "pulse-mic").apply { start() }
    }

    private fun now() = System.nanoTime() / 1_000_000
}
