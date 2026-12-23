/**
 * Real-time Radix-2 Cooley-Tukey FFT Spectrum Analyzer with Hann windowing,
 * Betaflight-style Peak-Hold Envelope, Top-3 Harmonic Markers, and Auto Notch Filter Advisor.
 */
export interface SpectralPeak {
  bin: number;
  freqHz: number;
  db: number;
  label: string;
}

export interface NotchRecommendation {
  centerHz: number;
  qFactor: number;
  lowHz: number;
  highHz: number;
  prominenceDb: number;
}

export function findTopSpectralPeaks(
  binsDb: ArrayLike<number>,
  sampleRate: number,
  fftSize: number,
  maxPeaks = 3
): { peaks: SpectralPeak[]; noiseFloorDb: number; notch: NotchRecommendation | null } {
  const half = binsDb.length;
  if (half < 4 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return { peaks: [], noiseFloorDb: -60, notch: null };
  }

  // Estimate noise floor as median dB across bins 2..half-1
  const vals: number[] = [];
  for (let k = 2; k < half; k++) {
    const v = binsDb[k];
    if (Number.isFinite(v)) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const noiseFloorDb = vals.length > 0 ? vals[Math.floor(vals.length * 0.5)] : -60;

  // Find local maxima separated by at least minBinSep
  const candidates: { bin: number; db: number }[] = [];
  for (let k = 2; k < half - 1; k++) {
    const v = binsDb[k];
    if (Number.isFinite(v) && v > binsDb[k - 1] && v >= binsDb[k + 1] && v > noiseFloorDb + 6) {
      candidates.push({ bin: k, db: v });
    }
  }
  candidates.sort((a, b) => b.db - a.db);

  const minBinSep = Math.max(3, Math.floor(half / 48));
  const chosen: SpectralPeak[] = [];
  for (const c of candidates) {
    if (chosen.some((p) => Math.abs(p.bin - c.bin) < minBinSep)) continue;
    chosen.push({
      bin: c.bin,
      freqHz: (c.bin * sampleRate) / fftSize,
      db: c.db,
      label: `F${chosen.length + 1}`,
    });
    if (chosen.length >= maxPeaks) break;
  }

  // Auto Dynamic Notch Filter Advisor for dominant mechanical/motor resonance
  let notch: NotchRecommendation | null = null;
  if (chosen.length > 0) {
    const top = chosen[0];
    const prominenceDb = top.db - noiseFloorDb;
    if (prominenceDb >= 10 && top.freqHz >= 15) {
      // Measure -6 dB bandwidth around peak bin to estimate Q factor
      let leftBin = top.bin;
      while (leftBin > 2 && binsDb[leftBin] > top.db - 6) leftBin--;
      let rightBin = top.bin;
      while (rightBin < half - 1 && binsDb[rightBin] > top.db - 6) rightBin++;
      const bwHz = Math.max(8, ((rightBin - leftBin) * sampleRate) / fftSize);
      const qFactor = Math.max(1.5, Math.min(8.0, top.freqHz / bwHz));
      notch = {
        centerHz: top.freqHz,
        qFactor,
        lowHz: Math.max(5, top.freqHz - bwHz * 0.5),
        highHz: top.freqHz + bwHz * 0.5,
        prominenceDb,
      };
    }
  }

  return { peaks: chosen, noiseFloorDb, notch };
}

export class FftAnalyzer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private width = 0;
  private height = 0;
  private dpr = 1;

  public fftSize = 1024;
  public channelIndex = 1; // Default: Measured Angle
  public windowType: FftWindowType = "hann";
  public displayMode: "spectrum" | "spectrogram" = "spectrum";
  public logScale = false;
  private peakHold: Float64Array | null = null;
  private spectrogramRows: Float32Array[] = [];
  private latestNotch: NotchRecommendation | null = null;
  private latestSampleRate = 1000;
  private lastRenderMs = 0;
  private hoverX: number | null = null;
  private onPeak?: (text: string) => void;
  private onWindowResize = () => this.resize();
  private onMouseMove: (e: MouseEvent) => void;
  private onMouseLeave: () => void;
  private onDblClick: () => void;

  constructor(canvas: HTMLCanvasElement, onPeak?: (text: string) => void) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("FFT 2D context unavailable");
    this.ctx = ctx;
    this.onPeak = onPeak;

    this.onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      this.hoverX = e.clientX - rect.left;
    };
    this.onMouseLeave = () => {
      this.hoverX = null;
    };
    this.onDblClick = () => {
      this.resetPeakHold();
    };

    canvas.title = "Hover to inspect frequency · Double-click to reset Peak-Hold envelope";
    this.resize();
    window.addEventListener("resize", this.onWindowResize);
    canvas.addEventListener("mousemove", this.onMouseMove);
    canvas.addEventListener("mouseleave", this.onMouseLeave);
    canvas.addEventListener("dblclick", this.onDblClick);
  }

  public getLatestNotch(): { notch: NotchRecommendation | null; sampleRate: number } {
    return { notch: this.latestNotch, sampleRate: this.latestSampleRate };
  }

  public resetPeakHold() {
    this.peakHold = null;
    this.spectrogramRows = [];
  }

  public dispose() {
    window.removeEventListener("resize", this.onWindowResize);
    this.canvas.removeEventListener("mousemove", this.onMouseMove);
    this.canvas.removeEventListener("mouseleave", this.onMouseLeave);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
  }

  public resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = rect.width;
    this.height = rect.height;
    this.canvas.width = Math.floor(rect.width * this.dpr);
    this.canvas.height = Math.floor(rect.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  private binToFrac(bin: number, half: number): number {
    const denom = Math.max(1, half - 1);
    if (!this.logScale) return Math.max(0, Math.min(1, bin / denom));
    const minLog = Math.log10(1);
    const maxLog = Math.log10(Math.max(2, denom));
    return Math.max(0, Math.min(1, (Math.log10(Math.max(1, bin)) - minLog) / (maxLog - minLog)));
  }

  private fracToBin(frac: number, half: number): number {
    const denom = Math.max(1, half - 1);
    if (!this.logScale) return Math.max(1, Math.min(half - 1, Math.round(frac * denom)));
    const maxLog = Math.log10(Math.max(2, denom));
    const bin = Math.pow(10, Math.max(0, Math.min(1, frac)) * maxLog);
    return Math.max(1, Math.min(half - 1, Math.round(bin)));
  }

  private dbToHeatColor(norm: number): string {
    const t = Math.max(0, Math.min(1, norm));
    if (t < 0.25) {
      const k = t / 0.25;
      return `rgb(${Math.round(8 + k * 14)}, ${Math.round(12 + k * 42)}, ${Math.round(32 + k * 90)})`;
    } else if (t < 0.55) {
      const k = (t - 0.25) / 0.3;
      return `rgb(${Math.round(22 + k * 24)}, ${Math.round(54 + k * 140)}, ${Math.round(122 + k * 80)})`;
    } else if (t < 0.82) {
      const k = (t - 0.55) / 0.27;
      return `rgb(${Math.round(46 + k * 200)}, ${Math.round(194 - k * 25)}, ${Math.round(202 - k * 165)})`;
    }
    const k = (t - 0.82) / 0.18;
    return `rgb(${Math.round(246 + k * 9)}, ${Math.round(169 - k * 110)}, ${Math.round(37 + k * 35)})`;
  }

  public render(timestamps: number[], channels: number[][], force = false) {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (!force && this.hoverX === null && now - this.lastRenderMs < 66) return;
    this.lastRenderMs = now;
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) return;

    const padLeft = 52;
    const padRight = 14;
    const padTop = 12;
    const padBottom = 22;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;

    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, w, h);

    // Grid
    ctx.strokeStyle = "#191d27";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i <= 4; i++) {
      const y = padTop + (plotH * i) / 4;
      ctx.moveTo(padLeft, Math.round(y) + 0.5);
      ctx.lineTo(padLeft + plotW, Math.round(y) + 0.5);
    }
    for (let i = 0; i <= 5; i++) {
      const x = padLeft + (plotW * i) / 5;
      ctx.moveTo(Math.round(x) + 0.5, padTop);
      ctx.lineTo(Math.round(x) + 0.5, padTop + plotH);
    }
    ctx.stroke();

    const ch = channels[this.channelIndex];
    const n = normalizeFftSize(this.fftSize);
    if (!ch || ch.length < n || timestamps.length < n) {
      ctx.fillStyle = "#5a6275";
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(`Collecting ${n} samples for FFT...`, padLeft + plotW / 2, padTop + plotH / 2);
      return;
    }

    const spec = computeFftSpectrum(ch, timestamps, n, this.windowType);
    if (!spec) {
      ctx.fillStyle = "#5a6275";
      ctx.font = '11px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.fillText(`Collecting ${n} samples for FFT...`, padLeft + plotW / 2, padTop + plotH / 2);
      return;
    }

    const { binsDb, sampleRate, peakFreq, peakDb, half } = spec;
    const dbMin = -65;
    const dbMax = 20;
    const dbSpan = dbMax - dbMin;

    // Update decaying Peak-Hold envelope (Betaflight Blackbox style)
    if (!this.peakHold || this.peakHold.length !== half) {
      this.peakHold = new Float64Array(binsDb);
    } else {
      for (let k = 0; k < half; k++) {
        const decayed = this.peakHold[k] - 0.12;
        this.peakHold[k] = binsDb[k] > decayed ? binsDb[k] : decayed;
      }
    }

    // Push downsampled row into waterfall spectrogram history
    const cols = 72;
    const row = new Float32Array(cols);
    for (let c = 0; c < cols; c++) {
      const bin = this.fracToBin(c / Math.max(1, cols - 1), half);
      row[c] = Math.max(0, Math.min(1, (binsDb[bin] - dbMin) / dbSpan));
    }
    this.spectrogramRows.unshift(row);
    if (this.spectrogramRows.length > 48) this.spectrogramRows.pop();

    const { peaks, notch } = findTopSpectralPeaks(binsDb, sampleRate, n, 3);
    this.latestNotch = notch;
    this.latestSampleRate = sampleRate;
    const nyquist = sampleRate / 2;

    if (this.displayMode === "spectrogram") {
      // Render scrolling Waterfall Spectrogram (newest at top)
      const maxRows = 48;
      const cellW = plotW / cols;
      const cellH = plotH / maxRows;
      for (let r = 0; r < this.spectrogramRows.length; r++) {
        const vals = this.spectrogramRows[r];
        const y = padTop + r * cellH;
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = this.dbToHeatColor(vals[c]);
          ctx.fillRect(padLeft + c * cellW, y, Math.ceil(cellW), Math.ceil(cellH));
        }
      }
      ctx.fillStyle = "#94a3b8";
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText("NOW", padLeft - 6, padTop + 8);
      ctx.fillText("-TIME", padLeft - 6, padTop + plotH - 6);
    } else {
      // Highlight recommended Notch Filter rejection band if a strong resonance exists
      if (notch) {
        const bLow = Math.max(1, Math.round((notch.lowHz / nyquist) * (half - 1)));
        const bHigh = Math.max(bLow + 1, Math.round((notch.highHz / nyquist) * (half - 1)));
        const xLow = padLeft + this.binToFrac(bLow, half) * plotW;
        const xHigh = padLeft + this.binToFrac(bHigh, half) * plotW;
        ctx.fillStyle = "rgba(245, 158, 11, 0.11)";
        ctx.fillRect(xLow, padTop, Math.max(4, xHigh - xLow), plotH);
      }

      // Draw Peak-Hold Envelope (golden dashed line)
      if (this.peakHold) {
        ctx.beginPath();
        for (let k = 1; k < half; k++) {
          const x = padLeft + this.binToFrac(k, half) * plotW;
          const norm = Math.max(0, Math.min(1, (this.peakHold[k] - dbMin) / dbSpan));
          const y = padTop + plotH - norm * plotH;
          if (k === 1) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = "rgba(245, 165, 36, 0.55)";
        ctx.lineWidth = 1.1;
        ctx.setLineDash([3, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw live spectrum area + stroke
      ctx.beginPath();
      ctx.moveTo(padLeft, padTop + plotH);
      for (let k = 1; k < half; k++) {
        const db = binsDb[k];
        const x = padLeft + this.binToFrac(k, half) * plotW;
        const norm = Math.max(0, Math.min(1, (db - dbMin) / dbSpan));
        const y = padTop + plotH - norm * plotH;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(padLeft + plotW, padTop + plotH);
      ctx.closePath();

      const grad = ctx.createLinearGradient(0, padTop, 0, padTop + plotH);
      grad.addColorStop(0, "rgba(62, 139, 255, 0.34)");
      grad.addColorStop(1, "rgba(62, 139, 255, 0.02)");
      ctx.fillStyle = grad;
      ctx.fill();

      ctx.beginPath();
      for (let k = 1; k < half; k++) {
        const db = binsDb[k];
        const x = padLeft + this.binToFrac(k, half) * plotW;
        const norm = Math.max(0, Math.min(1, (db - dbMin) / dbSpan));
        const y = padTop + plotH - norm * plotH;
        if (k === 1) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = "#3e8bff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Draw Top-3 Harmonic Peak Markers (F1, F2, F3)
      const peakColors = ["#e5484d", "#f59e0b", "#a78bfa"];
      peaks.forEach((pk, idx) => {
        const px = padLeft + this.binToFrac(pk.bin, half) * plotW;
        const py = padTop + plotH - Math.max(0, Math.min(1, (pk.db - dbMin) / dbSpan)) * plotH;
        ctx.fillStyle = peakColors[idx % peakColors.length];
        ctx.beginPath();
        ctx.arc(px, py, idx === 0 ? 3.8 : 3.0, 0, Math.PI * 2);
        ctx.fill();

        ctx.font = '9px "JetBrains Mono", monospace';
        ctx.textAlign = px > padLeft + plotW - 55 ? "right" : "left";
        ctx.textBaseline = "bottom";
        ctx.fillText(`${pk.label} ${pk.freqHz.toFixed(0)}Hz`, px + (px > padLeft + plotW - 55 ? -5 : 5), Math.max(padTop + 10, py - 3));
      });

      // Y-axis dB labels
      ctx.fillStyle = "#68728a";
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      for (let i = 0; i <= 4; i++) {
        const db = dbMax - (i / 4) * dbSpan;
        ctx.fillText(`${db.toFixed(0)}dB`, padLeft - 8, padTop + (plotH * i) / 4);
      }
    }

    const notchHint = notch ? ` · Notch ${notch.centerHz.toFixed(0)}Hz Q=${notch.qFactor.toFixed(1)}` : "";
    if (this.hoverX !== null && this.hoverX >= padLeft && this.hoverX <= padLeft + plotW) {
      const frac = (this.hoverX - padLeft) / plotW;
      const bin = this.fracToBin(frac, half);
      const hz = (bin * sampleRate) / n;
      const db = binsDb[bin];
      ctx.strokeStyle = "rgba(226, 232, 240, 0.32)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(this.hoverX) + 0.5, padTop);
      ctx.lineTo(Math.round(this.hoverX) + 0.5, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      this.onPeak?.(`Cursor: ${hz.toFixed(1)} Hz (${db.toFixed(1)} dB)${notchHint}`);
    } else {
      this.onPeak?.(`Peak: ${peakFreq.toFixed(1)} Hz (${peakDb.toFixed(1)} dB)${notchHint}`);
    }

    // X-axis frequency labels (linear or logarithmic)
    ctx.fillStyle = "#68728a";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i <= 5; i++) {
      const frac = i / 5;
      const bin = this.fracToBin(frac, half);
      const freq = i === 0 ? 0 : (bin * sampleRate) / n;
      ctx.fillText(`${freq.toFixed(0)}Hz`, padLeft + frac * plotW, padTop + plotH + 5);
    }
  }
}

export interface FftSpectrum {
  binsDb: Float64Array;
  sampleRate: number;
  peakBin: number;
  peakFreq: number;
  peakDb: number;
  half: number;
  sanitizedSamples: number;
}

/** Ensures FFT size is a valid power-of-two >= 4 to prevent bit-reversal infinite loops or div-by-zero. */
export function normalizeFftSize(size: number): number {
  if (!Number.isFinite(size) || size < 4) return 4;
  let p = 4;
  while (p < size && p < 65536) p <<= 1;
  return p;
}

export type FftWindowType = "hann" | "hamming" | "blackman" | "rect";

/** Computes the taper weight for sample `i` of `n` under the selected FFT window function. */
export function computeWindowWeight(i: number, n: number, kind: FftWindowType): number {
  if (n <= 1 || kind === "rect") return 1.0;
  const x = (2 * Math.PI * i) / (n - 1);
  if (kind === "hamming") return 0.54 - 0.46 * Math.cos(x);
  if (kind === "blackman") return 0.42 - 0.5 * Math.cos(x) + 0.08 * Math.cos(2 * x);
  return 0.5 * (1 - Math.cos(x)); // Hann
}

/** Generates a ready-to-compile Direct Form II Biquad Notch Filter C++ snippet for the detected resonance. */
export function generateBiquadNotchCpp(notch: NotchRecommendation, sampleRateHz = 1000): string {
  const fs = Math.max(50, Math.round(sampleRateHz));
  const f0 = notch.centerHz.toFixed(1);
  const q = notch.qFactor.toFixed(2);
  return `\n// ASTRO Auto-Advised Biquad Notch Filter (${f0} Hz, Q=${q}, Fs=${fs} Hz)\nstruct BiquadNotch {\n  float b0, b1, b2, a1, a2, z1 = 0.0f, z2 = 0.0f;\n  void init(float centerHz = ${f0}f, float Q = ${q}f, float fs = ${fs}.0f) {\n    float w0 = 2.0f * 3.14159265f * centerHz / fs;\n    float alpha = sinf(w0) / (2.0f * Q);\n    float a0 = 1.0f + alpha;\n    b0 = 1.0f / a0; b1 = (-2.0f * cosf(w0)) / a0; b2 = 1.0f / a0;\n    a1 = (-2.0f * cosf(w0)) / a0; a2 = (1.0f - alpha) / a0;\n  }\n  float apply(float x) {\n    float y = b0 * x + z1;\n    z1 = b1 * x - a1 * y + z2;\n    z2 = b2 * x - a2 * y;\n    return y;\n  }\n};\n`;
}

/**
 * Pure, NaN-safe Radix-2 FFT spectrum computation with DC removal and selectable windowing.
 */
export function computeFftSpectrum(
  ch: ArrayLike<number>,
  timestamps: ArrayLike<number>,
  requestedSize: number,
  windowType: FftWindowType = "hann"
): FftSpectrum | null {
  const n = normalizeFftSize(requestedSize);
  if (ch.length < n || timestamps.length < n) return null;

  const chStart = ch.length - n;
  const tsStart = timestamps.length - n;
  const tsEnd = timestamps[timestamps.length - 1];
  const tsBegin = timestamps[tsStart];
  const dtTotalSec =
    Number.isFinite(tsEnd) && Number.isFinite(tsBegin) ? (tsEnd - tsBegin) / 1_000_000 : 0;
  const rawRate = dtTotalSec > 0 ? (n - 1) / dtTotalSec : 1000;
  const sampleRate = Number.isFinite(rawRate) && rawRate > 0 ? rawRate : 1000;

  // Remove DC mean using only finite samples so NaN/Infinity cannot poison the spectrum
  let sum = 0;
  let finiteCount = 0;
  for (let i = 0; i < n; i++) {
    const v = ch[chStart + i];
    if (Number.isFinite(v)) {
      sum += v;
      finiteCount++;
    }
  }
  const mean = finiteCount > 0 ? sum / finiteCount : 0;
  const sanitizedSamples = n - finiteCount;

  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const v = ch[chStart + i];
    const clean = Number.isFinite(v) ? v : mean;
    const w = computeWindowWeight(i, n, windowType);
    re[i] = (clean - mean) * w;
  }

  fftRadix2(re, im);

  const half = n >> 1;
  const binsDb = new Float64Array(half);
  const minPeakBin = half > 2 ? 2 : 1;
  let peakBin = minPeakBin;
  let peakDb = -Infinity;

  for (let k = 0; k < half; k++) {
    const mag = (2.0 * Math.hypot(re[k], im[k])) / n;
    const db = Number.isFinite(mag) ? 20 * Math.log10(mag + 1e-6) : -120;
    binsDb[k] = Number.isFinite(db) ? db : -120;
    if (k >= minPeakBin && binsDb[k] > peakDb) {
      peakDb = binsDb[k];
      peakBin = k;
    }
  }

  if (!Number.isFinite(peakDb)) {
    peakDb = -120;
    peakBin = minPeakBin;
  }

  const peakFreq = (peakBin * sampleRate) / n;
  return { binsDb, sampleRate, peakBin, peakFreq, peakDb, half, sanitizedSamples };
}

export function fftRadix2(re: Float64Array, im: Float64Array) {
  const n = re.length;
  if (n < 2 || im.length !== n || (n & (n - 1)) !== 0) return;

  // Bit-reversal permutation
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; (j & bit) !== 0; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }

  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j++) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;

        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;

        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
}
