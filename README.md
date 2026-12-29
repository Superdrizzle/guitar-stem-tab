# 🎸 Guitar Stem Tab

![Guitar Stem Tab](docs/branding/banner.jpg)

**Drop a song. Get the guitar tab.**

Android APK that takes an audio file or a website address, demuxes (separates) the audio by instrument, extracts the guitar part as MIDI, transcribes it as accurately as possible into guitar tablature, and uploads the transcript to this repo's database of accurate tabs.

## ⬇️ Download

Grab the latest APK from [Releases](https://github.com/Superdrizzle/guitar-stem-tab/releases) — or update in-app.

## ✨ How it works

1. **Input** — MP3, FLAC, WAV, OGG, M4A file, or paste a website address (direct audio link / page with audio)
2. **Demux** — source separation splits the mix into stems: guitar, bass, drums, vocals, other
3. **Guitar MIDI** — pitch/onset transcription of the guitar stem → standard `.mid` file
4. **Tab transcription** — MIDI notes mapped to guitar strings/frets (standard + alternate tunings, capo support), quantized to the beat grid, with bends/slides/hammer-ons/pull-offs where detected
5. **Upload** — finished tab + MIDI + metadata (song, artist, tuning, tempo, accuracy notes) committed to [`tabs/`](tabs/) in this repo — a growing database of accurate tabs

## 🎯 Accuracy

- Separation-first pipeline: transcribing an isolated guitar stem beats transcribing a full mix
- Confidence scores per note; low-confidence passages flagged in the tab for human review
- Human-correctable: edit the tab in-app before uploading; corrections improve the database
- Every tab in `tabs/` records its source, model versions, tuning and known weak spots

## 🗂️ Tab database

[`tabs/`](tabs/) — one folder per song: `tab.txt` (ASCII tab), `guitar.mid`, `meta.json`.
Index: [`tabs/INDEX.md`](tabs/INDEX.md)

## 🛠️ Tech

- Android (Kotlin/WebView shell, on-device where possible, server-assisted separation for heavy models)
- Stem separation: Demucs-class models
- Audio-to-MIDI: Basic Pitch / MT3-class transcription
- In-app updates via GitHub Releases

## ☕ Support

[buymeacoffee.com/Superdrizzle](https://buymeacoffee.com/Superdrizzle)

Sister apps: [Guitar Tuner](https://github.com/Superdrizzle/guitar-tuner) · [Ares Atlas](https://github.com/Superdrizzle/ares-atlas) · [Luna Atlas](https://github.com/Superdrizzle/luna-atlas) · [Mercury Atlas](https://github.com/Superdrizzle/mercury-atlas)

## License

MIT — see [LICENSE](LICENSE). Only transcribe/upload material you have the rights to share.
