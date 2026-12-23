export const CHANNEL_COLORS = [
  "#e2e8f0", // Ch0: Setpoint (crisp ice white)
  "#3e8bff", // Ch1: Measured (cobalt blue)
  "#e5484d", // Ch2: Control output (crimson)
  "#30a46c", // Ch3: Velocity (emerald)
  "#f5a524", // Ch4: Current (amber)
  "#a78bfa", // Ch5: Violet
  "#38bdf8", // Ch6: Sky
  "#fb7185", // Ch7: Rose
];

export class Oscilloscope {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private width = 0;
  private height = 0;

  public windowSeconds = 4.0;
  public autoScale = true;
  public triggerEnabled = false;
  public triggerMode: "off" | "rising" | "falling" = "off";
  public triggerChannel = 1;
  public triggerLevel = 0.0;
  public singleShotArmed = false;
  public pt1CutoffHz = 0;
  public viewMode: "time" | "xy" = "time";
  public mathMode: ScopeMathMode = "off";
  public showStatsTable = false;
  public scrubOffsetSec = 0;
  public visible: boolean[] = Array(8).fill(true);
  public onSingleShotFired?: () => void;
  public onWindowChange?: (sec: number) => void;

  private lastSingleShotIdx = -1;
  private bookmarks: EventBookmark[] = [];
  private latestStepMetrics: StepResponseMetrics | null = null;
  private hoverX: number | null = null;
  private cursorAFrac: number | null = null;
  private cursorBFrac: number | null = null;
  private nextCursorSlot: "A" | "B" = "A";
  private onCursor?: (text: string) => void;

  private yMin = -60;
  private yMax = 60;

  // Run-to-Run CSV Diff Overlay (aligned relative to start of window)
  private refOverlay: { label: string; relSec: number[]; values: number[] } | null = null;
  private onResize: () => void;
  private onMouseMove: (e: MouseEvent) => void;
  private onMouseLeave: () => void;
  private onClick: (e: MouseEvent) => void;
  private onDblClick: () => void;
  private onWheel: (e: WheelEvent) => void;

  constructor(canvas: HTMLCanvasElement, onCursor?: (text: string) => void) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.onCursor = onCursor;

