/*
 * Turns raw 64-band spectra into smooth, auto-gained values that themes can use directly:
 *   bands[64] 0..1, bass / mid / treble / level 0..1, beat (1 on a kick, decays to 0),
 *   time (seconds), travel (time that runs faster when music is loud).
 */
(function () {
  'use strict';
  var N = 64;

  function AudioFeatures() {
    this.raw = new Float32Array(N);
    this.bands = new Float32Array(N);
    this.peaks = new Float32Array(N);
    this.bass = 0; this.mid = 0; this.treble = 0; this.level = 0;
    this.beat = 0; this.active = false;
    this.time = 0; this.travel = 0;
    this._gain = 0.6;
    this._bassAvg = 0;
    this._sinceBeat = 1;
  }

  AudioFeatures.prototype.update = function (has, dt) {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    this.active = has;
    var raw = this.raw;
    if (!has) for (var z = 0; z < N; z++) raw[z] = 0;

    // Auto-gain: track the loudest band, slowly relax, so quiet and loud tracks both fill the screen.
    var mx = 0;
    for (var i = 0; i < N; i++) if (raw[i] > mx) mx = raw[i];
    this._gain = Math.max(mx, this._gain * Math.exp(-dt * 0.35), 0.35);
    var floor = 0.12, span = Math.max(0.15, this._gain - floor);

    var attack = 1 - Math.exp(-dt * 30), release = 1 - Math.exp(-dt * 7);
    for (var k = 0; k < N; k++) {
      var v = Math.max(0, Math.min(1, (raw[k] - floor) / span));
      v = v * v * (3 - 2 * v); // smoothstep: crisper contrast
      var cur = this.bands[k];
      cur += (v - cur) * (v > cur ? attack : release);
      this.bands[k] = cur;
      this.peaks[k] = Math.max(cur, this.peaks[k] - dt * 0.6);
    }

    this.bass = avg(this.bands, 0, 14);
    this.mid = avg(this.bands, 14, 40);
    this.treble = avg(this.bands, 40, 64);
    this.level = this.bass * 0.45 + this.mid * 0.35 + this.treble * 0.2;

    // Beat: bass jumps clearly above its recent average.
    this._sinceBeat += dt;
    this._bassAvg += (this.bass - this._bassAvg) * (1 - Math.exp(-dt * 1.5));
    if (has && this.bass > 0.25 && this.bass > this._bassAvg * 1.25 + 0.04 && this._sinceBeat > 0.28) {
      this.beat = 1;
      this._sinceBeat = 0;
    } else {
      this.beat *= Math.exp(-dt * 5);
    }

    this.travel += dt * (0.25 + this.level * 1.6);
  };

  /** Band value by normalised position 0..1 (linear interpolation). */
  AudioFeatures.prototype.at = function (t) {
    var x = Math.max(0, Math.min(1, t)) * (N - 1), i = Math.floor(x), f = x - i;
    return i >= N - 1 ? this.bands[N - 1] : this.bands[i] * (1 - f) + this.bands[i + 1] * f;
  };

  function avg(a, s, e) {
    var sum = 0;
    for (var i = s; i < e; i++) sum += a[i];
    return sum / (e - s);
  }

  window.AudioFeatures = AudioFeatures;
})();
