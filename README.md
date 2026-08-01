# Audio Format and Browser Compatibility Benchmark

[![Run benchmark](https://github.com/yazanbaker94/audio-format-browser-benchmark/actions/workflows/benchmark.yml/badge.svg)](https://github.com/yazanbaker94/audio-format-browser-benchmark/actions/workflows/benchmark.yml)

A reproducible benchmark of file size, effective bitrate, encoding time, and real browser-engine fixture loading for WAV, FLAC, MP3, AAC, Ogg Vorbis, and Opus.

**[Explore the interactive benchmark](https://audiofetcher.com/research/audio-format-browser-benchmark/?utm_source=github&utm_medium=referral&utm_campaign=audio_format_benchmark_2026)**

## What was measured

- One deterministic 60-second, 48 kHz, stereo, 16-bit PCM fixture.
- 13 output variants encoded three times each with FFmpeg.
- Actual output bytes, effective bitrate, and median wall-clock encoding time.
- Real `loadedmetadata` events in Playwright Chromium, Firefox, and WebKit.

The committed August 1, 2026 run produced 39 browser-engine checks. Chromium and Firefox loaded all 13 generated files. The tested WebKit build loaded WAV, MP3, and AAC; FLAC timed out, while the generated Vorbis and Opus files returned media errors.

These results describe specific Playwright engine builds on one Windows host. They are not a guarantee for branded Safari, Chrome, Firefox, mobile devices, older versions, or operating-system codec configurations.

## Results

- [`data/results.json`](data/results.json): complete environment, methodology, measurements, and browser outcomes.
- [`data/results.csv`](data/results.csv): compact table for analysis and charting.

The smallest file in this fixture was Opus 64 kbps at 570,964 bytes. FLAC reduced the PCM WAV fixture from 11,520,078 to 6,495,609 bytes without lossy compression. File size alone is not an audio-quality score.

## Reproduce it

Requirements:

- Node.js 20 or later.
- FFmpeg and FFprobe available on `PATH`.
- An FFmpeg build with MP3, Vorbis, Opus, AAC, FLAC, and PCM encoders.

```bash
npm install
npx playwright install chromium firefox webkit
npm run benchmark
```

The command recreates `.tmp/`, generates the source fixture and all encoded files, runs the browser checks, and replaces both files under `data/`.

Encoding time is hardware-dependent. Browser support may differ by host platform. When publishing a rerun, include the generated environment and browser versions rather than combining results from different machines.

## Method

1. FFmpeg creates the deterministic synthetic fixture from fixed tones and low-level seeded noise.
2. Each variant is encoded three times using the parameters in [`benchmark.mjs`](benchmark.mjs).
3. FFprobe records codec metadata; the runner records output bytes and median elapsed time.
4. A temporary local HTTP server serves the real generated files.
5. Each Playwright engine must receive `loadedmetadata` and report a duration within one second of the expected duration.

The synthetic fixture favors repeatability over realism. It does not represent every voice recording, music master, silence pattern, encoder implementation, or perceptual-quality outcome.

## Citation

Use the metadata in [`CITATION.cff`](CITATION.cff), and include the benchmark date and tested browser-engine versions. The code is MIT licensed. The committed data is available under CC BY 4.0.

## About

This benchmark is maintained by [AudioFetcher](https://audiofetcher.com/?utm_source=github&utm_medium=referral&utm_campaign=audio_format_benchmark_2026), a collection of browser-local audio tools.
