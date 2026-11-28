package com.pulse.carplayer

import kotlin.math.PI
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Mono PCM → 64 log-spaced bands (35 Hz – 16 kHz) as bytes 0..255.
 * Shared by the in-app player tap, the microphone input and the system Visualizer path.
 */
class PcmAnalyzer(private val onBands: (ByteArray) -> Unit) {
    companion object {
        const val BANDS = 64
        const val FFT_SIZE = 2048
        private const val HOP = 1024
        private const val MIN_FREQ = 35.0
        private const val MAX_FREQ = 16000.0
        private const val DB_FLOOR = -72.0
        private const val DB_RANGE = 62.0

        /** Fills [lo]/[hi] with the FFT bin range of each band. */
        fun bandEdges(sampleRate: Int, fftSize: Int, lo: IntArray, hi: IntArray) {
            val binHz = sampleRate.toDouble() / fftSize
            val top = min(MAX_FREQ, sampleRate / 2.0 - binHz)
            val ratio = ln(top / MIN_FREQ)
            val maxBin = fftSize / 2 - 1
            for (k in 0 until BANDS) {
                val f0 = MIN_FREQ * Math.E.pow(ratio * k / BANDS)
                val f1 = MIN_FREQ * Math.E.pow(ratio * (k + 1) / BANDS)
                val l = floor(f0 / binHz).toInt().coerceIn(1, maxBin)
                lo[k] = l
                hi[k] = (ceil(f1 / binHz).toInt() - 1).coerceIn(l, maxBin)
            }
        }

        /** Peak magnitude per band (magnitudes normalised so a full-scale sine ≈ 1) → bytes. */
        fun bandsFromMagnitudes(mag: FloatArray, lo: IntArray, hi: IntArray, out: ByteArray) {
            for (k in 0 until BANDS) {
                var peak = 0f
                for (bin in lo[k]..hi[k]) if (bin < mag.size && mag[bin] > peak) peak = mag[bin]
                val db = 20 * log10(peak + 1e-9f)
                val v = ((db - DB_FLOOR) / DB_RANGE).coerceIn(0.0, 1.0)
                out[k] = (v * 255).toInt().toByte()
            }
        }

        /** In-place iterative radix-2 FFT. */
        fun fft(x: FloatArray, y: FloatArray) {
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

    private val ring = FloatArray(FFT_SIZE)
    private var ringPos = 0
    private var sinceLast = 0
    private val re = FloatArray(FFT_SIZE)
    private val im = FloatArray(FFT_SIZE)
    private val mag = FloatArray(FFT_SIZE / 2)
    private val window = FloatArray(FFT_SIZE) { i -> (0.5 * (1 - cos(2 * PI * i / (FFT_SIZE - 1)))).toFloat() }
    private val lo = IntArray(BANDS)
    private val hi = IntArray(BANDS)

    init {
        configure(44100)
    }

    fun configure(sampleRate: Int) {
        bandEdges(if (sampleRate > 0) sampleRate else 44100, FFT_SIZE, lo, hi)
    }

    fun reset() {
        ring.fill(0f)
        ringPos = 0
        sinceLast = 0
    }

    fun push(s: Float) {
        ring[ringPos] = s
        ringPos = (ringPos + 1) % FFT_SIZE
        if (++sinceLast >= HOP) {
            sinceLast = 0
            analyze()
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
        for (b in mag.indices) mag[b] = sqrt(re[b] * re[b] + im[b] * im[b]) / norm
        val out = ByteArray(BANDS)
        bandsFromMagnitudes(mag, lo, hi, out)
        onBands(out)
    }
}
