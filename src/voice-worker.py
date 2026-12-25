#!/usr/bin/env python3
"""
ClipForge Voice AI Worker (Fish Audio Style)
Modes:
  1. tts      -- Neural multilingual TTS with exact WordBoundary timestamps via edge_tts
  2. profile  -- Acoustic voice clone profiler (F0 pitch, gender, 6-band spectral timbre) via numpy/scipy
  3. fish_api -- Optional native Fish Audio S1 zero-shot API synthesis when user supplies an API key
"""

import asyncio
import base64
import json
import os
import sys
import wave
import numpy as np


async def run_edge_tts(payload):
    import edge_tts

    text = str(payload.get("text", "")).strip()
    voice = str(payload.get("voice", "pt-BR-FranciscaNeural"))
    rate = str(payload.get("rate", "+0%"))
    pitch = str(payload.get("pitch", "+0Hz"))
    volume = str(payload.get("volume", "+0%"))
    out_path = str(payload["outPath"])

    comm = edge_tts.Communicate(
        text=text,
        voice=voice,
        rate=rate,
        pitch=pitch,
        volume=volume,
        boundary="WordBoundary",
    )

    words = []
    with open(out_path, "wb") as f:
        async for chunk in comm.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                f.write(chunk["data"])
            elif ctype == "WordBoundary":
                w_text = str(chunk.get("text", "")).strip()
                if not w_text:
                    continue
                start_s = float(chunk.get("offset", 0)) / 1e7
                dur_s = float(chunk.get("duration", 0)) / 1e7
                words.append({
                    "word": w_text,
                    "start": round(start_s, 3),
                    "end": round(max(start_s + 0.06, start_s + dur_s), 3),
                })

    return {"ok": True, "outPath": out_path, "words": words}


