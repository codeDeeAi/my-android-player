package com.pulse.carplayer

import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Taps the decoded PCM going into the AudioTrack and turns it into [BANDS] log-spaced
 * frequency bands (0..255). Runs on ExoPlayer's playback thread.
 *
 * Audio is processed ahead of what the speakers play (by roughly the AudioTrack buffer
 * size), so every frame is stamped with a "due" time = now + [latencyMs] and handed out
 * only once that time arrives. [latencyMs] is user-tunable from the settings panel.
 */
@UnstableApi
object SpectrumAnalyzer : TeeAudioProcessor.AudioBufferSink {
    const val BANDS = 64
    private const val FFT_SIZE = 2048
    private const val HOP = 1024
    private const val MIN_FREQ = 35.0
    private const val MAX_FREQ = 16000.0
    private const val DB_FLOOR = -72.0
    private const val DB_RANGE = 62.0

    @Volatile
    var latencyMs: Long = 250

    private var sampleRate = 44100
    private var channels = 2
    private var encoding = C.ENCODING_PCM_16BIT

    private val ring = FloatArray(FFT_SIZE)
    private var ringPos = 0
    private var sinceLast = 0
    private val re = FloatArray(FFT_SIZE)
    private val im = FloatArray(FFT_SIZE)
    private val window = FloatArray(FFT_SIZE) { i ->
        (0.5 * (1 - cos(2 * PI * i / (FFT_SIZE - 1)))).toFloat()
    }
    private val bandLo = IntArray(BANDS)
    private val bandHi = IntArray(BANDS)

    private class Frame(val due: Long, val data: ByteArray)

    private val queue = ArrayDeque<Frame>()
    private val lock = Any()
    private var last: ByteArray? = null
    private var lastAt = 0L

    init {
        computeBands()
    }

    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        this.sampleRate = if (sampleRateHz > 0) sampleRateHz else 44100
        this.channels = max(1, channelCount)
        this.encoding = encoding
        computeBands()
        ring.fill(0f)
        ringPos = 0
        sinceLast = 0
        synchronized(lock) { queue.clear() }
    }

    override fun handleBuffer(buffer: ByteBuffer) {
        val b = buffer.duplicate().order(ByteOrder.LITTLE_ENDIAN)
        when (encoding) {
            C.ENCODING_PCM_16BIT -> {
                val frameBytes = 2 * channels
                while (b.remaining() >= frameBytes) {
                    var sum = 0f
                    for (c in 0 until channels) sum += b.short / 32768f
                    push(sum / channels)
                }
            }
            C.ENCODING_PCM_FLOAT -> {
                val frameBytes = 4 * channels
                while (b.remaining() >= frameBytes) {
                    var sum = 0f
                    for (c in 0 until channels) sum += b.float
                    push(sum / channels)
                }
            }
            else -> Unit // Uncommon encodings: no visualization, playback unaffected.
        }
    }

    private fun push(s: Float) {
        ring[ringPos] = s
        ringPos = (ringPos + 1) % FFT_SIZE
        if (++sinceLast >= HOP) {
            sinceLast = 0
            analyze()
        }
    }

    private fun computeBands() {
        val binHz = sampleRate.toDouble() / FFT_SIZE
        val top = min(MAX_FREQ, sampleRate / 2.0 - binHz)
        val ratio = ln(top / MIN_FREQ)
        val maxBin = FFT_SIZE / 2 - 1
        for (k in 0 until BANDS) {
            val f0 = MIN_FREQ * Math.E.pow(ratio * k / BANDS)
            val f1 = MIN_FREQ * Math.E.pow(ratio * (k + 1) / BANDS)
            val lo = floor(f0 / binHz).toInt().coerceIn(1, maxBin)
            val hi = (ceil(f1 / binHz).toInt() - 1).coerceIn(lo, maxBin)
            bandLo[k] = lo
            bandHi[k] = hi
        }
    }

    private fun analyze() {
        for (i in 0 until FFT_SIZE) {
            re[i] = ring[(ringPos + i) % FFT_SIZE] * window[i]
            im[i] = 0f
        }
        fft(re, im)
        // Hann window coherent gain is 0.5, so a full-scale sine peaks at N/4.
        val norm = FFT_SIZE / 4f
        val out = ByteArray(BANDS)
        for (k in 0 until BANDS) {
            var peak = 0f
            for (bin in bandLo[k]..bandHi[k]) {
                val m = sqrt(re[bin] * re[bin] + im[bin] * im[bin]) / norm
                if (m > peak) peak = m
            }
            val db = 20 * log10(peak + 1e-9f)
            val v = ((db - DB_FLOOR) / DB_RANGE).coerceIn(0.0, 1.0)
            out[k] = (v * 255).toInt().toByte()
        }
        val due = System.nanoTime() / 1_000_000 + latencyMs
        synchronized(lock) {
            queue.addLast(Frame(due, out))
            while (queue.size > 160) queue.removeFirst()
        }
    }

    /** Latest spectrum due for display, or null when nothing has played recently. */
    fun latest(): ByteArray? {
        val now = System.nanoTime() / 1_000_000
        synchronized(lock) {
            while (queue.isNotEmpty() && queue.first().due <= now) {
                last = queue.removeFirst().data
                lastAt = now
            }
            return if (last != null && now - lastAt < 300) last else null
        }
    }

    /** In-place iterative radix-2 FFT. */
    private fun fft(x: FloatArray, y: FloatArray) {
        val n = x.size
        var j = 0
        for (i in 1 until n) {
            var bit = n shr 1
            while (j and bit != 0) {
                j = j xor bit
                bit = bit shr 1
            }
            j = j xor bit
            if (i < j) {
                var t = x[i]; x[i] = x[j]; x[j] = t
                t = y[i]; y[i] = y[j]; y[j] = t
            }
        }
        var len = 2
        while (len <= n) {
            val ang = -2 * PI / len
            val wr = cos(ang).toFloat()
            val wi = sin(ang).toFloat()
            var i = 0
            while (i < n) {
                var cr = 1f
                var ci = 0f
                for (k in 0 until len / 2) {
                    val a = i + k
                    val b = a + len / 2
                    val tr = x[b] * cr - y[b] * ci
                    val ti = x[b] * ci + y[b] * cr
                    x[b] = x[a] - tr; y[b] = y[a] - ti
                    x[a] += tr; y[a] += ti
                    val nr = cr * wr - ci * wi
                    ci = cr * wi + ci * wr
                    cr = nr
                }
                i += len
            }
            len = len shl 1
        }
    }
}