    this.onResize = () => this.resize();
    this.onMouseMove = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      this.hoverX = e.clientX - rect.left;
    };
    this.onMouseLeave = () => {
      this.hoverX = null;
      if (this.cursorAFrac === null && this.cursorBFrac === null) {
        this.onCursor?.("Hover to inspect · Click to set A/B cursors · Scroll to zoom timebase");
      }
    };
    this.onClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const padLeft = 52;
      const plotW = Math.max(1, this.width - padLeft - 14);
      const frac = Math.max(0, Math.min(1, (x - padLeft) / plotW));
      if (this.nextCursorSlot === "A") {
        this.cursorAFrac = frac;
        this.nextCursorSlot = "B";
      } else {
        this.cursorBFrac = frac;
        this.nextCursorSlot = "A";
      }
    };
    this.onDblClick = () => {
      this.clearCursors();
    };
    this.onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY > 0 ? 1.2 : 0.82;
      const next = Math.max(0.25, Math.min(30.0, Math.round(this.windowSeconds * factor * 100) / 100));
      if (next !== this.windowSeconds) {
        this.windowSeconds = next;
        this.onWindowChange?.(next);
      }
    };

    this.resize();
    window.addEventListener("resize", this.onResize);
    canvas.addEventListener("mousemove", this.onMouseMove);
    canvas.addEventListener("mouseleave", this.onMouseLeave);
    canvas.addEventListener("click", this.onClick);
    canvas.addEventListener("dblclick", this.onDblClick);
    canvas.addEventListener("wheel", this.onWheel, { passive: false });
  }

  public zoomY(factor: number) {
    this.autoScale = false;
    const mid = (this.yMin + this.yMax) * 0.5;
    const half = Math.max(0.5, ((this.yMax - this.yMin) * 0.5) * factor);
    this.yMin = mid - half;
    this.yMax = mid + half;
  }

  public addBookmark(tUs: number, label?: string): EventBookmark {
    const idx = this.bookmarks.length + 1;
    const colors = ["#38bdf8", "#f59e0b", "#34d399", "#f472b6", "#a78bfa"];
    const bm: EventBookmark = {
      id: `bm-${Date.now()}-${idx}`,
      label: label || `M${idx}`,
      tUs,
      color: colors[(idx - 1) % colors.length],
    };
    this.bookmarks.push(bm);
    if (this.bookmarks.length > 16) this.bookmarks.shift();
    return bm;
  }

  public clearBookmarks() {
    this.bookmarks = [];
  }

  public getBookmarks(): EventBookmark[] {
    return this.bookmarks;
  }

  public getLatestStepMetrics(): StepResponseMetrics | null {
    return this.latestStepMetrics;
  }

  public clearCursors() {
    this.cursorAFrac = null;
    this.cursorBFrac = null;
    this.nextCursorSlot = "A";
    this.onCursor?.("Hover to inspect · Click to set A/B cursors · Scroll to zoom timebase");
  }

  public exportPngSnapshot(filename = "astro_scope_snapshot.png") {
    const dataUrl = this.canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = filename;
    a.click();
  }

  public dispose() {
    window.removeEventListener("resize", this.onResize);
    this.canvas.removeEventListener("mousemove", this.onMouseMove);
    this.canvas.removeEventListener("mouseleave", this.onMouseLeave);
    this.canvas.removeEventListener("click", this.onClick);
    this.canvas.removeEventListener("dblclick", this.onDblClick);
    this.canvas.removeEventListener("wheel", this.onWheel);
  }

  public setReferenceOverlay(label: string, timestampsUs: number[], values: number[]) {
    const n = Math.min(timestampsUs.length, values.length);
    if (n < 2 || !Number.isFinite(timestampsUs[0])) {
      this.refOverlay = null;
      return;
    }
    const t0 = timestampsUs[0];
    const relSec: number[] = [];
    const cleanVals: number[] = [];
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(timestampsUs[i]) && Number.isFinite(values[i])) {
        relSec.push((timestampsUs[i] - t0) / 1_000_000);
        cleanVals.push(values[i]);
      }
    }
    this.refOverlay = relSec.length >= 2 ? { label, relSec, values: cleanVals } : null;
  }

  public clearReferenceOverlay() {
    this.refOverlay = null;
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

  public render(
    timestamps: number[],
    channels: number[][],
    channelNames: string[]
  ) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    if (w <= 0 || h <= 0) return;

    const padLeft = 52;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 24;
    const plotW = w - padLeft - padRight;
    const plotH = h - padTop - padBottom;
    if (plotW <= 4 || plotH <= 4) return;

    ctx.fillStyle = "#0b0d12";
    ctx.fillRect(0, 0, w, h);

    // Subtle precision grid
    ctx.strokeStyle = "#191d27";
    ctx.lineWidth = 1;
    ctx.beginPath();
    const hDivs = 6;
    const vDivs = 8;
    for (let i = 0; i <= hDivs; i++) {
      const y = padTop + (plotH * i) / hDivs;
      ctx.moveTo(padLeft, Math.round(y) + 0.5);
      ctx.lineTo(padLeft + plotW, Math.round(y) + 0.5);
    }
    for (let i = 0; i <= vDivs; i++) {
      const x = padLeft + (plotW * i) / vDivs;
      ctx.moveTo(Math.round(x) + 0.5, padTop);
      ctx.lineTo(Math.round(x) + 0.5, padTop + plotH);
    }
    ctx.stroke();

    const len = timestamps.length;
    if (len < 2) return;

    // Determine visible time window [tStart, tEnd]
    let endIdx = len - 1;
    let trigCrossIdx = -1;
    const activeTrigMode = this.triggerMode !== "off" ? this.triggerMode : this.triggerEnabled ? "rising" : "off";
    const trigArr = channels[this.triggerChannel] || channels[1];
    if (activeTrigMode !== "off" && trigArr && len > 20) {
      trigCrossIdx = findTriggerCrossingIndex(trigArr, activeTrigMode, this.triggerLevel, 1500);
      if (trigCrossIdx >= 0) {
        endIdx = Math.min(len - 1, trigCrossIdx + Math.floor(Math.min(len, 1200) * 0.35));
        if (this.singleShotArmed && trigCrossIdx !== this.lastSingleShotIdx) {
          this.lastSingleShotIdx = trigCrossIdx;
          this.singleShotArmed = false;
          this.onSingleShotFired?.();
        }
      }
    }

    const safeWindowSec = Number.isFinite(this.windowSeconds) && this.windowSeconds > 0 ? this.windowSeconds : 4.0;
    const windowUs = safeWindowSec * 1_000_000;
    const latestUs = timestamps[endIdx];
    if (!Number.isFinite(latestUs) || windowUs <= 0) return;
    const scrubUs = Math.max(0, this.scrubOffsetSec) * 1_000_000;
    const tEnd = Math.max(timestamps[0] + windowUs * 0.1, latestUs - scrubUs);
    if (scrubUs > 0) {
      let el = 0;
      let eh = endIdx;
      while (el < eh) {
        const mid = (el + eh + 1) >> 1;
        if (timestamps[mid] <= tEnd) el = mid;
        else eh = mid - 1;
      }
      endIdx = Math.max(1, el);
    }
    const tStart = tEnd - windowUs;

    // Binary search for start index
    let lo = 0;
    let hi = endIdx;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (timestamps[mid] < tStart) lo = mid + 1;
      else hi = mid;
    }
    const startIdx = Math.max(0, lo - 1);

    // XY Phase Portrait mode (Measured vs Velocity or Setpoint vs Measured)
    if (this.viewMode === "xy") {
      this.renderXyPhasePortrait(channels, channelNames, startIdx, endIdx, padLeft, padTop, plotW, plotH);
      return;
    }

    // Auto-scale Y bounds across visible channels
    if (this.autoScale) {
      let minV = Infinity;
      let maxV = -Infinity;
      const step = Math.max(1, Math.floor((endIdx - startIdx) / 600));
      for (let c = 0; c < channels.length; c++) {
        if (!this.visible[c]) continue;
        const arr = channels[c];
        if (!arr) continue;
        for (let i = startIdx; i <= endIdx; i += step) {
          const v = arr[i];
          if (!Number.isFinite(v)) continue;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
      }
      if (Number.isFinite(minV) && Number.isFinite(maxV)) {
        const span = Math.max(maxV - minV, 4.0);
        const targetMin = minV - span * 0.12;
        const targetMax = maxV + span * 0.12;
        this.yMin += (targetMin - this.yMin) * 0.18;
        this.yMax += (targetMax - this.yMax) * 0.18;
      }
    }

    const ySpan = Math.max(this.yMax - this.yMin, 1e-3);
    const mapY = (v: number) => padTop + plotH - ((v - this.yMin) / ySpan) * plotH;
    const mapX = (t: number) => padLeft + ((t - tStart) / windowUs) * plotW;

    // Zero baseline highlight
    if (this.yMin < 0 && this.yMax > 0) {
      const y0 = Math.round(mapY(0)) + 0.5;
      ctx.strokeStyle = "#2b3244";
      ctx.beginPath();
      ctx.moveTo(padLeft, y0);
      ctx.lineTo(padLeft + plotW, y0);
      ctx.stroke();
    }

    // Active Edge Trigger Level Line & Crossing Marker
    if (activeTrigMode !== "off" && this.triggerLevel >= this.yMin && this.triggerLevel <= this.yMax) {
      const yt = Math.round(mapY(this.triggerLevel)) + 0.5;
      ctx.save();
      ctx.strokeStyle = "rgba(245, 158, 11, 0.72)";
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, yt);
      ctx.lineTo(padLeft + plotW, yt);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "#fbbf24";
      ctx.font = '9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(`T ${activeTrigMode === "rising" ? "↗" : "↘"} ${this.triggerLevel.toFixed(1)}`, padLeft + 6, yt - 3);
      if (trigCrossIdx >= startIdx && trigCrossIdx <= endIdx) {
        const xt = mapX(timestamps[trigCrossIdx]);
        ctx.beginPath();
        ctx.arc(xt, yt, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // Y-axis ticks
    ctx.fillStyle = "#68728a";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    for (let i = 0; i <= hDivs; i++) {
      const frac = i / hDivs;
      const val = this.yMax - frac * ySpan;
      const y = padTop + frac * plotH;
      ctx.fillText(val.toFixed(1), padLeft - 8, y);
    }

    // X-axis relative time labels
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let i = 0; i <= vDivs; i += 2) {
      const frac = i / vDivs;
      const relSec = -(1 - frac) * safeWindowSec;
      const x = padLeft + frac * plotW;
      ctx.fillText(`${relSec.toFixed(1)}s`, x, padTop + plotH + 6);
    }

    // Clip to plot area and draw decimated traces (min/max envelope per pixel column)
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();

    const sampleCount = endIdx - startIdx + 1;
    const stride = Math.max(1, Math.floor(sampleCount / (plotW * 1.5)));

    for (let c = 0; c < channels.length; c++) {
      if (!this.visible[c]) continue;
      const arr = channels[c];
      ctx.strokeStyle = CHANNEL_COLORS[c % CHANNEL_COLORS.length];
      ctx.lineWidth = c === 0 ? 1.4 : 1.75;
      if (c === 0) ctx.setLineDash([5, 4]);
      else ctx.setLineDash([]);

      ctx.beginPath();
      let started = false;
      for (let i = startIdx; i <= endIdx; i += stride) {
        const v = arr[i];
        if (!Number.isFinite(v)) {
          started = false;
          continue;
        }
        const x = mapX(timestamps[i]);
        const y = mapY(v);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }

    // Live PT1 1st-Order RC Low-Pass Filter overlay on Ch1 (Measured) for real-time noise/lag comparison
    if (this.pt1CutoffHz > 0 && channels[1] && this.visible[1]) {
      const filtered = applyPt1LowPass(timestamps, channels[1], this.pt1CutoffHz, startIdx, endIdx);
      if (filtered.length > 1) {
        ctx.strokeStyle = "#34d399";
        ctx.lineWidth = 2.1;
        ctx.setLineDash([]);
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < filtered.length; k += stride) {
          const v = filtered[k];
          if (!Number.isFinite(v)) { started = false; continue; }
          const x = mapX(timestamps[startIdx + k]);
          const y = mapY(v);
          if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
      }
    }

    // Live Derived Math Channel (Tracking Error Ch0-Ch1, d/dt Ch1, or |Ch1|)
    if (this.mathMode !== "off") {
      const mathVals = computeMathChannel(timestamps, channels, startIdx, endIdx, this.mathMode);
      if (mathVals.length > 1) {
        ctx.strokeStyle = "#f472b6";
        ctx.lineWidth = 1.65;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        let started = false;
        for (let k = 0; k < mathVals.length; k += stride) {
          const v = mathVals[k];
          if (!Number.isFinite(v)) { started = false; continue; }
          const x = mapX(timestamps[startIdx + k]);
          const y = mapY(v);
          if (!started) { ctx.moveTo(x, y); started = true; } else { ctx.lineTo(x, y); }
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    // Draw Run-to-Run Reference CSV Overlay if loaded
    if (this.refOverlay && this.refOverlay.relSec.length > 1) {
      ctx.strokeStyle = "rgba(245, 165, 36, 0.85)";
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      const refStride = Math.max(1, Math.floor(this.refOverlay.relSec.length / (plotW * 1.5)));
      let started = false;
      for (let i = 0; i < this.refOverlay.relSec.length; i += refStride) {
        const sec = this.refOverlay.relSec[i];
        const rv = this.refOverlay.values[i];
        if (!Number.isFinite(sec) || !Number.isFinite(rv)) {
          started = false;
          continue;
        }
        if (sec > safeWindowSec) break;
        const x = padLeft + (sec / safeWindowSec) * plotW;
        const y = mapY(rv);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // Live window Min/Max/Avg HUD for primary measured channel (Ch1 if visible, else first visible)
    const statCh = channels[1] && this.visible[1] ? 1 : channels.findIndex((_, idx) => this.visible[idx]);
    if (statCh >= 0 && channels[statCh]) {
      const arr = channels[statCh];
      let sMin = Infinity;
      let sMax = -Infinity;
      let sSum = 0;
      let sCount = 0;
      const statStep = Math.max(1, Math.floor((endIdx - startIdx) / 400));
      for (let i = startIdx; i <= endIdx; i += statStep) {
        const v = arr[i];
        if (!Number.isFinite(v)) continue;
        if (v < sMin) sMin = v;
        if (v > sMax) sMax = v;
        sSum += v;
        sCount++;
      }
      if (sCount > 0) {
        const avg = sSum / sCount;
        const chName = (channelNames[statCh] || `CH${statCh}`).split(" ")[0];
        let stepHud = "";
        if (channels[0] && channels[1] && this.visible[0] && this.visible[1]) {
          const metrics = computeStepResponseMetrics(timestamps, channels[0], channels[1], startIdx, endIdx);
          this.latestStepMetrics = metrics;
          if (metrics) {
            const trStr = metrics.riseTimeMs !== null ? `Tr ${metrics.riseTimeMs.toFixed(0)}ms` : "Tr —";
            const tsStr = metrics.settlingTimeMs !== null ? `Ts ${metrics.settlingTimeMs.toFixed(0)}ms` : "Ts —";
            stepHud = `  |  ${trStr} · ${tsStr} · OS ${metrics.overshootPct.toFixed(1)}%`;
          }
        }
        const hud = `${chName}  MIN ${sMin.toFixed(1)} · AVG ${avg.toFixed(1)} · MAX ${sMax.toFixed(1)}${stepHud}`;
        ctx.font = '10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(hud).width + 14;
        const hx = padLeft + plotW - tw - 4;
        const hy = padTop + 4;
        ctx.fillStyle = "rgba(11, 13, 18, 0.84)";
        ctx.fillRect(hx, hy, tw, 18);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.25)";
        ctx.strokeRect(hx + 0.5, hy + 0.5, tw - 1, 17);
        ctx.fillStyle = "#94a3b8";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText(hud, hx + 7, hy + 9.5);
      }
    }

    // Crosshair inspector with snapped channel markers
    if (this.hoverX !== null && this.hoverX >= padLeft && this.hoverX <= padLeft + plotW) {
      const tHover = tStart + ((this.hoverX - padLeft) / plotW) * windowUs;
      let l = startIdx;
      let r = endIdx;
      while (l < r) {
        const m = (l + r) >> 1;
        if (timestamps[m] < tHover) l = m + 1;
        else r = m;
      }

      ctx.strokeStyle = "rgba(226, 232, 240, 0.32)";
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(this.hoverX) + 0.5, padTop);
      ctx.lineTo(Math.round(this.hoverX) + 0.5, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      const parts: string[] = [];
      const relHoverSec = (timestamps[l] - tEnd) / 1_000_000;
      if (Number.isFinite(relHoverSec)) {
        parts.push(`t=${relHoverSec.toFixed(2)}s`);
      }
      for (let c = 0; c < channels.length; c++) {
        if (!this.visible[c]) continue;
        const val = channels[c]?.[l];
        if (val !== undefined && Number.isFinite(val)) {
          const shortName = (channelNames[c] || `CH${c}`).split(" ")[0];
          parts.push(`${shortName}: ${val.toFixed(2)}`);
          const cy = mapY(val);
          if (cy >= padTop && cy <= padTop + plotH) {
            ctx.beginPath();
            ctx.arc(this.hoverX, cy, 3.6, 0, Math.PI * 2);
            ctx.fillStyle = CHANNEL_COLORS[c % CHANNEL_COLORS.length];
            ctx.fill();
            ctx.strokeStyle = "#0b0d12";
            ctx.lineWidth = 1.4;
            ctx.stroke();
          }
        }
      }
      this.onCursor?.(parts.join("  |  "));
    }

    // Draw A/B Dual Measurement Cursors (Δt, 1/Δt Hz, ΔY)
    const sampleAtFrac = (frac: number) => {
      const t = tStart + frac * windowUs;
      let l = startIdx;
      let r = endIdx;
      while (l < r) {
        const m = (l + r) >> 1;
        if (timestamps[m] < t) l = m + 1;
        else r = m;
      }
      const chIdx = channels[1] && this.visible[1] ? 1 : Math.max(0, channels.findIndex((_, idx) => this.visible[idx]));
      const val = channels[chIdx]?.[l] ?? 0;
      return { x: padLeft + frac * plotW, tUs: timestamps[l] ?? t, val };
    };

    const drawMarker = (pt: { x: number; val: number }, label: string, color: string) => {
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(pt.x) + 0.5, padTop);
      ctx.lineTo(Math.round(pt.x) + 0.5, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color;
      ctx.fillRect(pt.x - 8, padTop, 16, 14);
      ctx.fillStyle = "#0b0d12";
      ctx.font = 'bold 9.5px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, pt.x, padTop + 7.5);
      ctx.restore();
    };

    const ptA = this.cursorAFrac !== null ? sampleAtFrac(this.cursorAFrac) : null;
    const ptB = this.cursorBFrac !== null ? sampleAtFrac(this.cursorBFrac) : null;
    if (ptA) drawMarker(ptA, "A", "#38bdf8");
    if (ptB) drawMarker(ptB, "B", "#f59e0b");
    if (ptA && ptB) {
      const delta = computeCursorDelta(ptA.tUs, ptA.val, ptB.tUs, ptB.val);
      const pill = `A↔B  Δt ${delta.dtMs.toFixed(1)}ms (${delta.freqHz !== null ? delta.freqHz.toFixed(2) + " Hz" : "—"}) · ΔY ${delta.dv >= 0 ? "+" : ""}${delta.dv.toFixed(2)}  [dbl-click clear]`;
      ctx.font = '10px "JetBrains Mono", monospace';
      const tw = ctx.measureText(pill).width + 14;
      const hx = padLeft + 6;
      const hy = padTop + 4;
      ctx.fillStyle = "rgba(11, 13, 18, 0.9)";
      ctx.fillRect(hx, hy, tw, 18);
      ctx.strokeStyle = "rgba(245, 158, 11, 0.45)";
      ctx.strokeRect(hx + 0.5, hy + 0.5, tw - 1, 17);
      ctx.fillStyle = "#fde68a";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(pill, hx + 7, hy + 9.5);
    }

    // Draw Event Bookmark flags (M1, M2, ...) inside visible time window
    for (const bm of this.bookmarks) {
      if (bm.tUs < tStart || bm.tUs > tEnd) continue;
      const bx = mapX(bm.tUs);
      ctx.save();
      ctx.strokeStyle = bm.color;
      ctx.lineWidth = 1.3;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(Math.round(bx) + 0.5, padTop);
      ctx.lineTo(Math.round(bx) + 0.5, padTop + plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = bm.color;
      ctx.fillRect(bx - 10, padTop + plotH - 14, 20, 13);
      ctx.fillStyle = "#0b0d12";
      ctx.font = 'bold 8.5px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(bm.label, bx, padTop + plotH - 7.5);
      ctx.restore();
    }

    // Optional Pro DSO Per-Channel Statistics Overlay Table (MIN / MAX / AVG / RMS / P2P)
    if (this.showStatsTable) {
      const rows: { name: string; color: string; st: ChannelStats }[] = [];
      for (let c = 0; c < Math.min(channels.length, 5); c++) {
        if (!this.visible[c] || !channels[c]) continue;
        const st = computeChannelStats(channels[c], startIdx, endIdx);
        if (st) rows.push({ name: (channelNames[c] || `CH${c}`).split(" ")[0].slice(0, 7), color: CHANNEL_COLORS[c % CHANNEL_COLORS.length], st });
      }
      if (rows.length > 0) {
        const boxW = 312;
        const rowH = 14;
        const boxH = 18 + rows.length * rowH + 4;
        const bx = padLeft + 6;
        const by = padTop + plotH - boxH - 6;
        ctx.fillStyle = "rgba(9, 11, 16, 0.90)";
        ctx.fillRect(bx, by, boxW, boxH);
        ctx.strokeStyle = "rgba(56, 189, 248, 0.28)";
        ctx.strokeRect(bx + 0.5, by + 0.5, boxW - 1, boxH - 1);
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.fillStyle = "#64748b";
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("CH       MIN     MAX     AVG     RMS     P2P", bx + 8, by + 10);
        ctx.font = '9.5px "JetBrains Mono", monospace';
        rows.forEach((r, idx) => {
          const ry = by + 24 + idx * rowH;
          ctx.fillStyle = r.color;
          ctx.fillRect(bx + 6, ry - 3, 5, 6);
          ctx.fillStyle = "#e2e8f0";
          const line = `${r.name.padEnd(7)} ${r.st.min.toFixed(1).padStart(6)} ${r.st.max.toFixed(1).padStart(7)} ${r.st.avg.toFixed(1).padStart(7)} ${r.st.rms.toFixed(1).padStart(7)} ${r.st.p2p.toFixed(1).padStart(7)}`;
          ctx.fillText(line, bx + 14, ry);
        });
      }
    }
  }

  private renderXyPhasePortrait(
    channels: number[][],
    channelNames: string[],
    startIdx: number,
    endIdx: number,
    padLeft: number,
    padTop: number,
    plotW: number,
    plotH: number
  ) {
    const ctx = this.ctx;
    const xCh = channels[1] ? 1 : 0;
    const yCh = channels[3] && channels[3].length > endIdx ? 3 : channels[0] ? 0 : xCh;
    const arrX = channels[xCh];
    const arrY = channels[yCh];
    if (!arrX || !arrY) return;

    const stX = computeChannelStats(arrX, startIdx, endIdx);
    const stY = computeChannelStats(arrY, startIdx, endIdx);
    if (!stX || !stY) return;

    const spanX = Math.max(stX.p2p, 4.0);
    const spanY = Math.max(stY.p2p, 4.0);
    const minX = stX.min - spanX * 0.14;
    const maxX = stX.max + spanX * 0.14;
    const minY = stY.min - spanY * 0.14;
    const maxY = stY.max + spanY * 0.14;
    const mapPx = (v: number) => padLeft + ((v - minX) / (maxX - minX)) * plotW;
    const mapPy = (v: number) => padTop + plotH - ((v - minY) / (maxY - minY)) * plotH;

    // Origin crosshairs
    ctx.strokeStyle = "#2b3244";
    ctx.lineWidth = 1;
    if (minX < 0 && maxX > 0) {
      const x0 = Math.round(mapPx(0)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x0, padTop); ctx.lineTo(x0, padTop + plotH); ctx.stroke();
    }
    if (minY < 0 && maxY > 0) {
      const y0 = Math.round(mapPy(0)) + 0.5;
      ctx.beginPath(); ctx.moveTo(padLeft, y0); ctx.lineTo(padLeft + plotW, y0); ctx.stroke();
    }

    // Trajectory with phosphor fade tail
    const total = Math.max(1, endIdx - startIdx);
    const stride = Math.max(1, Math.floor(total / 900));
    ctx.save();
    ctx.beginPath();
    ctx.rect(padLeft, padTop, plotW, plotH);
    ctx.clip();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.65;
    ctx.beginPath();
    let started = false;
    let lastX = 0;
    let lastY = 0;
    for (let i = startIdx; i <= endIdx; i += stride) {
      const vx = arrX[i];
      const vy = arrY[i];
      if (!Number.isFinite(vx) || !Number.isFinite(vy)) { started = false; continue; }
      lastX = mapPx(vx);
      lastY = mapPy(vy);
      if (!started) { ctx.moveTo(lastX, lastY); started = true; } else ctx.lineTo(lastX, lastY);
    }
    ctx.stroke();

    // Glowing latest state vector point
    if (started) {
      ctx.fillStyle = "#f59e0b";
      ctx.beginPath();
      ctx.arc(lastX, lastY, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Labels
    const xName = (channelNames[xCh] || `CH${xCh}`).split(" ")[0];
    const yName = (channelNames[yCh] || `CH${yCh}`).split(" ")[0];
    ctx.fillStyle = "#94a3b8";
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(`XY PHASE PORTRAIT  X: ${xName} vs Y: ${yName}`, padLeft + 8, padTop + 6);
    ctx.textAlign = "right";
    ctx.fillText(`Y:[${minY.toFixed(1)}..${maxY.toFixed(1)}]  X:[${minX.toFixed(1)}..${maxX.toFixed(1)}]`, padLeft + plotW - 6, padTop + 6);
  }
}

export interface CursorDeltaMetrics {
  dtMs: number;
  freqHz: number | null;
  dv: number;
}

export function computeCursorDelta(tAUs: number, vA: number, tBUs: number, vB: number): CursorDeltaMetrics {
  const dtUs = Math.abs(tBUs - tAUs);
  const dtMs = dtUs / 1000;
  const freqHz = dtMs > 0.05 ? 1000 / dtMs : null;
  const dv = vB - vA;
  return { dtMs, freqHz, dv };
}

/**
 * Applies a causal 1st-order PT1 RC low-pass filter (`alpha = dt / (RC + dt)`)
 * over `values[startIdx..endIdx]` for live noise-rejection & phase-lag comparison.
 */
export function applyPt1LowPass(
  timestampsUs: ArrayLike<number>,
  values: ArrayLike<number>,
  cutoffHz: number,
  startIdx = 0,
  endIdx = Math.min(timestampsUs.length, values.length) - 1
): number[] {
  const s = Math.max(0, startIdx);
  const e = Math.min(endIdx, timestampsUs.length - 1, values.length - 1);
  if (e < s || !Number.isFinite(cutoffHz) || cutoffHz <= 0) return [];
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const out: number[] = new Array(e - s + 1);
  let y = Number.isFinite(values[s]) ? values[s] : 0;
  out[0] = y;
  for (let i = s + 1; i <= e; i++) {
    const x = values[i];
    if (!Number.isFinite(x)) {
      out[i - s] = y;
      continue;
    }
    const dt = Math.max(1e-6, Math.min(0.1, (timestampsUs[i] - timestampsUs[i - 1]) / 1_000_000));
    const alpha = dt / (rc + dt);
    y += alpha * (x - y);
    out[i - s] = y;
  }
  return out;
}

/** Finds the most recent rising or falling edge crossing of `level` within `searchLimit` samples. */
export function findTriggerCrossingIndex(
  values: ArrayLike<number>,
  mode: "rising" | "falling",
  level: number,
  searchLimit = 1500
): number {
  const len = values.length;
  if (len < 2) return -1;
  const floor = Math.max(1, len - Math.max(2, searchLimit));
  for (let i = len - 1; i >= floor; i--) {
    const prev = values[i - 1];
    const curr = values[i];
    if (!Number.isFinite(prev) || !Number.isFinite(curr)) continue;
    if (mode === "rising" && prev < level && curr >= level) return i;
    if (mode === "falling" && prev > level && curr <= level) return i;
  }
  return -1;
}

export interface StepResponseMetrics {
  riseTimeMs: number | null;
  settlingTimeMs: number | null;
  overshootPct: number;
  steadyStateError: number;
  stepSize: number;
}

/**
 * Computes closed-loop step response KPIs (10%→90% Rise Time, ±2% Settling Time,
 * Overshoot %, and Steady-State Error) on the latest setpoint step in [startIdx..endIdx].
 */
export function computeStepResponseMetrics(
  timestampsUs: ArrayLike<number>,
  setpoint: ArrayLike<number>,
  measured: ArrayLike<number>,
  startIdx = 0,
  endIdx = Math.min(timestampsUs.length, setpoint.length, measured.length) - 1
): StepResponseMetrics | null {
  const s = Math.max(0, startIdx);
  const e = Math.min(endIdx, timestampsUs.length - 1, setpoint.length - 1, measured.length - 1);
  if (e - s < 4) return null;

  let stepIdx = -1;
  for (let i = e; i > s; i--) {
    const cur = setpoint[i];
    const prev = setpoint[i - 1];
    if (Number.isFinite(cur) && Number.isFinite(prev) && Math.abs(cur - prev) > 2.0) {
      stepIdx = i;
      break;
    }
  }
  if (stepIdx < 0 || e - stepIdx < 3) return null;

  const y0 = measured[stepIdx - 1];
  const target = setpoint[stepIdx];
  if (!Number.isFinite(y0) || !Number.isFinite(target)) return null;
  const stepSize = target - y0;
  if (Math.abs(stepSize) < 2.0) return null;

  const dir = Math.sign(stepSize);
  const mag = Math.abs(stepSize);
  const t0 = timestampsUs[stepIdx];
  if (!Number.isFinite(t0)) return null;

  let t10: number | null = null;
  let t90: number | null = null;
  let maxExcursion = 0;

  for (let i = stepIdx; i <= e; i++) {
    const y = measured[i];
    const t = timestampsUs[i];
    if (!Number.isFinite(y) || !Number.isFinite(t)) continue;
    const progress = (y - y0) * dir;
    if (t10 === null && progress >= mag * 0.1) t10 = t;
    if (t90 === null && progress >= mag * 0.9) t90 = t;
    if (progress > maxExcursion) maxExcursion = progress;
  }

  const riseTimeMs = t10 !== null && t90 !== null && t90 >= t10 ? (t90 - t10) / 1000 : null;
  const overshootPct = Math.max(0, ((maxExcursion - mag) / mag) * 100);

  const band = Math.max(0.25, mag * 0.02);
  let lastOutside = -1;
  for (let i = stepIdx; i <= e; i++) {
    const y = measured[i];
    if (Number.isFinite(y) && Math.abs(y - target) > band) {
      lastOutside = i;
    }
  }
  const settlingTimeMs =
    lastOutside >= stepIdx && lastOutside < e && Number.isFinite(timestampsUs[lastOutside + 1])
      ? (timestampsUs[lastOutside + 1] - t0) / 1000
      : lastOutside < stepIdx
      ? 0
      : null;

  const lastY = measured[e];
  const steadyStateError = Number.isFinite(lastY) ? target - lastY : 0;

  return { riseTimeMs, settlingTimeMs, overshootPct, steadyStateError, stepSize };
}

export type ScopeMathMode = "off" | "err" | "deriv" | "abs";

export interface ChannelStats {
  min: number;
  max: number;
  avg: number;
  rms: number;
  p2p: number;
  count: number;
}

/** Computes true MIN, MAX, AVG, RMS, and Peak-to-Peak statistics over `values[startIdx..endIdx]`. */
export function computeChannelStats(
  values: ArrayLike<number>,
  startIdx = 0,
  endIdx = values.length - 1
): ChannelStats | null {
  const s = Math.max(0, startIdx);
  const e = Math.min(endIdx, values.length - 1);
  if (e < s) return null;
  let min = Infinity;
  let max = -Infinity;
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  for (let i = s; i <= e; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    if (v < min) min = v;
    if (v > max) max = v;
    sum += v;
    sumSq += v * v;
    count++;
  }
  if (count === 0) return null;
  return {
    min,
    max,
    avg: sum / count,
    rms: Math.sqrt(sumSq / count),
    p2p: max - min,
    count,
  };
}

/**
 * Computes a live derived Math Channel over `[startIdx..endIdx]`:
 * - `err`: Tracking Error (`Ch0 - Ch1`)
 * - `deriv`: Scaled numerical derivative (`d(Ch1)/dt * 0.05` for readable overlay)
 * - `abs`: Absolute magnitude (`|Ch1|`)
 */
export function computeMathChannel(
  timestampsUs: ArrayLike<number>,
  channels: ArrayLike<number>[],
  startIdx: number,
  endIdx: number,
  mode: ScopeMathMode
): number[] {
  if (mode === "off") return [];
  const ch1 = channels[1];
  const ch0 = channels[0];
  if (!ch1) return [];
  const s = Math.max(0, startIdx);
  const e = Math.min(endIdx, ch1.length - 1, timestampsUs.length - 1);
  if (e < s) return [];
  const out: number[] = new Array(e - s + 1);
  for (let i = s; i <= e; i++) {
    const v1 = ch1[i];
    if (!Number.isFinite(v1)) {
      out[i - s] = NaN;
      continue;
    }
    if (mode === "err") {
      const v0 = ch0?.[i];
      out[i - s] = Number.isFinite(v0) ? v0 - v1 : -v1;
    } else if (mode === "abs") {
      out[i - s] = Math.abs(v1);
    } else {
      const prevIdx = Math.max(s, i - 1);
      const dt = Math.max(1e-4, (timestampsUs[i] - timestampsUs[prevIdx]) / 1_000_000);
      const prevV = ch1[prevIdx];
      out[i - s] = Number.isFinite(prevV) ? ((v1 - prevV) / dt) * 0.05 : 0;
    }
  }
  return out;
}

export interface EventBookmark {
  id: string;
  label: string;
  tUs: number;
  color: string;
}

export interface PidDiagnosis {
  status: "optimal" | "warn" | "critical";
  headline: string;
  advice: string;
}

/**
 * Real-time closed-loop PID & Resonance Diagnostic Advisor (Betaflight Blackbox / control-theory rules).
 */
export function diagnosePidResponse(
  metrics: StepResponseMetrics | null,
  fftPeakHz = 0,
  fftProminenceDb = 0
): PidDiagnosis {
  if (fftProminenceDb >= 14 && fftPeakHz >= 45) {
    return {
      status: "critical",
      headline: `High-Freq Resonance (${fftPeakHz.toFixed(0)} Hz)`,
      advice: "Lower Kd by 15%, enable PT1 LPF, or click NOTCH C++ to add a Biquad Notch filter.",
    };
  }
  if (!metrics) {
    return {
      status: "optimal",
      headline: "Monitoring Closed-Loop",
      advice: "Enable AUTO STEP or click +KICK to evaluate step response overshoot & damping.",
    };
  }
  if (metrics.overshootPct >= 22) {
    return {
      status: "critical",
      headline: `Severe Overshoot (${metrics.overshootPct.toFixed(1)}%)`,
      advice: "Underdamped loop: increase Kd by 20–30% or reduce Kp by 15%.",
    };
  }
  if (metrics.overshootPct >= 10) {
    return {
      status: "warn",
      headline: `Moderate Overshoot (${metrics.overshootPct.toFixed(1)}%)`,
      advice: "Add slight derivative damping (raise Kd) or back off Kp by 5–10%.",
    };
  }
  if (Math.abs(metrics.steadyStateError) >= 1.8) {
    return {
      status: "warn",
      headline: `Steady-State Offset (${metrics.steadyStateError.toFixed(2)}°)`,
      advice: "Increase Ki to eliminate constant load droop and steady tracking error.",
    };
  }
  if (metrics.riseTimeMs !== null && metrics.riseTimeMs > 420) {
    return {
      status: "warn",
      headline: `Sluggish Rise (${metrics.riseTimeMs.toFixed(0)} ms)`,
      advice: "Overdamped response: increase Kp by 15–20% for snappier tracking.",
    };
  }
  return {
    status: "optimal",
    headline: `Locked-In Tune (OS ${metrics.overshootPct.toFixed(1)}%)`,
    advice: `Clean damping${metrics.riseTimeMs !== null ? ` · Tr ${metrics.riseTimeMs.toFixed(0)} ms` : ""}${metrics.settlingTimeMs !== null ? ` · Ts ${metrics.settlingTimeMs.toFixed(0)} ms` : ""}.`,
  };
}