def run_voice_profile(payload):
    wav_path = str(payload["wavPath"])
    with wave.open(wav_path, "rb") as wf:
        sr = wf.getframerate()
        n_frames = wf.getnframes()
        raw = wf.readframes(n_frames)
        channels = wf.getnchannels()

    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if channels > 1:
        samples = samples.reshape(-1, channels).mean(axis=1)

    if len(samples) < sr // 4:
        return {"ok": False, "error": "Amostra de voz muito curta (mínimo 0.5s)."}

    # Frame-level autocorrelation F0 estimator (75 Hz - 340 Hz human vocal pitch range)
    win_len = int(sr * 0.04)
    hop = int(sr * 0.02)
    min_lag = max(1, int(sr / 340))
    max_lag = min(win_len - 2, int(sr / 75))
    rms_all = np.sqrt(np.mean(samples ** 2)) + 1e-6

    f0_vals = []
    voiced_frames = 0
    total_frames = 0
    window = np.hanning(win_len)

    for start in range(0, len(samples) - win_len, hop):
        total_frames += 1
        frame = samples[start:start + win_len]
        rms = float(np.sqrt(np.mean(frame ** 2)))
        if rms < rms_all * 0.35:
            continue
        voiced_frames += 1
        f_win = (frame - np.mean(frame)) * window
        ac = np.correlate(f_win, f_win, mode="full")[win_len - 1:]
        if ac[0] <= 1e-8:
            continue
        ac = ac / ac[0]
        seg = ac[min_lag:max_lag]
        if len(seg) < 4:
            continue
        peak_idx = int(np.argmax(seg))
        if seg[peak_idx] >= 0.32:
            lag = min_lag + peak_idx
            f0 = sr / float(lag)
            if 75.0 <= f0 <= 340.0:
                f0_vals.append(f0)

    median_f0 = float(np.median(f0_vals)) if len(f0_vals) >= 3 else 165.0
    gender = "female" if median_f0 >= 162.0 else "male"

    # Compute 6-band spectral timbre fingerprint relative to speech average
    n_fft = 2048
    spec_acc = np.zeros(n_fft // 2 + 1, dtype=np.float64)
    spec_cnt = 0
    fft_win = np.hanning(n_fft)
    for start in range(0, len(samples) - n_fft, n_fft // 2):
        fr = samples[start:start + n_fft]
        if float(np.sqrt(np.mean(fr ** 2))) < rms_all * 0.30:
            continue
        mag = np.abs(np.fft.rfft(fr * fft_win))
        spec_acc += mag
        spec_cnt += 1

    if spec_cnt == 0:
        spec_acc = np.abs(np.fft.rfft(samples[:n_fft] * fft_win)) if len(samples) >= n_fft else np.ones(n_fft // 2 + 1)
    else:
        spec_acc /= spec_cnt

    freqs = np.fft.rfftfreq(n_fft, d=1.0 / sr)
    centroid = float(np.sum(freqs * spec_acc) / (np.sum(spec_acc) + 1e-8))

    band_defs = [
        (130, 80, 210),
        (320, 210, 520),
        (850, 520, 1400),
        (2100, 1400, 3100),
        (4200, 3100, 5800),
        (7200, 5800, 7900),
    ]
    band_energies = []
    for _cf, lo, hi in band_defs:
        mask = (freqs >= lo) & (freqs < hi)
        val = float(np.mean(spec_acc[mask])) if np.any(mask) else 1e-4
        band_energies.append(20.0 * np.log10(val + 1e-6))

    mean_db = float(np.mean(band_energies))
    # Gentle bounded timbre delta (-4.5 dB to +4.5 dB) for natural acoustic matching
    bands_eq = []
    for (cf, _lo, _hi), db in zip(band_defs, band_energies):
        gain = float(np.clip((db - mean_db) * 0.28, -4.5, 4.5))
        bands_eq.append({"freq": cf, "gainDb": round(gain, 2)})

    # Estimate warmth / brightness tag
    timbre_label = (
        "Grave e Aveludado" if median_f0 < 125
        else "Firme e Encorpado" if median_f0 < 162
        else "Natural e Caloroso" if median_f0 < 205
        else "Brilhante e Expressivo"
    )
    voiced_ratio = float(voiced_frames / max(1, total_frames))

    return {
        "ok": True,
        "durationSec": round(len(samples) / float(sr), 2),
        "f0Hz": round(median_f0, 1),
        "gender": gender,
        "centroidHz": round(centroid, 1),
        "voicedRatio": round(voiced_ratio, 2),
        "timbreLabel": timbre_label,
        "bandsEq": bands_eq,
    }


def run_fish_api(payload):
    import requests

    api_key = str(payload.get("apiKey", "")).strip()
    if not api_key:
        return {"ok": False, "error": "Chave Fish Audio API ausente."}

    text = str(payload.get("text", "")).strip()
    out_path = str(payload["outPath"])
    reference_id = payload.get("referenceId")
    ref_audio_path = payload.get("refAudioPath")
    ref_text = str(payload.get("refText", "")).strip()

    body = {
        "text": text,
        "format": "mp3",
        "mp3_bitrate": 192,
        "normalize": True,
        "latency": "normal",
    }
    if reference_id:
        body["reference_id"] = str(reference_id)
    elif ref_audio_path and os.path.exists(ref_audio_path):
        with open(ref_audio_path, "rb") as rf:
            audio_b64 = base64.b64encode(rf.read()).decode("ascii")
        body["references"] = [{"audio": audio_b64, "text": ref_text or "Amostra de voz de referência."}]

    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
        "model": "s1",
    }
    resp = requests.post("https://api.fish.audio/v1/tts", headers=headers, json=body, timeout=45)
    if resp.status_code >= 400:
        return {"ok": False, "error": f"Fish Audio API ({resp.status_code}): {resp.text[:240]}"}

    with open(out_path, "wb") as f:
        f.write(resp.content)
    return {"ok": True, "outPath": out_path, "words": []}


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "error": "Payload ausente."}))
        sys.exit(1)
    payload_path = sys.argv[1]
    with open(payload_path, "r", encoding="utf-8") as f:
        payload = json.load(f)

    mode = payload.get("mode", "tts")
    try:
        if mode == "tts":
            res = asyncio.run(run_edge_tts(payload))
        elif mode == "profile":
            res = run_voice_profile(payload)
        elif mode == "fish_api":
            res = run_fish_api(payload)
        else:
            res = {"ok": False, "error": f"Modo desconhecido: {mode}"}
    except Exception as exc:
        res = {"ok": False, "error": str(exc)}

    print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
