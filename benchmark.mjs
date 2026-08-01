import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, firefox, webkit } from "playwright";

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, ".tmp", "audio-format-browser-benchmark");
const outputPath = resolve(here, "data", "results.json");
const csvPath = resolve(here, "data", "results.csv");
const durationSeconds = 60;
const sampleRate = 48_000;
const channels = 2;
const repeats = 3;

const variants = [
  variant("wav-pcm", "WAV PCM", "wav", "audio/wav", "Lossless", null, ["-c:a", "pcm_s16le"]),
  variant("flac", "FLAC", "flac", "audio/flac", "Lossless", null, ["-c:a", "flac", "-compression_level", "8"]),
  variant("mp3-128", "MP3 128 kbps", "mp3", "audio/mpeg", "Lossy", 128, ["-c:a", "libmp3lame", "-b:a", "128k"]),
  variant("mp3-192", "MP3 192 kbps", "mp3", "audio/mpeg", "Lossy", 192, ["-c:a", "libmp3lame", "-b:a", "192k"]),
  variant("mp3-320", "MP3 320 kbps", "mp3", "audio/mpeg", "Lossy", 320, ["-c:a", "libmp3lame", "-b:a", "320k"]),
  variant("aac-128", "AAC 128 kbps", "m4a", "audio/mp4; codecs=mp4a.40.2", "Lossy", 128, ["-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"]),
  variant("aac-192", "AAC 192 kbps", "m4a", "audio/mp4; codecs=mp4a.40.2", "Lossy", 192, ["-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"]),
  variant("aac-256", "AAC 256 kbps", "m4a", "audio/mp4; codecs=mp4a.40.2", "Lossy", 256, ["-c:a", "aac", "-b:a", "256k", "-movflags", "+faststart"]),
  variant("vorbis-128", "Ogg Vorbis 128 kbps", "ogg", "audio/ogg; codecs=vorbis", "Lossy", 128, ["-c:a", "libvorbis", "-b:a", "128k"]),
  variant("vorbis-192", "Ogg Vorbis 192 kbps", "ogg", "audio/ogg; codecs=vorbis", "Lossy", 192, ["-c:a", "libvorbis", "-b:a", "192k"]),
  variant("opus-64", "Opus 64 kbps", "opus", "audio/ogg; codecs=opus", "Lossy", 64, ["-c:a", "libopus", "-b:a", "64k", "-vbr", "on"]),
  variant("opus-96", "Opus 96 kbps", "opus", "audio/ogg; codecs=opus", "Lossy", 96, ["-c:a", "libopus", "-b:a", "96k", "-vbr", "on"]),
  variant("opus-128", "Opus 128 kbps", "opus", "audio/ogg; codecs=opus", "Lossy", 128, ["-c:a", "libopus", "-b:a", "128k", "-vbr", "on"]),
];

await rm(fixtureDir, { recursive: true, force: true });
await mkdir(fixtureDir, { recursive: true });

const masterPath = resolve(fixtureDir, "master.wav");
await run("ffmpeg", [
  "-y", "-hide_banner", "-loglevel", "error",
  "-f", "lavfi",
  "-i", `aevalsrc=0.26*sin(2*PI*(190+35*sin(2*PI*0.19*t))*t)+0.18*sin(2*PI*440*t)+0.07*sin(2*PI*1760*t)+0.025*random(20260801):s=${sampleRate}:d=${durationSeconds}`,
  "-af", "pan=stereo|c0=c0|c1=0.91*c0,afade=t=in:d=0.25,afade=t=out:st=59.75:d=0.25",
  "-c:a", "pcm_s16le",
  masterPath,
]);

const ffmpegVersion = (await capture("ffmpeg", ["-version"])).split(/\r?\n/)[0].trim();
const results = [];
for (const item of variants) {
  const times = [];
  let finalPath = "";
  for (let iteration = 0; iteration < repeats; iteration += 1) {
    finalPath = resolve(fixtureDir, `${item.id}-${iteration}.${item.extension}`);
    const started = performance.now();
    await run("ffmpeg", [
      "-y", "-hide_banner", "-loglevel", "error",
      "-i", masterPath,
      "-map_metadata", "-1",
      ...item.ffmpegArgs,
      finalPath,
    ]);
    times.push(performance.now() - started);
  }

  const probe = JSON.parse(await capture("ffprobe", [
    "-v", "error",
    "-show_entries", "format=duration,size,bit_rate:stream=codec_name,sample_rate,channels,bits_per_sample",
    "-of", "json",
    finalPath,
  ]));
  const file = await stat(finalPath);
  results.push({
    id: item.id,
    label: item.label,
    family: item.label.split(" ")[0],
    compression: item.compression,
    extension: item.extension,
    mimeType: item.mimeType,
    targetKbps: item.targetKbps,
    actualBytes: file.size,
    actualKbps: round(file.size * 8 / durationSeconds / 1000, 1),
    percentOfWav: 0,
    medianEncodeMs: round(median(times), 1),
    codec: probe.streams?.[0]?.codec_name || "unknown",
    sampleRate: Number(probe.streams?.[0]?.sample_rate || sampleRate),
    channels: Number(probe.streams?.[0]?.channels || channels),
    fixtureFile: finalPath,
  });
}

const wavBytes = results.find((item) => item.id === "wav-pcm").actualBytes;
for (const item of results) item.percentOfWav = round(item.actualBytes / wavBytes * 100, 1);

