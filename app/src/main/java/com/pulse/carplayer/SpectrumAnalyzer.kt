package com.pulse.carplayer

import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.audio.TeeAudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.max

/**
 * Taps the decoded PCM going into the AudioTrack (our own player) and turns it into bands.
 * Runs on ExoPlayer's playback thread.
 *
 * Audio is processed ahead of what the speakers play (by roughly the AudioTrack buffer
 * size), so every frame is stamped with a "due" time = now + [latencyMs] and handed out
 * only once that time arrives. [latencyMs] is user-tunable from the settings panel.
 */
@UnstableApi
object SpectrumAnalyzer : TeeAudioProcessor.AudioBufferSink {
    @Volatile
    var latencyMs: Long = 250

    private var channels = 2
    private var encoding = C.ENCODING_PCM_16BIT

    private class Frame(val due: Long, val data: ByteArray)

    private val queue = ArrayDeque<Frame>()
    private val lock = Any()
    private var last: ByteArray? = null
    private var lastAt = 0L

    private val pcm = PcmAnalyzer { bands ->
        val due = System.nanoTime() / 1_000_000 + latencyMs
        synchronized(lock) {
            queue.addLast(Frame(due, bands))
            while (queue.size > 160) queue.removeFirst()
        }
    }

    override fun flush(sampleRateHz: Int, channelCount: Int, encoding: Int) {
        this.channels = max(1, channelCount)
        this.encoding = encoding
        pcm.configure(sampleRateHz)
        pcm.reset()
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
                    pcm.push(sum / channels)
                }
            }
            C.ENCODING_PCM_FLOAT -> {
                val frameBytes = 4 * channels
                while (b.remaining() >= frameBytes) {
                    var sum = 0f
                    for (c in 0 until channels) sum += b.float
                    pcm.push(sum / channels)
                }
            }
            else -> Unit // Uncommon encodings: no visualization, playback unaffected.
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
}
