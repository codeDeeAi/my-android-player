# Pulse Player

A music player for Android head units with 3D music visualizers (Three.js).
It works on Android 6 through 14, including Android 12 units, and the layout is
built for landscape car screens (1024×600, 1280×720, 800×480).

## How it works

```
USB / SD / internal music
        │  MediaStore + optional folder picker
        ▼
PlaybackService (ExoPlayer + MediaSession)  ← steering-wheel buttons, head-unit widgets
        │  decoded PCM, tapped before the speakers
        ▼
SpectrumAnalyzer (FFT → 64 log bands, delayed to match what you hear)
        │  JS bridge
        ▼
WebView UI: player controls + Three.js visualizer themes
```

- Playback runs in a foreground service, so music keeps playing while you use maps.
- The visualizer gets the real audio from inside the app, so it doesn't need the
  microphone permission or system-wide visualizer support from the head unit.
- When the unit is switched on, it resumes the last song from where it stopped
  (you can turn this off in Settings).
- It rescans automatically when a USB stick or SD card is indexed.

## Visualizer themes

| Theme | What it looks like |
|---|---|
| Neon Ring | Brushed-metal bars with glowing tips around a chrome core, on a mirror floor |
| Liquid Chrome | A mirror-finish blob in a lit studio that ripples with the music, with orbiting light rings |
| Equalizer City | A neon skyline where every row of towers is a moment of the song, reflected in a glossy street |
| Aurora Lake | Northern lights that dance to the spectrum over a still, reflective lake |
| Retro Highway | Wireframe mountains built from the spectrum, flowing toward you under a striped sun |
| Hyper Tunnel | A winding tunnel of rings, each ring holding the spectrum from the moment it appeared |
| Particle Nebula | A sphere of up to 16k glowing particles, each latitude driven by a frequency band |

There are also seven colour palettes: Neon, Sunset, Aurora, Ember, Ice, Acid and Mono.
Pick a theme in the 🎨 panel, or swipe left or right on the visuals.

### Rendering

The visuals use a showroom-style pipeline built only from the three.js core (no add-ons):

- **HDR rendering + bloom:** bright parts glow realistically. The bloom is a
  5-level dual-filter blur, followed by ACES filmic tone mapping, a vignette and
  light film grain.
- **Studio reflections:** a procedural light box (strip lights and coloured soft
  boxes) is pre-filtered with `PMREMGenerator`, so chrome and metal pick up
  real reflections.
- **Mirror floors:** a planar reflection is rendered at reduced resolution, then
  softened and faded into the distance.
- **Contact shadows:** soft shadows ground objects that float above the floor.

Graphics quality scales the cost of all this:

| Quality | Post-processing | Mirror floors | MSAA | Frame rate |
|---|---|---|---|---|
| **Low** | none, tone mapping only | off | off | capped at 30 fps |
| **Medium** | bloom at half resolution | 35% resolution | off | 60 fps |
| **High** | bloom at half resolution, plus colour fringe | 60% resolution | 4× | 60 fps |

Start with **Medium** on a head unit and drop to **Low** if it stutters.

To add a theme, create `app/src/main/assets/js/themes/<name>.js` that calls
`PulseThemes.register({ id, name, description, create(ctx) })`, then add a
`<script>` tag for it in `index.html`. `ctx` provides `env` (studio reflections),
`addMirror(opts)` and `contactShadow(radius)`. Use the existing themes as templates.

## Build

Requirements: JDK 17 and the Android SDK (platform 34).

```bash
./gradlew assembleRelease     # → app/build/outputs/apk/release/app-release.apk
```

The release APK is signed with the debug key so you can side-load it directly.

## Download on an Android phone or head unit

Every release has a ready-to-install APK attached:

1. On the phone, open the latest release in Chrome:
   https://github.com/codeDeeAi/my-android-player/releases/latest
2. Tap **app-release.apk** under *Assets* to download it.
3. Open the download. When Android blocks it, tap **Settings** → turn on
   **Allow from this source** for Chrome → go back → **Install**.
4. If Play Protect warns "unknown developer", tap **More details → Install anyway**.
   It warns because the app is signed with a debug key and isn't from the Play Store.

## Install on the head unit

1. Download the APK as above and copy it to a USB stick (or download it on the
   head unit's own browser), then open it with the head unit's file manager.
   Allow "install unknown apps" if the unit asks.
   - Or, if the unit has ADB over Wi-Fi or USB: `adb install -r app-release.apk`
2. Open **Pulse Player** and allow access to music.
3. If your songs don't show up, open Settings → **Add music folder** and choose the
   USB drive. Some units don't index USB drives with the media scanner.
4. If the unit lets you choose a default music app, choose Pulse Player so the
   steering-wheel buttons control it.

## Preview in a desktop browser

You can try the visualizers on your computer without a phone:

```bash
cd app/src/main/assets && python3 -m http.server 8000
# open http://localhost:8000/?demo            → synthetic beat, no music needed
# open http://localhost:8000/                 → load MP3s with the Library button
# open http://localhost:8000/?demo&theme=terrain&palette=sunset
```

Keys: space = play/pause, ←/→ = previous/next, `t` = next theme.

## Tuning on the car

- **Graphics quality → Low** if the animation stutters. This lowers the resolution,
  uses fewer particles and caps the frame rate at 30 fps.
- **Visual sync** if the visuals react before you hear the beat. Head units buffer
  audio differently, so move the slider until the kick drum lines up.
- **Show frame rate** to check performance.

## Known limits

- Bluetooth audio from your phone isn't visualized. On most head units the BT chip
  sends audio straight to the amplifier, so Android apps never see it.
- Album art comes from tags embedded in the file (ID3 APIC). Separate `folder.jpg`
  files aren't used yet.