const browserTests = await testBrowsers(results, fixtureDir);
const publicResults = results.map(({ fixtureFile, ...item }) => item);
const report = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  benchmarkDate: new Date().toISOString().slice(0, 10),
  title: "Audio format size and browser compatibility benchmark",
  fixture: {
    description: "Deterministic synthetic multi-tone and low-level noise fixture generated by FFmpeg. It is designed for repeatability, not to represent every voice or music recording.",
    durationSeconds,
    sampleRate,
    channels,
    bitDepth: 16,
  },
  environment: {
    ffmpeg: ffmpegVersion,
    platform: `${os.platform()} ${os.arch()}`,
    cpu: os.cpus()[0]?.model || "unknown",
    encodeRepeats: repeats,
  },
  methodology: [
    "Generate one deterministic 60-second, 48 kHz, stereo, 16-bit PCM source fixture.",
    "Encode every variant three times with the listed FFmpeg codec and target bitrate.",
    "Measure final bytes, effective bitrate, and the median wall-clock encode time on one test host.",
    "Serve each produced file to current Playwright Chromium, Firefox, and WebKit engines and require loaded metadata from the real file.",
    "Treat browser results as a dated engine test, not a promise for every operating system, device, or vendor build.",
  ],
  results: publicResults,
  browsers: browserTests,
};

await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
await writeFile(csvPath, renderCsv(report), "utf8");
console.log(JSON.stringify({ outputPath, csvPath, variants: results.length, browsers: browserTests.map((item) => `${item.name} ${item.version}`) }, null, 2));

function variant(id, label, extension, mimeType, compression, targetKbps, ffmpegArgs) {
  return { id, label, extension, mimeType, compression, targetKbps, ffmpegArgs };
}

async function testBrowsers(items, directory) {
  const server = await startFixtureServer(directory);
  const browserTypes = [
    ["Chromium", chromium],
    ["Firefox", firefox],
    ["WebKit", webkit],
  ];
  const tested = [];
  try {
    for (const [name, browserType] of browserTypes) {
      let browser;
      try {
        browser = await browserType.launch({ headless: true });
        const page = await browser.newPage();
        await page.goto(`${server.baseUrl}/`, { waitUntil: "domcontentloaded" });
        const support = {};
        for (const item of items) {
          const filename = item.fixtureFile.slice(directory.length + 1).replaceAll("\\", "/");
          support[item.id] = await page.evaluate(async ({ url, mimeType, expectedDuration }) => {
            const audio = document.createElement("audio");
            audio.preload = "metadata";
            const canPlayType = audio.canPlayType(mimeType);
            const loaded = await new Promise((resolve) => {
              const timeout = setTimeout(() => resolve({ ok: false, reason: "timeout" }), 8_000);
              audio.addEventListener("loadedmetadata", () => {
                clearTimeout(timeout);
                resolve({
                  ok: Number.isFinite(audio.duration) && Math.abs(audio.duration - expectedDuration) < 1,
                  reason: "loadedmetadata",
                  duration: Number.isFinite(audio.duration) ? Math.round(audio.duration * 100) / 100 : null,
                });
              }, { once: true });
              audio.addEventListener("error", () => {
                clearTimeout(timeout);
                resolve({ ok: false, reason: `media-error-${audio.error?.code || "unknown"}` });
              }, { once: true });
              audio.src = url;
              audio.load();
            });
            audio.remove();
            return { canPlayType, ...loaded };
          }, {
            url: `${server.baseUrl}/${filename}`,
            mimeType: item.mimeType,
            expectedDuration: durationSeconds,
          });
        }
        tested.push({ name, version: browser.version(), support });
      } catch (error) {
        tested.push({ name, version: "not tested", error: error.message, support: {} });
      } finally {
        await browser?.close();
      }
    }
  } finally {
    await server.close();
  }
  return tested;
}

async function startFixtureServer(directory) {
  const mimeTypes = { ".wav": "audio/wav", ".flac": "audio/flac", ".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".opus": "audio/ogg" };
  const server = createServer(async (request, response) => {
    if (request.url === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end("<!doctype html><title>Audio benchmark fixture server</title>");
      return;
    }
    const filename = decodeURIComponent(request.url.slice(1)).replaceAll("/", "\\");
    const path = resolve(directory, filename);
    if (!path.startsWith(directory)) {
      response.writeHead(403).end();
      return;
    }
    try {
      const file = await stat(path);
      response.writeHead(200, {
        "Content-Type": mimeTypes[extname(path)] || "application/octet-stream",
        "Content-Length": file.size,
        "Accept-Ranges": "bytes",
      });
      createReadStream(path).pipe(response);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise((resolvePromise) => server.listen(0, "127.0.0.1", resolvePromise));
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolvePromise) => server.close(resolvePromise)),
  };
}

function run(command, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolvePromise() : reject(new Error(`${command} exited ${code}: ${stderr.trim()}`)));
  });
}

function capture(command, args) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => code === 0 ? resolvePromise(stdout) : reject(new Error(`${command} exited ${code}: ${stderr.trim()}`)));
  });
}

function median(values) {
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.floor(ordered.length / 2)];
}

function round(value, places) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function renderCsv(data) {
  const headers = ["variant", "compression", "extension", "codec", "target_kbps", "actual_bytes", "actual_kbps", "percent_of_wav", "median_encode_ms", ...data.browsers.map((browser) => `${browser.name.toLowerCase()}_${browser.version}_loaded`)];
  const rows = data.results.map((item) => [
    item.label,
    item.compression,
    item.extension,
    item.codec,
    item.targetKbps ?? "",
    item.actualBytes,
    item.actualKbps,
    item.percentOfWav,
    item.medianEncodeMs,
    ...data.browsers.map((browser) => browser.support[item.id]?.ok ? "yes" : "no"),
  ]);
  return [headers, ...rows].map((row) => row.map(csv).join(",")).join("\n") + "\n";
}

function csv(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}
