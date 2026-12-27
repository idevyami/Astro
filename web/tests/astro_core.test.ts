import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createComponent, createMcuBoard, Wire } from "../src/lab_parts";
import { auditLabCircuit, findConnectedBoardPin, generateSketchFromLab } from "../src/lab_sim";
import { lintEmbeddedCode } from "../src/linter";

function wire(fromUid: string, fromPin: string, toUid: string, toPin: string): Wire {
  return { id: `${fromUid}:${fromPin}->${toUid}:${toPin}`, fromUid, fromPin, toUid, toPin, color: "#38bdf8" };
}

test("lab_sim: traces series and parallel resistors accurately", () => {
  const mcu = createMcuBoard("esp32", 0, 0);
  const led = createComponent("led", 100, 0, 1);
  const r1 = createComponent("resistor", 50, 0, 2);
  r1.props.ohms = 470;
  const r2 = createComponent("resistor", 50, 40, 3);
  r2.props.ohms = 470;

  const wires = [
    wire("mcu-board", "GPIO 2", r1.uid, "A"),
    wire(r1.uid, "B", led.uid, "ANODE"),
    wire("mcu-board", "GPIO 2", r2.uid, "A"),
    wire(r2.uid, "B", led.uid, "ANODE"),
  ];

  const conn = findConnectedBoardPin([mcu, led, r1, r2], wires, led.uid, "ANODE");
  assert.ok(conn, "LED anode should trace back to GPIO 2");
  assert.equal(conn.boardPin.gpio, 2);
  assert.ok(Math.abs(conn.seriesOhms - 235) < 0.01, `Expected 235Ω parallel eq, got ${conn.seriesOhms}`);
});

test("lab_sim: recognizes cathode-side current limiting resistor on LED", () => {
  const mcu = createMcuBoard("esp32", 0, 0);
  const led = createComponent("led", 100, 0, 1);
  led.props.color = "#f43f5e"; // Red Vf=2.0V
  const res = createComponent("resistor", 100, 60, 2);
  res.props.ohms = 220;

  const wires = [
    wire("mcu-board", "GPIO 2", led.uid, "ANODE"),
    wire(led.uid, "GND", res.uid, "A"),
    wire(res.uid, "B", "mcu-board", "GND"),
  ];

  const audits = auditLabCircuit([mcu, led, res], wires);
  assert.ok(!audits.some((a) => a.level === "warn" && a.msg.includes("NO current-limiting resistor")));
  const expectedMa = ((3.3 - 2.0) / 220) * 1000;
  assert.ok(Math.abs((led.state.currentMa || 0) - expectedMa) < 0.2);
});

test("lab_sim: detects pin collisions on Arduino Uno and ESP32-S3", () => {
  const uno = createMcuBoard("uno", 0, 0);
  const led1 = createComponent("led", 100, 0, 1);
  const led2 = createComponent("led", 100, 80, 2);
  const wires = [
    wire("mcu-board", "D9~", led1.uid, "ANODE"),
    wire("mcu-board", "D9~", led2.uid, "ANODE"),
  ];
  const audits = auditLabCircuit([uno, led1, led2], wires);
  assert.ok(audits.some((a) => a.level === "err" && a.msg.includes("Pin Collision on D9~")));

  const s3 = createMcuBoard("esp32s3", 0, 0);
  const s3Audits = auditLabCircuit([s3, led1, led2], [
    wire("mcu-board", "GPIO 10", led1.uid, "ANODE"),
    wire("mcu-board", "GPIO 10", led2.uid, "ANODE"),
  ]);
  assert.ok(s3Audits.some((a) => a.level === "err" && a.msg.includes("Pin Collision on GPIO 10")));
  const s3Gpio12 = auditLabCircuit([s3, led1], [wire("mcu-board", "GPIO 12", led1.uid, "ANODE")]);
  assert.ok(!s3Gpio12.some((a) => a.msg.includes("Strapping Pin GPIO 12")), "GPIO 12 is not a strapping pin on ESP32-S3");
});

test("lab_sim: generateSketchFromLab uses board-aware pins and deduplicates Wire.begin", () => {
  const s3 = createMcuBoard("esp32s3", 0, 0);
  const oled = createComponent("oled", 100, 0, 1);
  const imu = createComponent("mpu6050", 100, 100, 2);
  const us = createComponent("ultrasonic", 200, 0, 3);
  const sketchS3 = generateSketchFromLab([s3, oled, imu, us], []);
  assert.equal((sketchS3.match(/Wire\.begin\(/g) || []).length, 1, "Wire.begin should appear once");
  assert.ok(sketchS3.includes("Wire.begin(8, 9);"));
  assert.ok(sketchS3.includes("pulseIn("));

  const uno = createMcuBoard("uno", 0, 0);
  const pot = createComponent("pot", 100, 0, 1);
  const sketchUno = generateSketchFromLab([uno, pot], []);
  assert.ok(sketchUno.includes("#define POT_1_PIN A0"), "Uno pot fallback must be A0");
});

test("linter: ignores braces inside strings/block comments when tracking void loop()", () => {
  const code = `
void loop() {
  Serial.println("closing brace } inside string");
  /* block comment } */
  delay(250);
}
`;
  const issues = lintEmbeddedCode(code, "esp32");
  assert.ok(issues.some((i) => i.rule === "blocking-delay"), "Should catch delay(250) inside loop()");
});

test("linter: applies board-specific ESP32-S3 strapping/ADC2 rules and catches missing IRAM_ATTR", () => {
  const s3Code = `
#include <WiFi.h>
void onPulse() {}
void setup() {
  pinMode(12, OUTPUT);
  pinMode(45, OUTPUT);
  attachInterrupt(4, onPulse, RISING);
}
void loop() {
  int v = analogRead(14);
}
`;
  const issues = lintEmbeddedCode(s3Code, "esp32s3");
  assert.ok(!issues.some((i) => i.id.includes("-12")), "GPIO 12 is not a strapping pin on ESP32-S3");
  assert.ok(issues.some((i) => i.rule === "esp32-strapping-pin" && i.title.includes("45")));
  assert.ok(issues.some((i) => i.rule === "esp32-adc2-wifi"));
  const iram = issues.find((i) => i.rule === "isr-missing-iram");
  assert.ok(iram && iram.applyFix);
  const fixed = iram.applyFix!(s3Code);
  assert.ok(fixed.includes("void IRAM_ATTR onPulse("));
});

test("composer: generateComposerSketch emits global objects, board-aware Servo header & I2C pins", async () => {
  const { generateComposerSketch, auditWiring } = await import("../src/composer");
  const placed = [
    { uid: "p1", partId: "mpu6050", pins: { SDA: "GPIO 8", SCL: "GPIO 9" }, i2cAddr: "0x68" },
    { uid: "p2", partId: "sg90", pins: { PWM: "GPIO 11" } },
  ];
  const s3Sketch = generateComposerSketch(placed, "esp32s3");
  assert.ok(s3Sketch.includes("Adafruit_MPU6050 mpu_0;"));
  assert.ok(s3Sketch.includes("Servo servo_1;"));
  assert.ok(s3Sketch.includes("#include <ESP32Servo.h>"));
  assert.ok(s3Sketch.includes("Wire.begin(8, 9);"));

  const unoSketch = generateComposerSketch([{ uid: "p3", partId: "sg90", pins: { PWM: "D9" } }], "uno");
  assert.ok(unoSketch.includes("#include <Servo.h>"));
  assert.ok(!unoSketch.includes("Wire.begin("), "Should omit Wire.begin when no I2C parts are placed");

  const { audits } = auditWiring(
    [
      { uid: "a", partId: "mpu6050", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
      { uid: "b", partId: "mpu6050", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
    ],
    "esp32"
  );
  assert.ok(audits.some((a) => a.level === "error" && a.title.includes("I2C Address Collision")));
});

test("ai_panel: parseAiChatResponse rejects non-OK HTTP, malformed JSON, and empty replies", async () => {
  const { parseAiChatResponse } = await import("../src/ai_panel");

  const makeRes = (ok: boolean, status: number, body: string, statusText = "") => ({
    ok,
    status,
    statusText,
    text: async () => body,
  });

  const httpErr = await parseAiChatResponse(makeRes(false, 502, "Bad Gateway", "Bad Gateway"));
  assert.equal(httpErr.ok, false);
  assert.ok(httpErr.error?.includes("HTTP 502"));

  const httpJsonErr = await parseAiChatResponse(makeRes(false, 409, JSON.stringify({ error: "Build busy" })));
  assert.equal(httpJsonErr.ok, false);
  assert.equal(httpJsonErr.error, "Build busy");

  const badJson = await parseAiChatResponse(makeRes(true, 200, "<html>not json</html>"));
  assert.equal(badJson.ok, false);
  assert.ok(badJson.error?.includes("Invalid JSON"));

  const emptyReply = await parseAiChatResponse(makeRes(true, 200, JSON.stringify({ ok: true, reply: "   ", actions: [] })));
  assert.equal(emptyReply.ok, false);
  assert.ok(emptyReply.error?.includes("Empty reply"));

  const valid = await parseAiChatResponse(
    makeRes(
      true,
      200,
      JSON.stringify({
        ok: true,
        reply: "Patched PID loop.",
        actions: [{ tool: "compile_sketch", args: {}, summary: "Compile", requires_approval: false }],
        latency_ms: 85,
      })
    )
  );
  assert.equal(valid.ok, true);
  assert.equal(valid.reply, "Patched PID loop.");
  assert.equal(valid.actions.length, 1);
  assert.equal(valid.latency_ms, 85);
});

test("csv_import: validates size limit, empty files, incomplete columns, and NaN rows", async () => {
  const { parseTelemetryCsv, validateCsvFileSize, MAX_CSV_BYTES } = await import("../src/csv_import");

  assert.equal(validateCsvFileSize(0).ok, false);
  assert.equal(validateCsvFileSize(MAX_CSV_BYTES + 1).ok, false);
  assert.equal(validateCsvFileSize(1024).ok, true);

  assert.equal(parseTelemetryCsv("").ok, false);
  assert.equal(parseTelemetryCsv("timestamp_us,ch1\n").ok, false);
  assert.equal(parseTelemetryCsv("only_one_col\n1000\n").ok, false);

  const allBad = parseTelemetryCsv("timestamp_us,Set,Meas\n1000,10.0\n2000,NaN,20.0\n3000,10.0,Infinity\n");
  assert.equal(allBad.ok, false);

  const mixed = parseTelemetryCsv(
    "timestamp_us,Set,Meas\n1000,35.0,34.5\n2000,35.0\n3000,35.0,NaN\n4000,35.0,35.1\n"
  );
  assert.equal(mixed.ok, true);
  if (mixed.ok) {
    assert.deepEqual(mixed.channelNames, ["Set", "Meas"]);
    assert.deepEqual(mixed.timestamps, [1000, 4000]);
    assert.deepEqual(mixed.channelBuffers[0], [35.0, 35.0]);
    assert.deepEqual(mixed.channelBuffers[1], [34.5, 35.1]);
    assert.equal(mixed.skippedRows, 2);
  }
});

test("fft: computeFftSpectrum sanitizes NaN/Infinity samples and guards edge sizes", async () => {
  const { computeFftSpectrum, normalizeFftSize } = await import("../src/fft");

  assert.equal(normalizeFftSize(0), 4);
  assert.equal(normalizeFftSize(Number.NaN), 4);
  assert.equal(normalizeFftSize(100), 128);

  const n = 256;
  const fs = 1000;
  const targetHz = 50;
  const samples: number[] = [];
  const timestamps: number[] = [];
  for (let i = 0; i < n; i++) {
    timestamps.push(i * 1000); // 1000 us = 1 kHz
    samples.push(Math.sin((2 * Math.PI * targetHz * i) / fs));
  }
  // Inject NaN and Infinity samples
  samples[10] = Number.NaN;
  samples[42] = Number.POSITIVE_INFINITY;
  samples[99] = Number.NEGATIVE_INFINITY;

  const spec = computeFftSpectrum(samples, timestamps, n);
  assert.ok(spec, "FFT spectrum should be computed");
  assert.equal(spec.sanitizedSamples, 3);
  assert.ok(Number.isFinite(spec.peakFreq));
  assert.ok(Number.isFinite(spec.peakDb));
  assert.ok(Math.abs(spec.peakFreq - targetHz) < 6, `Expected peak near ${targetHz} Hz, got ${spec.peakFreq}`);
  for (let k = 0; k < spec.binsDb.length; k++) {
    assert.ok(Number.isFinite(spec.binsDb[k]), `bin ${k} must be finite`);
  }

  // All-NaN input and non-finite timestamps must still yield finite output
  const allNan = computeFftSpectrum(
    new Array(16).fill(Number.NaN),
    new Array(16).fill(Number.NaN),
    16
  );
  assert.ok(allNan);
  assert.equal(allNan.sampleRate, 1000);
  assert.ok(Number.isFinite(allNan.peakDb));
  assert.ok(Number.isFinite(allNan.peakFreq));
});

test("protocol: decodeWsBatch rejects truncated buffers, invalid channel counts, and non-finite quats", async () => {
  const { decodeWsBatch } = await import("../src/protocol");

  // Truncated buffer claiming 10 samples of 2 channels (needs 4 + 10*16 = 164 bytes)
  const trunc = new ArrayBuffer(20);
  const tv = new DataView(trunc);
  tv.setUint16(0, 10, true);
  tv.setUint8(2, 2);
  tv.setUint8(3, 0);
  assert.equal(decodeWsBatch(trunc), null);

  // Excessive channelCount (> 8)
  const badCh = new ArrayBuffer(128);
  const bv = new DataView(badCh);
  bv.setUint16(0, 1, true);
  bv.setUint8(2, 99);
  bv.setUint8(3, 0);
  assert.equal(decodeWsBatch(badCh), null);

  // Invalid quat flag (2)
  const badFlag = new ArrayBuffer(64);
  const fv = new DataView(badFlag);
  fv.setUint16(0, 1, true);
  fv.setUint8(2, 1);
  fv.setUint8(3, 2);
  assert.equal(decodeWsBatch(badFlag), null);

  // Valid 1-frame batch with NaN quaternion -> decodes channels, drops invalid lastQuat
  const validBuf = new ArrayBuffer(4 + 8 + 4 + 16);
  const vv = new DataView(validBuf);
  vv.setUint16(0, 1, true);
  vv.setUint8(2, 1);
  vv.setUint8(3, 1);
  vv.setFloat64(4, 12345, true);
  vv.setFloat32(12, 42.5, true);
  vv.setFloat32(16, Number.NaN, true);
  vv.setFloat32(20, 0, true);
  vv.setFloat32(24, 0, true);
  vv.setFloat32(28, 0, true);
  const decoded = decodeWsBatch(validBuf);
  assert.ok(decoded);
  assert.equal(decoded.count, 1);
  assert.equal(decoded.timestamps[0], 12345);
  assert.ok(Math.abs(decoded.channels[0][0] - 42.5) < 1e-4);
  assert.equal(decoded.lastQuat, null);
});

test("net_utils: escapes XSS, guards NaN formatting, computes backoff, and handles 409 Conflict", async () => {
  const { escapeHtml, safeFixed, computeReconnectDelayMs, parseBuildResponse, BUILD_CONFLICT_MESSAGE } = await import(
    "../src/net_utils"
  );

  assert.equal(escapeHtml(`<img src="x" onerror='alert(1)'>&`), "&lt;img src=&quot;x&quot; onerror=&#39;alert(1)&#39;&gt;&amp;");
  assert.equal(safeFixed(Number.NaN, 2, "—"), "—");
  assert.equal(safeFixed(Number.POSITIVE_INFINITY, 1, "0.0"), "0.0");
  assert.equal(safeFixed(12.345, 2), "12.35");

  const d0 = computeReconnectDelayMs(0, 1000, 15000, 0.2, () => 0);
  const d3 = computeReconnectDelayMs(3, 1000, 15000, 0.2, () => 0);
  const d10 = computeReconnectDelayMs(10, 1000, 15000, 0.2, () => 0);
  assert.equal(d0, 1000);
  assert.equal(d3, 8000);
  assert.equal(d10, 15000);

  const makeRes = (ok: boolean, status: number, body: string) => ({
    ok,
    status,
    text: async () => body,
  });

  const conflict = await parseBuildResponse(
    makeRes(false, 409, JSON.stringify({ success: false, stderr: "Busy" }))
  );
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  assert.equal(conflict.message, BUILD_CONFLICT_MESSAGE);

  const badJson = await parseBuildResponse(makeRes(true, 200, "<html>502</html>"));
  assert.equal(badJson.ok, false);
  assert.ok(badJson.message.includes("Invalid JSON"));

  const httpErr = await parseBuildResponse(makeRes(false, 500, "Internal failure"));
  assert.equal(httpErr.ok, false);
  assert.equal(httpErr.message, "Internal failure");

  const okRes = await parseBuildResponse(
    makeRes(
      true,
      200,
      JSON.stringify({ success: true, toolchain_found: true, command: "arduino-cli", stdout: "ok", stderr: "", duration_ms: 42 })
    )
  );
  assert.equal(okRes.ok, true);
  assert.equal(okRes.result.duration_ms, 42);
});

test("cancellation UX: responses preserve cancelled state and toolchain/library modals expose cancel controls", async () => {
  const { parseBuildResponse, isCancelledBuildResult } = await import("../src/net_utils");
  const makeRes = (ok: boolean, status: number, body: string) => ({
    ok,
    status,
    text: async () => body,
  });
  const cancelled = await parseBuildResponse(
    makeRes(
      true,
      200,
      JSON.stringify({
        success: false,
        toolchain_found: true,
        command: "arduino-cli core install esp32:esp32",
        stdout: "",
        stderr: "Operation cancelled by user.",
        duration_ms: 12,
        error_kind: "cancelled",
      })
    )
  );
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.result.error_kind, "cancelled");
  assert.equal(isCancelledBuildResult(cancelled.result), true);
  assert.equal(isCancelledBuildResult({ error_kind: "timeout" }), false);

  const main = readFileSync("src/main.ts", "utf8");
  const lib = readFileSync("src/lib_manager.ts", "utf8");
  const html = readFileSync("index.html", "utf8");
  assert.ok(main.includes("btn-toolchain-cancel"));
  assert.ok(main.includes("requestBuildCancel"));
  assert.ok(main.includes("btn-custom-lib-cancel"));
  assert.ok(lib.includes("btn-lib-cancel-install"));
  assert.ok(lib.includes("onCancelBackend"));
  assert.ok(html.includes("btn-custom-lib-cancel"));
});

test("viewport3d: parseStlGeometry and parseObjGeometry sanitize NaN and enforce limits", async () => {
  const { parseStlGeometry, parseObjGeometry, MAX_MODEL_TRIANGLES } = await import("../src/viewport3d");

  // Binary STL with 2 triangles: first valid, second contains NaN
  const binBuf = new ArrayBuffer(84 + 2 * 50);
  const dv = new DataView(binBuf);
  dv.setUint32(80, 2, true);
  // Tri 0: (0,0,0), (1,0,0), (0,1,0)
  dv.setFloat32(84 + 12, 0, true); dv.setFloat32(84 + 16, 0, true); dv.setFloat32(84 + 20, 0, true);
  dv.setFloat32(84 + 24, 1, true); dv.setFloat32(84 + 28, 0, true); dv.setFloat32(84 + 32, 0, true);
  dv.setFloat32(84 + 36, 0, true); dv.setFloat32(84 + 40, 1, true); dv.setFloat32(84 + 44, 0, true);
  // Tri 1: has NaN
  const off1 = 84 + 50;
  dv.setFloat32(off1 + 12, Number.NaN, true);
  const binGeom = parseStlGeometry(binBuf);
  assert.equal(binGeom.getAttribute("position").count, 3, "NaN binary triangle must be skipped");
  binGeom.dispose();

  // ASCII STL with 1 valid + 1 Infinity triangle
  const asciiStl = `solid test
facet normal 0 0 1
  outer loop
    vertex 0 0 0
    vertex 1 0 0
    vertex 0 1 0
  endloop
endfacet
facet normal 0 0 1
  outer loop
    vertex Infinity 0 0
    vertex 1 0 0
    vertex 0 1 0
  endloop
endfacet
endsolid test`;
  const asciiGeom = parseStlGeometry(new TextEncoder().encode(asciiStl).buffer);
  assert.equal(asciiGeom.getAttribute("position").count, 3, "Non-finite ASCII triangle must be skipped");
  asciiGeom.dispose();

  // Excessive triangle header in binary STL (size matched would be > MAX_MODEL_BYTES, test empty rejection)
  assert.throws(() => parseStlGeometry(new ArrayBuffer(0)), /Empty STL/);
  assert.throws(() => parseObjGeometry(""), /Empty OBJ/);

  // Valid OBJ
  const objGeom = parseObjGeometry("v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 3 4\n");
  assert.equal(objGeom.getAttribute("position").count, 6, "Quad face should triangulate into 2 triangles (6 verts)");
  objGeom.dispose();
  assert.ok(MAX_MODEL_TRIANGLES >= 100_000);
});

test("linter: ignores void loop() forward declaration, computes exact ISR line, and checks multiple calls per line", () => {
  const code = `void loop();
void setup() {
  delay(500);
  pinMode(12, OUTPUT); pinMode(34, OUTPUT);
}
void onTick() {}
void loop() {
  attachInterrupt(4, onTick, RISING);
}
`;
  const issues = lintEmbeddedCode(code, "esp32");
  assert.ok(!issues.some((i) => i.rule === "blocking-delay"), "delay(500) inside setup() must not trigger after forward decl");
  assert.ok(issues.some((i) => i.rule === "esp32-strapping-pin" && i.title.includes("12")));
  assert.ok(issues.some((i) => i.rule === "esp32-input-only" && i.title.includes("34")));
  const iram = issues.find((i) => i.rule === "isr-missing-iram");
  assert.ok(iram);
  assert.equal(iram.line, 6, "ISR function is on line 6");
});

test("lab_sim: guards NaN resistor ohms and deduplicates multiple NeoPixels/OLEDs in generated sketch", () => {
  const mcu = createMcuBoard("esp32", 0, 0);
  const r = createComponent("resistor", 50, 0, 1);
  r.props.ohms = Number.NaN;
  const led = createComponent("led", 100, 0, 2);
  const conn = findConnectedBoardPin(
    [mcu, r, led],
    [wire("mcu-board", "GPIO 2", r.uid, "A"), wire(r.uid, "B", led.uid, "ANODE")],
    led.uid,
    "ANODE"
  );
  assert.ok(conn);
  assert.equal(conn.seriesOhms, 220, "NaN resistor must fall back to 220Ω");

  const neo1 = createComponent("neopixel", 50, 50, 3);
  const neo2 = createComponent("neopixel", 50, 100, 4);
  const sketch = generateSketchFromLab([mcu, neo1, neo2], []);
  assert.ok(sketch.includes("NEO_1_PIN") && sketch.includes("NEO_2_PIN"));
  assert.ok(sketch.includes("leds_1") && sketch.includes("leds_2"));
});

test("csv_import: parses RFC-4180 quoted headers with commas, escaped quotes, and UTF-8 BOM", async () => {
  const { parseTelemetryCsv, splitCsvRow } = await import("../src/csv_import");

  assert.deepEqual(splitCsvRow(`timestamp_us,"Motor, ""A""",Curr`), ["timestamp_us", `Motor, "A"`, "Curr"]);

  const csv = `\uFEFFtimestamp_us,"Motor, ""A""",Curr\n1000,12.5,1.2\n2000,13.0,1.4\n`;
  const parsed = parseTelemetryCsv(csv);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.deepEqual(parsed.channelNames, [`Motor, "A"`, "Curr"]);
    assert.deepEqual(parsed.timestamps, [1000, 2000]);
    assert.deepEqual(parsed.channelBuffers[0], [12.5, 13.0]);
    assert.deepEqual(parsed.channelBuffers[1], [1.2, 1.4]);
    assert.equal(parsed.skippedRows, 0);
  }
});

test("lab_parts & lab_sim: expanded 31-part catalog, Teensy 4.1, I2C collision audit, and drone stack codegen", async () => {
  const { LAB_CATALOG } = await import("../src/lab_parts");
  assert.ok(LAB_CATALOG.length >= 31, `Expected >= 31 parts, got ${LAB_CATALOG.length}`);
  const cats = new Set(LAB_CATALOG.map((c) => c.category));
  for (const expected of ["PASSIVE", "POWER", "DISPLAY", "INPUT", "SENSOR", "ACTUATOR", "COMMS"]) {
    assert.ok(cats.has(expected as any), `Missing category ${expected}`);
  }

  const teensy = createMcuBoard("teensy41", 0, 0);
  const ina = createComponent("ina219", 100, 0, 1);
  const pca = createComponent("pca9685", 100, 100, 2);
  const auditsConflict = auditLabCircuit([teensy, ina, pca], []);
  assert.ok(
    auditsConflict.some((a) => a.level === "err" && a.msg.includes("I2C Address Collision (0X40)")),
    "Expected I2C collision on 0x40 between INA219 and PCA9685"
  );

  pca.props.i2cAddr = "0x41";
  const auditsClean = auditLabCircuit([teensy, ina, pca], []);
  assert.ok(!auditsClean.some((a) => a.level === "err"));

  const tof = createComponent("vl53l0x", 200, 0, 3);
  const baro = createComponent("bme280", 200, 100, 4);
  const mag = createComponent("as5600", 300, 0, 5);
  const can = createComponent("can_mcp2515", 300, 100, 6);
  const rf = createComponent("nrf24", 400, 0, 7);
  const sketch = generateSketchFromLab([teensy, ina, pca, tof, baro, mag, can, rf], []);
  assert.ok(sketch.includes("#include <Adafruit_INA219.h>"));
  assert.ok(sketch.includes("#include <Adafruit_PWMServoDriver.h>"));
  assert.ok(sketch.includes("#include <Adafruit_VL53L0X.h>"));
  assert.ok(sketch.includes("#include <Adafruit_BME280.h>"));
  assert.ok(sketch.includes("#include <AS5600.h>"));
  assert.ok(sketch.includes("#include <mcp_can.h>"));
  assert.ok(sketch.includes("#include <RF24.h>"));
  assert.equal((sketch.match(/Wire\.begin\(/g) || []).length, 1, "Wire.begin must only be emitted once");
});

test("lab_parts: normalizeRotation & getPinWorldPosition compute exact rotated pin coordinates", async () => {
  const { normalizeRotation, getPinWorldPosition } = await import("../src/lab_parts");

  assert.equal(normalizeRotation(0), 0);
  assert.equal(normalizeRotation(90), 90);
  assert.equal(normalizeRotation(180), 180);
  assert.equal(normalizeRotation(270), 270);
  assert.equal(normalizeRotation(360), 0);
  assert.equal(normalizeRotation(-90), 270);
  assert.equal(normalizeRotation(450), 90);
  assert.equal(normalizeRotation(Number.NaN), 0);

  // Resistor: w=112, h=48, center=(56, 24), Pin A=(6, 24), Pin B=(106, 24)
  const r = createComponent("resistor", 100, 200, 1);
  assert.deepEqual(getPinWorldPosition(r, "A"), { x: 106, y: 224 });
  assert.deepEqual(getPinWorldPosition(r, "B"), { x: 206, y: 224 });

  // 90° clockwise around (56, 24): dx=-50, dy=0 -> rx=0, ry=-50 => (156, 174)
  r.rotation = 90;
  assert.deepEqual(getPinWorldPosition(r, "A"), { x: 156, y: 174 });
  assert.deepEqual(getPinWorldPosition(r, "B"), { x: 156, y: 274 });

  // 180° around (56, 24): Pin A & B swap sides
  r.rotation = 180;
  assert.deepEqual(getPinWorldPosition(r, "A"), { x: 206, y: 224 });
  assert.deepEqual(getPinWorldPosition(r, "B"), { x: 106, y: 224 });

  // 270° around (56, 24): Pin A goes to bottom (156, 274), Pin B to top (156, 174)
  r.rotation = 270;
  assert.deepEqual(getPinWorldPosition(r, "A"), { x: 156, y: 274 });
  assert.deepEqual(getPinWorldPosition(r, "B"), { x: 156, y: 174 });
});

test("lab_parts: serializeLabDiagram & parseLabDiagram preserve rotation, props, and wires", async () => {
  const { serializeLabDiagram, parseLabDiagram } = await import("../src/lab_parts");

  const mcu = createMcuBoard("teensy41", 300, 50);
  mcu.rotation = 90; // MCU must always serialize & parse back as 0°
  const res = createComponent("resistor", 100, 120, 1);
  res.rotation = 90;
  res.props.ohms = 330;
  const led = createComponent("led", 200, 120, 2);
  led.rotation = 270;
  led.props.color = "#22c55e";

  const wires = [
    wire("mcu-board", "D2/PWM", res.uid, "A"),
    wire(res.uid, "B", led.uid, "ANODE"),
  ];

  const exported = serializeLabDiagram("teensy41", [mcu, res, led], wires);
  assert.equal(exported.board, "teensy41");
  assert.equal(exported.parts.find((p) => p.uid === "mcu-board")?.rotation, 0);
  assert.equal(exported.parts.find((p) => p.uid === res.uid)?.rotation, 90);
  assert.equal(exported.parts.find((p) => p.uid === led.uid)?.rotation, 270);

  const roundTrip = parseLabDiagram(JSON.parse(JSON.stringify(exported)));
  assert.equal(roundTrip.board, "teensy41");
  assert.equal(roundTrip.skippedParts, 0);
  assert.equal(roundTrip.skippedWires, 0);
  assert.equal(roundTrip.parts.find((p) => p.uid === "mcu-board")?.rotation, 0);
  assert.equal(roundTrip.parts.find((p) => p.uid === res.uid)?.rotation, 90);
  assert.equal(roundTrip.parts.find((p) => p.uid === res.uid)?.props.ohms, 330);
  assert.equal(roundTrip.parts.find((p) => p.uid === led.uid)?.rotation, 270);
  assert.equal(roundTrip.wires.length, 2);
});

test("composer & part_visuals: synced BME280, INA219, MCP2515, LM2596 catalog & PCB SVG visuals", async () => {
  const { COMPOSER_CATALOG, generateComposerSketch } = await import("../src/composer");
  const { renderPartIllustration, renderWireHarnessSvg } = await import("../src/part_visuals");

  const ids = new Set(COMPOSER_CATALOG.map((c) => c.id));
  for (const id of ["bme280", "ina219", "mcp2515", "lm2596", "pca9685"]) {
    assert.ok(ids.has(id), `Expected ${id} in COMPOSER_CATALOG`);
  }

  const sketch = generateComposerSketch(
    [
      { uid: "b1", partId: "bme280", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x76" },
      { uid: "c1", partId: "mcp2515", pins: { CS: "GPIO 5", SCK: "GPIO 18", MOSI: "GPIO 23", MISO: "GPIO 19" } },
      { uid: "p1", partId: "lm2596", pins: { VOUT: "VIN (5V)", GND: "GND" } },
    ],
    "esp32"
  );
  assert.ok(sketch.includes("#include <Adafruit_BME280.h>"));
  assert.ok(sketch.includes("Adafruit_BME280 bme_0;"));
  assert.ok(sketch.includes("MCP_CAN can_1(5);"));
  assert.ok(sketch.includes("Wire.begin(21, 22);"));

  for (const [id, token] of [
    ["bme280", "BME280"],
    ["ina219", "INA219"],
    ["mcp2515", "MCP2515"],
    ["lm2596", "LM2596"],
  ] as const) {
    const svg = renderPartIllustration(id);
    assert.ok(svg.includes("<svg") && svg.includes(token), `Expected dedicated PCB SVG for ${id}`);
  }
  const harness = renderWireHarnessSvg("BME280 Barometer", "esp32", [
    ["VCC", "3.3V"],
    ["SDA", "GPIO 21"],
  ]);
  assert.ok(harness.includes("BME280 HEADER") && harness.includes("GPIO 21"));
});

test("lab_parts: all 8 MCU boards (including Nano, Mega, Pico, STM32) build pins, SVG, and round-trip diagrams", async () => {
  const { renderPartBodySvg, serializeLabDiagram, parseLabDiagram } = await import("../src/lab_parts");
  const allBoards = ["esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32"] as const;

  for (const b of allBoards) {
    const mcu = createMcuBoard(b, 200, 40);
    assert.equal(mcu.type, b);
    assert.ok(mcu.pins.length >= 20, `${b} should have >= 20 pins`);
    const svg = renderPartBodySvg(mcu, true, false);
    assert.ok(svg.includes("<rect"), `${b} SVG should render PCB body`);

    const exported = serializeLabDiagram(b, [mcu], []);
    const restored = parseLabDiagram(exported);
    assert.equal(restored.board, b, `parseLabDiagram must preserve ${b}`);
    assert.equal(restored.parts[0].type, b);
  }
});

test("linter & composer: board-specific rules for Nano, Pico (RP2040), and STM32 Blue Pill", async () => {
  const { auditWiring, generateComposerSketch } = await import("../src/composer");

  // Nano A6/A7 analog-only + UART0 conflict
  const nanoIssues = lintEmbeddedCode("void setup(){ Serial.begin(115200); pinMode(A6, OUTPUT); digitalWrite(1, HIGH); }", "nano");
  assert.ok(nanoIssues.some((i) => i.rule === "nano-analog-only"));
  assert.ok(nanoIssues.some((i) => i.rule === "avr-uart0-conflict"));

  // Pico invalid ADC pin
  const picoIssues = lintEmbeddedCode("void loop(){ int v = analogRead(12); int ok = analogRead(26); }", "pico");
  assert.ok(picoIssues.some((i) => i.rule === "pico-invalid-adc" && i.title.includes("GP12")));
  assert.ok(!picoIssues.some((i) => i.title.includes("GP26")));

  // STM32 USB-CAN & PC13 current limit
  const stmIssues = lintEmbeddedCode("void setup(){ pinMode(PA12, OUTPUT); pinMode(PC13, OUTPUT); }", "stm32");
  assert.ok(stmIssues.some((i) => i.rule === "stm32-usb-can-conflict"));
  assert.ok(stmIssues.some((i) => i.rule === "stm32-pc13-limit"));

  // Composer 3.3V logic hazard on Pico + board-specific I2C init
  const picoAudit = auditWiring([{ uid: "u1", partId: "hcsr04", pins: { TRIG: "GP6", ECHO: "GP7" } }], "pico");
  assert.ok(picoAudit.audits.some((a) => a.level === "error" && a.title.includes("5V → 3.3V Logic Hazard")));

  const picoSketch = generateComposerSketch([{ uid: "i1", partId: "mpu6050", pins: { SDA: "GP4", SCL: "GP5" } }], "pico");
  assert.ok(picoSketch.includes("Wire.setSDA(4); Wire.setSCL(5); Wire.begin();"));

  const stmSketch = generateComposerSketch([{ uid: "i2", partId: "bme280", pins: { SDA: "PB7", SCL: "PB6" } }], "stm32");
  assert.ok(stmSketch.includes("Wire.setSDA(PB7); Wire.setSCL(PB6); Wire.begin();"));
});

test("lab_sim, fft & oscilloscope: VCD export, FFT Notch Filter Advisor, and Step Response KPIs", async () => {
  const { exportLogicChannelsToVcd } = await import("../src/lab_sim");
  const { computeFftSpectrum, findTopSpectralPeaks } = await import("../src/fft");
  const { computeStepResponseMetrics } = await import("../src/oscilloscope");

  // 1. IEEE-1364 VCD Export
  const chs = new Map([
    ["GPIO 18", { label: "GPIO 18", color: "#38bdf8", samples: [0, 1, 1, 0], voltage: 3.3 }],
    ["GPIO 2", { label: "GPIO 2", color: "#34d399", samples: [1, 1, 0, 0], voltage: 0 }],
  ]);
  const vcd = exportLogicChannelsToVcd(chs, 50);
  assert.ok(vcd.includes("$timescale 1ms $end"));
  assert.ok(vcd.includes("$var wire 1 ! GPIO_18 $end"));
  assert.ok(vcd.includes("$dumpvars"));
  assert.ok(vcd.includes("#50") && vcd.includes("#100"));

  // 2. FFT Top-3 Peaks + Auto Notch Filter Advisor on 150 Hz + 300 Hz harmonic signal
  const n = 512;
  const fs = 1000;
  const ts: number[] = [];
  const sig: number[] = [];
  for (let i = 0; i < n; i++) {
    ts.push(i * 1000);
    sig.push(8.0 * Math.sin((2 * Math.PI * 150 * i) / fs) + 3.0 * Math.sin((2 * Math.PI * 300 * i) / fs));
  }
  const spec = computeFftSpectrum(sig, ts, n);
  assert.ok(spec);
  const { peaks, notch } = findTopSpectralPeaks(spec.binsDb, spec.sampleRate, n, 3);
  assert.ok(peaks.length >= 2, `Expected >= 2 harmonic peaks, got ${peaks.length}`);
  assert.ok(Math.abs(peaks[0].freqHz - 150) < 5, `Expected F1 near 150 Hz, got ${peaks[0].freqHz}`);
  assert.ok(Math.abs(peaks[1].freqHz - 300) < 5, `Expected F2 near 300 Hz, got ${peaks[1].freqHz}`);
  assert.ok(notch, "Expected Auto Notch recommendation for strong 150 Hz resonance");
  assert.ok(Math.abs(notch.centerHz - 150) < 5);

  // 3. Step Response Metrics (0 -> 100 step with 10% overshoot and settling)
  const stepTs = [0, 10_000, 20_000, 30_000, 40_000, 50_000, 60_000, 70_000];
  const sp = [0, 100, 100, 100, 100, 100, 100, 100];
  const meas = [0, 5, 15, 95, 110, 101, 100.5, 100.2];
  const m = computeStepResponseMetrics(stepTs, sp, meas);
  assert.ok(m, "Step response metrics should be computed");
  assert.equal(m.riseTimeMs, 10, "Rise time 10%->90% is 20ms->30ms = 10ms");
  assert.ok(Math.abs(m.overshootPct - 10) < 0.1, `Expected 10% overshoot, got ${m.overshootPct}`);
  assert.equal(m.settlingTimeMs, 40, "Settled within ±2% at t=50ms (40ms after step at t=10ms)");
});

test("linter & components: #include library detector, unified code diff, and embedded protocol calculators", async () => {
  const { detectSketchLibraries, computeLineDiff } = await import("../src/linter");
  const { computeCrc16Ccitt, computeCrc16Modbus, float32ToHex, hexToFloat32, formatI2cAddressInfo, parseHexBytes } =
    await import("../src/components");

  // 1. #include Library Detector
  const sketch = `#include <Wire.h>\n#include <SimpleFOC.h>\n#include <Adafruit_MPU6050.h>\n#include <Adafruit_BME280.h>\n`;
  const libs = detectSketchLibraries(sketch);
  assert.equal(libs.length, 3);
  assert.equal(libs[0].library, "Simple FOC");
  assert.equal(libs[1].library, "Adafruit MPU6050");
  assert.equal(libs[2].library, "Adafruit BME280 Library");

  // 2. Unified Code Diff Summary
  const diff = computeLineDiff(
    "float kp = 4.5;\nvoid loop() {\n  delay(50);\n}\n",
    "float kp = 6.2;\nvoid loop() {\n  // non-blocking\n  runPid();\n}\n"
  );
  assert.equal(diff.removed, 2);
  assert.equal(diff.added, 3);
  assert.ok(diff.lines.some((l) => l.kind === "del" && l.text.includes("delay(50)")));
  assert.ok(diff.lines.some((l) => l.kind === "add" && l.text.includes("runPid()")));

  // 3. CRC-16/CCITT-FALSE & Modbus on ASCII "123456789" (standard check values: 0x29B1 and 0x4B37)
  const checkBytes = new TextEncoder().encode("123456789");
  assert.equal(computeCrc16Ccitt(checkBytes), 0x29b1);
  assert.equal(computeCrc16Modbus(checkBytes), 0x4b37);
  assert.deepEqual(Array.from(parseHexBytes("A5 01 FF")), [0xa5, 0x01, 0xff]);

  // 4. IEEE-754 Float32 <-> Hex round-trip
  const fHex = float32ToHex(3.1415927);
  assert.equal(fHex.hex, "0x40490FDB");
  assert.equal(fHex.leBytes, "DB 0F 49 40");
  assert.ok(Math.abs(hexToFloat32("0x40490FDB") - 3.1415927) < 1e-6);

  // 5. I2C 7-bit <-> 8-bit R/W Address
  const i2c = formatI2cAddressInfo("0x68");
  assert.ok(i2c.includes("W: 0xD0") && i2c.includes("R: 0xD1") && i2c.includes("MPU6050"));
});

test("field reliability: 24/7 linter rules, A/B scope cursors, 8-board errata & industrial parts SVG", async () => {
  const { computeCursorDelta } = await import("../src/oscilloscope");
  const { BOARD_FIELD_ERRATA } = await import("../src/pinout");
  const { renderPartIllustration } = await import("../src/part_visuals");

  // 1. 24/7 Greenhouse / ESP32 field reliability linter rules + Quick Fixes
  const riskyEsp32 = `#include <WiFi.h>
#include <Wire.h>
unsigned long checkInterval = 3600000UL;
unsigned long nextRun = 0;
void setup() {
  Wire.begin(21, 22);
  while (WiFi.status() != WL_CONNECTED) { delay(500); }
}
void loop() {
  if (millis() >= nextRun) {
    EEPROM.write(0, 42);
  }
}
`;
  const espIssues = lintEmbeddedCode(riskyEsp32, "esp32");
  const rules = new Set(espIssues.map((i) => i.rule));
  assert.ok(rules.has("esp32-wifi-blocking"), "Must flag infinite blocking WiFi loop");
  assert.ok(rules.has("volatile-timer-reset-risk"), "Must flag 1-hour volatile timer without NVS/RTC");
  assert.ok(rules.has("millis-rollover-bug"), "Must flag millis() >= nextRun rollover bug");
  assert.ok(rules.has("eeprom-wearout-in-loop"), "Must flag EEPROM write inside loop()");
  assert.ok(rules.has("i2c-hang-no-timeout"), "Must flag Wire.begin without Wire.setTimeOut()");

  const wifiIssue = espIssues.find((i) => i.rule === "esp32-wifi-blocking");
  assert.ok(wifiIssue?.applyFix, "Blocking WiFi issue must offer 1-click Quick Fix");
  const patchedWifi = wifiIssue!.applyFix!(riskyEsp32);
  assert.ok(patchedWifi.includes("15000UL"), "Quick Fix must add 15s bounded timeout");

  // Native USB CDC while(!Serial) hang on ESP32-S3
  const s3Issues = lintEmbeddedCode("void setup() { Serial.begin(115200); while (!Serial); }", "esp32s3");
  const usbIssue = s3Issues.find((i) => i.rule === "usb-cdc-serial-hang");
  assert.ok(usbIssue?.applyFix, "ESP32-S3 while(!Serial) must be flagged with Quick Fix");
  assert.ok(usbIssue!.applyFix!("while (!Serial);").includes("2500UL"));

  // 2. Oscilloscope A/B Cursor Delta Calculation
  const d = computeCursorDelta(100_000, 12.5, 125_000, 37.5);
  assert.equal(d.dtMs, 25);
  assert.equal(d.freqHz, 40);
  assert.equal(d.dv, 25);

  // 3. Field Errata covers all 8 boards
  for (const b of ["esp32", "esp32s3", "uno", "nano", "mega", "teensy41", "pico", "stm32"]) {
    assert.ok((BOARD_FIELD_ERRATA[b]?.length ?? 0) >= 2, `Expected >= 2 field errata entries for ${b}`);
  }

  // 4. Dedicated PCB SVG illustrations for all 5 new field/industrial parts
  for (const [id, token] of [
    ["ds3231", "DS3231"],
    ["max485", "MAX485"],
    ["soil_cap", "CAPACITIVE SOIL"],
    ["ssr_relay", "RELAY/SSR"],
    ["sd_spi", "microSD"],
  ] as const) {
    const svg = renderPartIllustration(id);
    assert.ok(svg.includes("<svg") && svg.includes(token), `Expected dedicated PCB SVG for ${id}`);
  }
});

test("components & composer: NXP/TI I2C pull-up window, greenhouse stack, DS3231/MPU6050 0x68 collision & Wi-Fi peak audit", async () => {
  const { computeI2cPullupWindow } = await import("../src/components");
  const { COMPOSER_CATALOG, auditWiring, generateComposerSketch } = await import("../src/composer");

  // 1. I2C Pull-Up Window (3.3V, 400 kHz, 100 pF -> Rp_min ~967, Rp_max ~3541, pick 1.5k or 2.2k)
  const fast3v3 = computeI2cPullupWindow(3.3, 400, 100);
  assert.equal(fast3v3.valid, true);
  assert.ok(fast3v3.rpMinOhm >= 950 && fast3v3.rpMinOhm <= 980);
  assert.ok(fast3v3.rpMaxOhm >= 3500 && fast3v3.rpMaxOhm <= 3580);
  assert.ok(fast3v3.recommendedOhm === 1500 || fast3v3.recommendedOhm === 2200);

  // Out-of-spec capacitance (>400 pF) must flag invalid
  const overloaded = computeI2cPullupWindow(3.3, 400, 450);
  assert.equal(overloaded.valid, false);
  assert.ok(overloaded.summary.includes("Out of spec"));

  // 2. All 5 new field/industrial parts synced in COMPOSER_CATALOG
  const catIds = new Set(COMPOSER_CATALOG.map((c) => c.id));
  for (const id of ["ds3231", "max485", "soil_cap", "ssr_relay", "sd_spi"]) {
    assert.ok(catIds.has(id), `Expected ${id} in COMPOSER_CATALOG`);
  }

  // 3. DS3231 (0x68) + MPU6050 (0x68) must flag I2C address collision
  const collision = auditWiring(
    [
      { uid: "a", partId: "ds3231", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
      { uid: "b", partId: "mpu6050", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
    ],
    "esp32"
  );
  assert.ok(collision.audits.some((a) => a.level === "error" && a.title.includes("0x68")));

  // 4. Smart Greenhouse stack on ESP32 triggers Wi-Fi TX peak brownout advisory + generates RTC/SD code
  const ghParts = [
    { uid: "r1", partId: "ds3231", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
    { uid: "r2", partId: "bme280", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x76" },
    { uid: "r3", partId: "soil_cap", pins: { AOUT: "GPIO 34" } },
    { uid: "r4", partId: "ssr_relay", pins: { IN: "GPIO 27" } },
    { uid: "r5", partId: "sd_spi", pins: { CS: "GPIO 5", SCK: "GPIO 18", MOSI: "GPIO 23", MISO: "GPIO 19" } },
  ];
  const ghAudit = auditWiring(ghParts, "esp32");
  assert.ok(ghAudit.audits.some((a) => a.title.includes("Wi-Fi TX Peak Brownout Risk")));
  const ghSketch = generateComposerSketch(ghParts, "esp32");
  assert.ok(ghSketch.includes("RTC_DS3231 rtc_0;") && ghSketch.includes("SD.begin(5)"));
});

test("linter: catches ESP32 Core v3 LEDC deprecation, Deep-Sleep leak, and unsafe Serial inside IRAM_ATTR ISR", () => {
  const code = `void IRAM_ATTR onPulse() {
  Serial.println("tick");
}
void setup() {
  ledcSetup(0, 5000, 8);
  ledcAttachPin(18, 0);
  esp_deep_sleep_start();
}
`;
  const issues = lintEmbeddedCode(code, "esp32");
  const rules = new Set(issues.map((i) => i.rule));
  assert.ok(rules.has("esp32-core3-ledc-deprecated"), "Must flag deprecated ledcSetup/ledcAttachPin");
  assert.ok(rules.has("esp32-deep-sleep-leak"), "Must flag Deep-Sleep without WiFi_OFF/rtc_gpio_isolate");
  assert.ok(rules.has("isr-unsafe-call"), "Must flag Serial.println inside IRAM_ATTR ISR");

  // Missing `volatile` on global mutated inside ISR + 1-click Quick Fix
  const nonVolatile = `uint32_t pulseCount = 0;
void IRAM_ATTR onEncoder() {
  pulseCount++;
}
`;
  const vIssues = lintEmbeddedCode(nonVolatile, "esp32");
  const vRule = vIssues.find((i) => i.rule === "isr-missing-volatile");
  assert.ok(vRule?.applyFix, "Must flag missing volatile on ISR-mutated global with Quick Fix");
  assert.ok(vRule!.applyFix!(nonVolatile).includes("volatile uint32_t pulseCount"));

  // ESP32 GPIO 6-11 SPI Flash pins + blocking pulseIn() Quick Fix + blocking Serial.readString()
  const freezeCode = `void setup() { pinMode(6, OUTPUT); }
void loop() {
  long dur = pulseIn(26, HIGH);
  String s = Serial.readString();
}
`;
  const fIssues = lintEmbeddedCode(freezeCode, "esp32");
  const fRules = new Set(fIssues.map((i) => i.rule));
  assert.ok(fRules.has("esp32-flash-pins-fatal"), "Must flag ESP32 GPIO 6-11 SPI Flash pin");
  assert.ok(fRules.has("blocking-pulsein"), "Must flag pulseIn() without timeout");
  assert.ok(fRules.has("blocking-serial-parse"), "Must flag Serial.readString() inside loop()");
  const pulseFix = fIssues.find((i) => i.rule === "blocking-pulsein")?.applyFix?.(freezeCode) || "";
  assert.ok(pulseFix.includes("pulseIn(26, HIGH, 25000UL)"));
});

test("oscilloscope PT1 filter, wire AWG drop & DAC/AVR-F/PID-dt linter rules", async () => {
  const { applyPt1LowPass } = await import("../src/oscilloscope");
  const { computeWireVoltageDrop } = await import("../src/components");

  // 1. PT1 Low-Pass Filter attenuates high-frequency 200Hz ripple while preserving DC level
  const ts: number[] = [];
  const noisy: number[] = [];
  for (let i = 0; i < 400; i++) {
    ts.push(i * 1000); // 1 kHz
    noisy.push(10.0 + 4.0 * Math.sin((2 * Math.PI * 200 * i) / 1000));
  }
  const filt = applyPt1LowPass(ts, noisy, 10);
  assert.equal(filt.length, 400);
  const tail = filt.slice(200);
  const spread = Math.max(...tail) - Math.min(...tail);
  assert.ok(spread < 0.8, `Expected PT1 10Hz filter to suppress 200Hz ripple (spread=${spread.toFixed(2)})`);

  // 2. Wire Gauge AWG Voltage Drop (thin 28 AWG 2m @ 1.5A -> brownout risk!)
  const thin = computeWireVoltageDrop(28, 2.0, 1.5);
  assert.equal(thin.brownoutRisk, true);
  assert.ok(thin.dropV > 1.0);
  const thick = computeWireVoltageDrop(16, 1.0, 1.5);
  assert.equal(thick.brownoutRisk, false);

  // 3. ESP32 DAC pin guard + AVR F() macro Quick Fix + PID divide-by-zero dt
  const espDac = lintEmbeddedCode("void setup() { dacWrite(18, 128); dacWrite(25, 128); }", "esp32");
  assert.ok(espDac.some((i) => i.rule === "esp32-dac-pins-only" && i.title.includes("18")));
  assert.ok(!espDac.some((i) => i.title.includes("25")));

  const avrSrc = 'void setup() { Serial.println("Starting long diagnostic message over UART"); }';
  const avrIssues = lintEmbeddedCode(avrSrc, "uno");
  const fRule = avrIssues.find((i) => i.rule === "avr-sram-string-literal");
  assert.ok(fRule?.applyFix, "Must offer F() Quick Fix on Uno long string literal");
  assert.ok(fRule!.applyFix!(avrSrc).includes('F("Starting long diagnostic message over UART")'));

  const pidIssues = lintEmbeddedCode("float d = (err - prevErr) / dt;", "esp32");
  assert.ok(pidIssues.some((i) => i.rule === "pid-divide-by-zero-dt"));
});

test("deep-sleep battery calculator, AVR int16 overflow, WiFi AutoReconnect & float equality rules", async () => {
  const { computeDeepSleepBatteryDays } = await import("../src/components");

  // 1. Deep-Sleep battery life (2500mAh, 50uA sleep vs 5000uA AMS1117 drain)
  const lowPower = computeDeepSleepBatteryDays(2500, 50, 120, 4, 15);
  assert.equal(lowPower.sleepDrainWarning, false);
  assert.ok(lowPower.days > 100, `Expected >100 days at 50uA sleep, got ${lowPower.days}`);

  const leakyAms = computeDeepSleepBatteryDays(2500, 5000, 120, 4, 15);
  assert.equal(leakyAms.sleepDrainWarning, true);
  assert.ok(leakyAms.days < 20, `Expected <20 days at 5mA AMS1117 drain, got ${leakyAms.days}`);

  // 2. AVR 16-bit signed int overflow (>32767) + Quick Fix to uint32_t
  const avrCode = "int checkPeriod = 60000;\nvoid loop() {}\n";
  const avrOv = lintEmbeddedCode(avrCode, "uno").find((i) => i.rule === "avr-int16-overflow");
  assert.ok(avrOv?.applyFix, "Must flag 16-bit int overflow on Uno with Quick Fix");
  assert.ok(avrOv!.applyFix!(avrCode).includes("uint32_t checkPeriod = 60000UL"));

  // 3. ESP32 WiFi.begin() missing WiFi.setAutoReconnect(true) + Quick Fix
  const wifiCode = '#include <WiFi.h>\nvoid setup() {\n  WiFi.begin("ssid", "pass");\n}\n';
  const wifiRule = lintEmbeddedCode(wifiCode, "esp32").find((i) => i.rule === "esp32-wifi-no-autoreconnect");
  assert.ok(wifiRule?.applyFix);
  assert.ok(wifiRule!.applyFix!(wifiCode).includes("WiFi.setAutoReconnect(true);"));

  // 4. Float exact equality trap on sensor readings
  const eqIssues = lintEmbeddedCode("void loop() { if (tempC == 25.0) digitalWrite(2, HIGH); }", "esp32");
  assert.ok(eqIssues.some((i) => i.rule === "float-equality-trap"));

  // 5. Circuit Lab ESP32 codegen includes Wire.setTimeOut(50) when I2C part present
  const mcu = createMcuBoard("esp32", 300, 40);
  const bme = createComponent("bme280", 50, 80, 1);
  const sketch = generateSketchFromLab([mcu, bme], []);
  assert.ok(sketch.includes("Wire.setTimeOut(50);"));
});

test("AVR Timer1/Timer2/PWM-overflow linter rules & LED current-limiting resistor calculator", async () => {
  const { computeLedResistor } = await import("../src/components");

  // 1. AVR Servo+D9, tone()+D3, and analogWrite(>255) overflow + Quick Fix
  const avrConflict = `#include <Servo.h>
void loop() {
  tone(8, 440);
  analogWrite(9, 120);
  analogWrite(3, 180);
  analogWrite(5, 256);
}
`;
  const issues = lintEmbeddedCode(avrConflict, "uno");
  const rules = new Set(issues.map((i) => i.rule));
  assert.ok(rules.has("avr-servo-timer1-conflict"), "Must flag Servo.h + analogWrite(9)");
  assert.ok(rules.has("avr-tone-timer2-conflict"), "Must flag tone() + analogWrite(3)");
  assert.ok(rules.has("avr-pwm-duty-overflow"), "Must flag analogWrite(5, 256) overflow");
  const clampFix = issues.find((i) => i.rule === "avr-pwm-duty-overflow")?.applyFix?.(avrConflict) || "";
  assert.ok(clampFix.includes("analogWrite(5, 255)"));

  // 2. LED Current-Limiting Resistor Calculator
  const safeLed = computeLedResistor(3.3, 2.0, 10);
  assert.equal(safeLed.standardOhm, 150);
  assert.equal(safeLed.gpioOverload, false);
  const highLed = computeLedResistor(5.0, 2.0, 25);
  assert.equal(highLed.gpioOverload, true);
});

test("circuit lab visuals & new field parts: DS3231 RTC, Capacitive Soil, MAX485 RS-485, thumbs & live sim", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const { stepLabSimulation } = await import("../src/lab_sim");

  // Every catalog part renders a valid mini SVG thumbnail
  for (const item of LAB_CATALOG) {
    const thumb = renderCatalogThumbSvg(item.type);
    assert.ok(thumb.includes("<svg") && thumb.includes("wb-part-thumb"), `Missing thumbnail for ${item.type}`);
  }

  const mcu = createMcuBoard("esp32", 360, 50);
  const rtc = createComponent("ds3231", 40, 60, 1);
  const soil = createComponent("soil_cap", 40, 180, 2);
  soil.state.value = 22; // Dry soil (< 35%) should trigger pump relay!
  const relay = createComponent("relay", 640, 60, 3);
  const oled = createComponent("oled", 640, 190, 4);
  const rs485 = createComponent("max485", 40, 320, 5);

  assert.ok(renderPartBodySvg(rtc, true, false).includes("CR2032"));
  assert.ok(renderPartBodySvg(soil, true, false).includes("SOIL 22%"));
  assert.ok(renderPartBodySvg(rs485, true, false).includes("RS-485 MODBUS"));

  const wires = [
    wire(rtc.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(rtc.uid, "SCL", mcu.uid, "GPIO 22"),
    wire(soil.uid, "AO", mcu.uid, "GPIO 34"),
    wire(relay.uid, "IN", mcu.uid, "GPIO 27"),
    wire(oled.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(oled.uid, "SCL", mcu.uid, "GPIO 22"),
    wire(rs485.uid, "DE", mcu.uid, "GPIO 16"),
  ];

  const logic = new Map();
  const log = stepLabSimulation([mcu, rtc, soil, relay, oled, rs485], wires, "", 65, logic);
  assert.equal(rtc.state.lines?.[0], "12:01:05");
  assert.equal(relay.state.toggled, true, "Dry soil (<35%) must turn pump relay ON");
  assert.ok(oled.state.lines?.[1]?.includes("PUMP ON"));
  assert.ok(log?.includes("soil:22%") && log?.includes("rtc:12:01:05"));

  const sketch = generateSketchFromLab([mcu, rtc, soil, rs485], wires);
  assert.ok(sketch.includes("#include <RTClib.h>") && sketch.includes("RTC_DS3231"));
  assert.ok(sketch.includes("SOIL_") && sketch.includes("RS485_"));
  assert.ok(sketch.includes("Wire.setTimeOut(50);"));
});

test("heavy robotics engineering: edge trigger, CAN/TWAI bus load calculator, FreeRTOS stack & TWAI/IMU linter", async () => {
  const { findTriggerCrossingIndex } = await import("../src/oscilloscope");
  const { computeCanBusUtilization } = await import("../src/components");

  // 1. Oscilloscope Rising & Falling Edge Trigger at custom threshold (10.0)
  const wave = [0, 5, 12, 18, 14, 8, 2, 15, 20];
  assert.equal(findTriggerCrossingIndex(wave, "rising", 10, 50), 7, "Latest rising crossing of 10.0 is index 7 (2 -> 15)");
  assert.equal(findTriggerCrossingIndex(wave, "falling", 10, 50), 5, "Latest falling crossing of 10.0 is index 5 (14 -> 8)");

  // 2. CAN / TWAI Bus Utilization Calculator (500 kbps, 1000 Hz, 8 bytes -> ~26.6% safe; 3500 Hz -> >70% saturated!)
  const safeCan = computeCanBusUtilization(500, 1000, 8);
  assert.equal(safeCan.saturated, false);
  assert.equal(safeCan.bitTimeUs, 2);
  assert.ok(safeCan.busLoadPct > 20 && safeCan.busLoadPct < 35);
  const satCan = computeCanBusUtilization(500, 3500, 8);
  assert.equal(satCan.saturated, true);

  // 3. Heavy Robotics Linter: FreeRTOS tiny stack + Quick Fix, TWAI Bus-Off missing recovery, Raw Gyro drift
  const heavyCode = `void setup() {
  xTaskCreatePinnedToCore(motorTask, "motor", 1024, NULL, 2, NULL, 1);
  twai_driver_install(&g_config, &t_config, &f_config);
}
void loop() {
  yaw += gz * dt;
}
`;
  const issues = lintEmbeddedCode(heavyCode, "esp32");
  const rules = new Set(issues.map((i) => i.rule));
  assert.ok(rules.has("esp32-freertos-tiny-stack"), "Must flag <2048 byte FreeRTOS stack on ESP32");
  assert.ok(rules.has("esp32-twai-no-busoff-recovery"), "Must flag TWAI without twai_initiate_recovery");
  assert.ok(rules.has("imu-gyro-no-bias-cal"), "Must flag raw gyro integration without bias/fusion");
  const stackFix = issues.find((i) => i.rule === "esp32-freertos-tiny-stack")?.applyFix?.(heavyCode) || "";
  assert.ok(stackFix.includes("4096"), "Quick Fix must bump stack to 4096 bytes");
});

test("live industrial fieldbus decoder (CAN/SLCAN/CANopen/DJI C620 & Modbus RTU CRC-16) and motor electromechanical physics", async () => {
  const { crc16Modbus, decodeBusFrame } = await import("../src/bus_decoder");
  const { stepLabSimulation } = await import("../src/lab_sim");

  // 1. SLCAN 11-bit DJI RoboMaster M3508/C620 motor feedback frame (0x201: angle=4096 -> 180.0 deg, rpm=500, current=200, temp=42C)
  const dji = decodeBusFrame("t2018100001F400C82A00");
  assert.ok(dji && dji.ok && dji.protocol === "CANopen");
  assert.ok(dji.summary.includes("M1 180.0°") && dji.summary.includes("500 RPM") && dji.summary.includes("42°C"));

  // 2. candump CANopen Heartbeat (0x705 -> Node 5 OPERATIONAL)
  const hb = decodeBusFrame("can0  705   [1]  05");
  assert.ok(hb && hb.ok && hb.badge === "CANopen HB N5" && hb.summary.includes("OPERATIONAL"));

  // 3. Modbus RTU FC03 Read Holding Registers with valid CRC-16/MODBUS (01 03 00 00 00 02 -> CRC 0x0BC4 -> wire C4 0B)
  assert.equal(crc16Modbus([0x01, 0x03, 0x00, 0x00, 0x00, 0x02]), 0x0bc4);
  const mbOk = decodeBusFrame("MB: 01 03 00 00 00 02 C4 0B");
  assert.ok(mbOk && mbOk.ok && mbOk.protocol === "MODBUS" && mbOk.summary.includes("CRC OK"));
  assert.ok(mbOk.summary.includes("Read Holding Regs @0x0000 ×2"));

  // 4. Modbus RTU corrupted CRC detection
  const mbBad = decodeBusFrame("RS485 RX: 01 03 00 00 00 02 FF FF");
  assert.ok(mbBad && !mbBad.ok && mbBad.summary.includes("CRC ERR"));

  // 5. Modbus RTU Exception frame (01 83 02 -> Illegal Data Address)
  const exCrc = crc16Modbus([0x01, 0x83, 0x02]);
  const exFrame = `MODBUS: 01 83 02 ${(exCrc & 0xff).toString(16).padStart(2, "0")} ${((exCrc >> 8) & 0xff).toString(16).padStart(2, "0")}`;
  const mbEx = decodeBusFrame(exFrame);
  assert.ok(mbEx && !mbEx.ok && mbEx.summary.includes("Illegal Data Address"));

  // 6. Circuit Lab DC/BLDC Motor electromechanical physics + AS5600 encoder coupling + INA219 current sag
  const mcu = createMcuBoard("esp32", 360, 50);
  const motor = createComponent("motor", 620, 80, 1);
  const enc = createComponent("as5600", 620, 220, 2);
  const ina = createComponent("ina219", 40, 80, 3);
  const wires = [
    wire(motor.uid, "PWM", mcu.uid, "GPIO 19"),
    wire(enc.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(ina.uid, "SDA", mcu.uid, "GPIO 21"),
  ];
  const logic = new Map();

  // Light load (10%) vs Heavy load (75%)
  motor.props.loadPct = 10;
  for (let i = 0; i < 20; i++) stepLabSimulation([mcu, motor, enc, ina], wires, "", i * 0.05, logic);
  const lightRpm = motor.state.rpm || 0;
  const lightMa = motor.state.currentMa || 0;
  assert.ok(lightRpm > 1500, `Expected high RPM under light load, got ${lightRpm}`);
  assert.ok((enc.state.angle ?? -1) >= 0 && (enc.state.angle ?? 999) < 360, "AS5600 must couple to motor shaft");

  motor.props.loadPct = 75;
  for (let i = 20; i < 40; i++) stepLabSimulation([mcu, motor, enc, ina], wires, "", i * 0.05, logic);
  const heavyRpm = motor.state.rpm || 0;
  const heavyMa = motor.state.currentMa || 0;
  assert.ok(heavyRpm < lightRpm, `Heavy mechanical load must reduce RPM (${heavyRpm} < ${lightRpm})`);
  assert.ok(heavyMa > lightMa, `Heavy mechanical load must increase back-EMF phase current (${heavyMa} > ${lightMa})`);
  assert.equal(ina.state.value2, heavyMa, "INA219 must reflect live motor phase current");
  assert.ok((ina.state.value || 12) < 12.0, "INA219 must show battery rail sag under motor load");
});

test("production robotics safety: USB-CDC hang, FreeRTOS priority inversion, DMA cache, SimpleFOC limit, Stepper & LiPo sag", async () => {
  const { computeStepperStepRate, computeLipoDischarge } = await import("../src/components");

  // 1. ESP32-S3 USB-CDC `while (!Serial);` hang + 1-click 2s timeout Quick Fix
  const cdcCode = "void setup() {\n  Serial.begin(115200);\n  while (!Serial);\n}\n";
  const cdcIssues = lintEmbeddedCode(cdcCode, "esp32s3");
  const cdcRule = cdcIssues.find((i) => i.rule === "usb-cdc-serial-wait-hang");
  assert.ok(cdcRule?.applyFix, "Must flag native USB-CDC while(!Serial) hang");
  assert.ok(cdcRule!.applyFix!(cdcCode).includes("millis() - _usbT0 < 2000"));

  // 2. FreeRTOS Priority Inversion (Binary Semaphore as Mutex) + Quick Fix
  const semCode = `void setup() {
  sem = xSemaphoreCreateBinary();
  xSemaphoreTake(sem, portMAX_DELAY);
  xSemaphoreGive(sem);
}`;
  const semRule = lintEmbeddedCode(semCode, "esp32").find((i) => i.rule === "freertos-priority-inversion-binary-sem");
  assert.ok(semRule?.applyFix, "Must flag binary semaphore used as task mutex");
  assert.ok(semRule!.applyFix!(semCode).includes("xSemaphoreCreateMutex()"));

  // 3. Cortex-M7 DMA Cache Coherency & SimpleFOC unbounded voltage_limit
  const dmaCode = "void setup() { HAL_ADC_Start_DMA(&hadc1, buf, 64); }";
  assert.ok(lintEmbeddedCode(dmaCode, "stm32").some((i) => i.rule === "cortex-m7-dma-cache-coherency"));
  const focCode = "BLDCDriver3PWM driver(25,26,27);\nvoid setup() { driver.voltage_power_supply = 24.0; }";
  assert.ok(lintEmbeddedCode(focCode, "esp32").some((i) => i.rule === "foc-voltage-limit-unbounded"));

  // 4. Stepper Step-Rate & Mid-Band Resonance Calculator (#13)
  const resStep = computeStepperStepRate(200, 2, 45); // 150 full-steps/s at 1/2 microstep -> resonance!
  assert.equal(resStep.resonanceRisk, true);
  const fastStep = computeStepperStepRate(200, 16, 180); // 9600 Hz -> >4kHz AVR ceiling
  assert.equal(fastStep.stepsPerSec, 9600);
  assert.equal(fastStep.avrOverload, true);

  // 5. LiPo C-Rate & Peak Voltage Sag Calculator (#14)
  const safePack = computeLipoDischarge(4, 2200, 35, 30); // Max 77A, 39% C, sag 1.44V -> 13.36V > 13.2V
  assert.equal(safePack.overload, false);
  assert.equal(safePack.brownoutRisk, false);
  const brownoutPack = computeLipoDischarge(4, 1500, 25, 50); // Max 37.5A (>80% C) + sag 2.4V -> 12.4V < 13.2V
  assert.equal(brownoutPack.overload, true);
  assert.equal(brownoutPack.brownoutRisk, true);
});

test("Circuit Lab v3 (44 parts): Color TFT, LCD 20x4, LED Matrix, Keypad, GPS, HX711, RFID, MicroSD, L298N, MOSFET, Auto-Wire, Power Budget & BOM", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const {
    stepLabSimulation,
    estimateCircuitPowerBudget,
    generateLabBomMarkdown,
    computeAutoWirePlan,
  } = await import("../src/lab_sim");

  assert.equal(LAB_CATALOG.length, 72, "Circuit Lab v10 catalog must contain 72 hardware parts");
  for (const item of LAB_CATALOG) {
    assert.ok(renderCatalogThumbSvg(item.type).includes("wb-part-thumb"), `Missing thumbnail for ${item.type}`);
  }

  const mcu = createMcuBoard("esp32", 372, 56);
  const lcd2004 = createComponent("lcd2004", 620, 40, 1);
  const tft = createComponent("tft_ili9341", 620, 180, 2);
  const matrix = createComponent("led_matrix", 620, 340, 3);
  const keypad = createComponent("keypad4x4", 40, 40, 4);
  keypad.state.text = "4821";
  const gps = createComponent("gps_neo6m", 40, 200, 5);
  const hx = createComponent("hx711", 40, 330, 6);
  hx.state.value = 1250;
  const rfid = createComponent("rfid_rc522", 200, 40, 7);
  rfid.state.pressed = true; // Tap card!
  const sd = createComponent("sdcard", 200, 180, 8);
  const l298 = createComponent("l298n", 200, 310, 9);
  const mosfet = createComponent("mosfet_irf520", 400, 350, 10);
  const relay = createComponent("relay", 500, 350, 11);

  const allParts = [mcu, lcd2004, tft, matrix, keypad, gps, hx, rfid, sd, l298, mosfet, relay];
  for (const p of allParts.slice(1)) {
    assert.ok(renderPartBodySvg(p, true, false).length > 80, `Invalid SVG body for ${p.type}`);
  }

  // 1. Auto-Wire LCD 20x4 to ESP32 -> must route GND, 5V, SDA (GPIO 21), SCL (GPIO 22)
  const autoPlan = computeAutoWirePlan([mcu, lcd2004], [], lcd2004.uid);
  assert.equal(autoPlan.length, 4, "Auto-wire must connect all 4 pins of LCD 20x4");
  assert.ok(autoPlan.some((e) => e.fromPin === "SDA" && e.toPin.includes("21")));
  assert.ok(autoPlan.some((e) => e.fromPin === "SCL" && e.toPin.includes("22")));

  // 2. Live Simulation: RFID tap unlocks Relay & shows ACCESS GRANTED on LCD 20x4, TFT & MicroSD update
  const wires = [
    wire(lcd2004.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(tft.uid, "CS", mcu.uid, "GPIO 5"),
    wire(matrix.uid, "DIN", mcu.uid, "GPIO 23"),
    wire(gps.uid, "TX", mcu.uid, "GPIO 16"),
    wire(sd.uid, "CS", mcu.uid, "GPIO 13"),
    wire(l298.uid, "ENA", mcu.uid, "GPIO 25"),
    wire(mosfet.uid, "SIG", mcu.uid, "GPIO 26"),
    wire(relay.uid, "IN", mcu.uid, "GPIO 27"),
  ];
  const logic = new Map();
  const log = stepLabSimulation(allParts, wires, "", 2.0, logic);
  assert.equal(relay.state.toggled, true, "RFID card tap must unlock Door Relay");
  assert.ok(lcd2004.state.lines?.[0]?.includes("ACCESS GRANTED"));
  assert.ok(lcd2004.state.lines?.[1]?.includes("PIN: 4821"));
  assert.ok((sd.state.value ?? 0) > 0, "MicroSD logger must increment written KB");
  assert.ok(log?.includes("load:1250g") && log?.includes("pin:4821") && log?.includes("rfid:DE:AD:BE:EF"));

  // 3. Power Budget & BOM Markdown
  const budget = estimateCircuitPowerBudget(allParts);
  assert.ok(budget.totalMa > 500 && budget.usbOverload, `Big stack must flag USB overload (${budget.totalMa} mA)`);
  const bom = generateLabBomMarkdown(allParts, wires);
  assert.ok(bom.includes("Bill of Materials") && bom.includes("LCD 20x4 I2C") && bom.includes("ILI9341"));

  // 4. C++ Code Generation covers all new libraries
  const sketch = generateSketchFromLab(allParts, wires);
  for (const hdr of ["Adafruit_ILI9341.h", "LiquidCrystal_I2C.h", "LedControl.h", "Keypad.h", "TinyGPSPlus.h", "HX711.h", "MFRC522.h", "SD.h"]) {
    assert.ok(sketch.includes(hdr), `Generated sketch missing #include <${hdr}>`);
  }
});

test("Circuit Lab v4 innovations: FLIR Thermal Heatmap, Hardware Fault Injection, Net Tracer & zero-emoji SVG icons", async () => {
  const { stepLabSimulation, computePartThermalMap, traceConnectedNet } = await import("../src/lab_sim");
  const { labIcon } = await import("../src/lab_icons");

  // 1. Bespoke SVG engineering icons
  for (const name of ["bolt", "bom", "camera", "thermal", "fault", "rfid", "play", "stop"] as const) {
    assert.ok(labIcon(name).includes("<svg") && labIcon(name).includes("wb-ic"));
  }

  // 2. Hardware Fault Injection: Motor Stall spikes current & Thermal Heatmap flags critical hotspot (>=75C)
  const mcu = createMcuBoard("esp32", 372, 56);
  const motor = createComponent("motor", 650, 80, 1);
  const l298 = createComponent("l298n", 40, 80, 2);
  const oled = createComponent("oled", 640, 240, 3);
  const ina = createComponent("ina219", 40, 220, 4);
  const wires = [
    wire(motor.uid, "PWM", mcu.uid, "GPIO 19"),
    wire(oled.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(ina.uid, "SDA", mcu.uid, "GPIO 21"),
  ];
  const logic = new Map();

  const stallLog = stepLabSimulation([mcu, motor, l298, oled, ina], wires, "", 1.0, logic, "motor_stall");
  assert.equal(motor.state.rpm, 0, "Motor stall fault must lock RPM to 0");
  assert.ok((motor.state.currentMa ?? 0) >= 2400, "Motor stall must spike current >= 2400mA");
  assert.ok(stallLog?.includes("[FAULT] MOTOR STALL"));

  const thMap = computePartThermalMap([mcu, motor, l298, oled, ina], true, "motor_stall");
  assert.equal(thMap.get(motor.uid)?.level, "critical", "Stalled motor must show critical thermal hotspot");
  assert.equal(thMap.get(l298.uid)?.level, "critical", "Stalled L298N must show critical thermal hotspot");

  // 3. I2C SDA Stuck Low fault locks OLED display
  const i2cLog = stepLabSimulation([mcu, motor, l298, oled, ina], wires, "", 1.5, logic, "i2c_stuck");
  assert.ok(oled.state.lines?.[0]?.includes("I2C BUS LOCKED"));
  assert.ok(i2cLog?.includes("SDA stuck LOW"));

  // 4. Net Tracer BFS finds all shared I2C SDA nodes (OLED + INA219 + MCU GPIO 21 = 3 nodes, 2 wires)
  const sdaNet = traceConnectedNet(wires, mcu.uid, "GPIO 21");
  assert.equal(sdaNet.wireIds.size, 2);
  assert.equal(sdaNet.nodeCount, 3);
});

test("Circuit Lab v5: Circuit Health Score (0-100), Live Pin Voltage Map (V-MAP) & Smart Tidy Auto-Layout", async () => {
  const {
    auditLabCircuit,
    computeCircuitHealthScore,
    computeLivePinVoltages,
    computeTidyCircuitLayout,
  } = await import("../src/lab_sim");

  const mcu = createMcuBoard("esp32", 100, 200);
  const pot = createComponent("pot", 500, 300, 1);
  const oled = createComponent("oled", 50, 50, 2);
  const wires = [
    wire(pot.uid, "VCC", mcu.uid, "3V3"),
    wire(pot.uid, "GND", mcu.uid, "GND"),
    wire(oled.uid, "SDA", mcu.uid, "GPIO 21"),
  ];
  const audits = auditLabCircuit([mcu, pot, oled], wires);

  // 1. Healthy circuit scores 100 OPTIMAL; brownout fault drops score significantly
  const cleanHealth = computeCircuitHealthScore([mcu, pot, oled], wires, audits, "none");
  assert.equal(cleanHealth.score, 100);
  assert.equal(cleanHealth.grade, "OPTIMAL");
  const faultHealth = computeCircuitHealthScore([mcu, pot, oled], wires, audits, "brownout");
  assert.ok(faultHealth.score <= 75, `Fault must penalize health score, got ${faultHealth.score}`);

  // 2. Live Pin Voltage Map (V-MAP) reports 3.3V nominal vs 2.7V! brownout & 0V LK on I2C stuck
  const vNom = computeLivePinVoltages([mcu, pot, oled], wires, true, "none");
  assert.equal(vNom.get(`${pot.uid}::VCC`)?.label, "3.3V");
  assert.equal(vNom.get(`${pot.uid}::GND`)?.label, "0.0V");
  const vSag = computeLivePinVoltages([mcu, pot, oled], wires, true, "brownout");
  assert.equal(vSag.get(`${pot.uid}::VCC`)?.label, "2.7V!");
  const vStuck = computeLivePinVoltages([mcu, pot, oled], wires, true, "i2c_stuck");
  assert.equal(vStuck.get(`${oled.uid}::SDA`)?.label, "0V LK");

  // 3. Smart Tidy Auto-Layout places Input (pot) to left of MCU and Display (oled) to right of MCU
  const layout = computeTidyCircuitLayout([mcu, pot, oled]);
  assert.ok((layout.get(pot.uid)?.x ?? 999) < (layout.get(mcu.uid)?.x ?? 0), "Input must align left of MCU");
  assert.ok((layout.get(oled.uid)?.x ?? 0) > (layout.get(mcu.uid)?.x ?? 999), "Display must align right of MCU");
});

test("Circuit Lab v6 (50 parts): 6 new parts, Auto-Wire All, Virtual I2C Scanner, DMM Differential Probe & Wiring Netlist", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const {
    computeAutoWireAllPlan,
    scanLabI2cBus,
    measureDifferentialProbe,
    generateWiringNetlistMarkdown,
    stepLabSimulation,
  } = await import("../src/lab_sim");

  assert.equal(LAB_CATALOG.length, 72);
  const mcu = createMcuBoard("esp32", 372, 56);
  const diode = createComponent("diode_1n4007", 50, 50, 1);
  const bjt = createComponent("transistor_2n2222", 50, 140, 2);
  const shifter = createComponent("logic_shifter", 50, 250, 3);
  const rgb = createComponent("rgb_led", 650, 50, 4);
  const ntc = createComponent("thermistor_ntc", 650, 160, 5);
  const hall = createComponent("hall_a3144", 650, 260, 6);
  hall.state.pressed = true;

  for (const p of [diode, bjt, shifter, rgb, ntc, hall]) {
    assert.ok(renderPartBodySvg(p, true, false).length > 60);
    assert.ok(renderCatalogThumbSvg(p.type).includes("wb-part-thumb"));
  }

  // 1. Auto-Wire All routes all unwired active modules cleanly without collisions
  const allPlan = computeAutoWireAllPlan([mcu, bjt, rgb, ntc, hall], []);
  assert.ok(allPlan.length >= 10, `Expected >=10 auto-wired pins across 4 parts, got ${allPlan.length}`);

  // 2. Virtual I2C Scanner detects devices, flags 0x68 collision (MPU6050 + DS3231), and catches SDA stuck fault
  const imu = createComponent("mpu6050", 40, 40, 7);
  const rtc = createComponent("ds3231", 40, 160, 8);
  const oled = createComponent("oled", 640, 40, 9);
  const i2cWires = [
    wire(imu.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(rtc.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(oled.uid, "SDA", mcu.uid, "GPIO 21"),
  ];
  const scanCol = scanLabI2cBus([mcu, imu, rtc, oled], i2cWires, "none");
  assert.equal(scanCol.found.length, 3);
  assert.equal(scanCol.collisions.length, 1, "MPU6050 + DS3231 both on 0x68 must flag collision");
  const scanLocked = scanLabI2cBus([mcu, imu, rtc, oled], i2cWires, "i2c_stuck");
  assert.equal(scanLocked.busLocked, true);

  // 3. DMM Differential Probe measures +3.3V across 3V3..GND and detects continuity on shared SDA net
  const probeV = measureDifferentialProbe([mcu, oled], i2cWires, { uid: mcu.uid, pin: "3V3" }, { uid: mcu.uid, pin: "GND" }, true, "none");
  assert.equal(probeV.deltaV, 3.3);
  assert.equal(probeV.continuous, false);
  const probeCont = measureDifferentialProbe([mcu, imu, oled], i2cWires, { uid: imu.uid, pin: "SDA" }, { uid: oled.uid, pin: "SDA" }, true, "none");
  assert.equal(probeCont.continuous, true);

  // 4. Wiring Netlist Markdown export + C++ codegen for NTC & Hall
  const netMd = generateWiringNetlistMarkdown([mcu, imu, oled], i2cWires);
  assert.ok(netMd.includes("Wiring Table") && netMd.includes("GPIO 21"));
  const logic = new Map();
  stepLabSimulation([mcu, rgb, ntc, hall], allPlan.map((e, i) => ({ id: `w${i}`, ...e })), "", 1.0, logic);
  assert.equal(rgb.state.lit, 1);
  const sketch = generateSketchFromLab([mcu, rgb, ntc, hall, bjt], allPlan.map((e, i) => ({ id: `w${i}`, ...e })));
  assert.ok(sketch.includes("NTC_") && sketch.includes("HALL_") && sketch.includes("RGB_"));
});

test("Circuit Lab v7 (56 parts): MQ-2 Gas, IR Flame, Rain, WS2812B Strip, Passive Piezo, ESP32-CAM & safety alarm triggers", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const { stepLabSimulation, estimateCircuitPowerBudget } = await import("../src/lab_sim");

  assert.equal(LAB_CATALOG.length, 72, "Circuit Lab v10 catalog must contain 72 hardware parts");

  const mcu = createMcuBoard("esp32", 372, 56);
  const piezo = createComponent("buzzer_passive", 650, 40, 1);
  const mq2 = createComponent("mq2_gas", 40, 40, 2);
  mq2.state.value = 650; // Above 400ppm smoke/gas threshold!
  const flame = createComponent("flame_ir", 40, 150, 3);
  flame.state.pressed = true; // Active flame alarm!
  const rain = createComponent("rain_drop", 40, 260, 4);
  rain.state.value = 78;
  const strip = createComponent("ws2812_strip", 650, 150, 5);
  const cam = createComponent("esp_cam", 650, 260, 6);
  const relay = createComponent("relay", 650, 350, 7);

  for (const p of [piezo, mq2, flame, rain, strip, cam]) {
    assert.ok(renderPartBodySvg(p, true, false).length > 60, `Invalid SVG body for ${p.type}`);
    assert.ok(renderCatalogThumbSvg(p.type).includes("wb-part-thumb"), `Missing thumbnail for ${p.type}`);
  }

  const wires = [
    wire(piezo.uid, "PWM", mcu.uid, "GPIO 25"),
    wire(mq2.uid, "AO", mcu.uid, "GPIO 35"),
    wire(flame.uid, "DO", mcu.uid, "GPIO 14"),
    wire(rain.uid, "AO", mcu.uid, "GPIO 36"),
    wire(strip.uid, "DIN", mcu.uid, "GPIO 16"),
    wire(cam.uid, "FLASH", mcu.uid, "GPIO 4"),
    wire(relay.uid, "IN", mcu.uid, "GPIO 27"),
  ];

  const allParts = [mcu, piezo, mq2, flame, rain, strip, cam, relay];
  const logic = new Map();
  const log = stepLabSimulation(allParts, wires, "", 1.0, logic);

  assert.equal(relay.state.toggled, true, "Gas/Flame alarm must energize safety relay");
  assert.ok((piezo.state.value ?? 0) >= 880, "Passive piezo must sound alarm tone >= 880 Hz");
  assert.equal(strip.state.lit, 1, "WS2812B 8-LED strip must animate when wired");
  assert.equal(cam.state.lit, 1, "ESP32-CAM flash must trigger during flame alarm");
  assert.ok(log?.includes("mq2:650ppm") && log?.includes("flame:ALARM") && log?.includes("rain:78%"));

  const budget = estimateCircuitPowerBudget(allParts);
  assert.ok(budget.totalMa > 500 && budget.usbOverload, `High-draw v7 stack must flag USB overload (${budget.totalMa} mA)`);

  const sketch = generateSketchFromLab(allParts, wires);
  for (const token of ["Adafruit_NeoPixel.h", "tone(PIEZO_", "MQ2_", "FLAME_", "RAIN_", "CAM_"]) {
    assert.ok(sketch.includes(token), `Generated v7 sketch missing ${token}`);
  }
});

test("Circuit Lab v8 (60 parts): PC817 Opto, ACS712 30A, 12V Solenoid Lock, LoRa SX1278 & Pro CAD icons", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const { stepLabSimulation, estimateCircuitPowerBudget } = await import("../src/lab_sim");
  const { labIcon } = await import("../src/lab_icons");

  assert.equal(LAB_CATALOG.length, 72, "Circuit Lab v10 catalog must contain 72 hardware parts");
  for (const ic of ["command", "export", "align"] as const) {
    assert.ok(labIcon(ic).includes("<svg") && labIcon(ic).includes("wb-ic"), `Missing v8 icon: ${ic}`);
  }

  const mcu = createMcuBoard("esp32", 372, 56);
  const opto = createComponent("optocoupler_pc817", 650, 40, 1);
  const acs = createComponent("current_acs712", 40, 40, 2);
  acs.state.value = 12.4;
  const lock = createComponent("solenoid_lock", 650, 160, 3);
  const lora = createComponent("lora_sx1278", 40, 160, 4);
  const rfid = createComponent("rfid_rc522", 40, 290, 5);
  rfid.state.pressed = true; // Tap RFID card to unlock solenoid!

  for (const p of [opto, acs, lock, lora]) {
    assert.ok(renderPartBodySvg(p, true, false).length > 60, `Invalid SVG body for ${p.type}`);
    assert.ok(renderCatalogThumbSvg(p.type).includes("wb-part-thumb"), `Missing thumbnail for ${p.type}`);
  }

  const wires = [
    wire(opto.uid, "ANODE", mcu.uid, "GPIO 25"),
    wire(acs.uid, "OUT", mcu.uid, "GPIO 35"),
    wire(lock.uid, "IN", mcu.uid, "GPIO 26"),
    wire(lora.uid, "CS", mcu.uid, "GPIO 5"),
    wire(rfid.uid, "SDA", mcu.uid, "GPIO 13"),
  ];

  const allParts = [mcu, opto, acs, lock, lora, rfid];
  const logic = new Map();
  const log = stepLabSimulation(allParts, wires, "", 2.0, logic);

  assert.equal(lock.state.toggled, true, "RFID tap must unlock 12V Solenoid Lock");
  assert.ok((lora.state.value ?? 0) >= 1, "LoRa SX1278 must transmit packets during sim");
  assert.ok(log?.includes("I:12.4A") && log?.includes("lora:#"), `Expected ACS712 & LoRa in log, got: ${log}`);

  const budget = estimateCircuitPowerBudget(allParts);
  assert.ok(budget.totalMa > 500 && budget.usbOverload, `Solenoid + LoRa stack must flag USB overload (${budget.totalMa} mA)`);

  const sketch = generateSketchFromLab(allParts, wires);
  for (const token of ["#include <LoRa.h>", "OPTO_", "ACS712_", "SOLENOID_", "LORA_"]) {
    assert.ok(sketch.includes(token), `Generated v8 sketch missing ${token}`);
  }
});

test("Circuit Lab v9 (66 parts): Power Bus Rail, Slide Fader, DIP-4, SH1106 OLED, Thermal PWM Fan, HC-05 BT & computeAllNets", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const { stepLabSimulation, computeAllNets, scanLabI2cBus } = await import("../src/lab_sim");
  const { labIcon } = await import("../src/lab_icons");

  assert.equal(LAB_CATALOG.length, 72, "Circuit Lab v10 catalog must contain 72 hardware parts");
  for (const ic of ["save", "layers"] as const) {
    assert.ok(labIcon(ic).includes("<svg") && labIcon(ic).includes("wb-ic"), `Missing v9 icon: ${ic}`);
  }

  const mcu = createMcuBoard("esp32", 372, 56);
  const bus = createComponent("bus_bar", 32, 294, 1);
  const fader = createComponent("pot_slide", 36, 168, 2);
  fader.state.value = 30;
  const dip = createComponent("dip_switch4", 44, 48, 3);
  dip.state.value = 0b1010;
  const ntc = createComponent("thermistor_ntc", 200, 48, 4);
  ntc.state.value = 60; // Hot 60C -> thermal fan ramp!
  const fan = createComponent("fan_pwm", 654, 42, 5);
  const oled = createComponent("oled_sh1106", 636, 174, 6);
  const bt = createComponent("bluetooth_hc05", 648, 316, 7);

  for (const p of [bus, fader, dip, oled, fan, bt]) {
    assert.ok(renderPartBodySvg(p, true, false).length > 60, `Invalid SVG body for ${p.type}`);
    assert.ok(renderCatalogThumbSvg(p.type).includes("wb-part-thumb"), `Missing thumbnail for ${p.type}`);
  }

  const wires = [
    wire(bus.uid, "V1", mcu.uid, "3V3", "#ef4444"),
    wire(bus.uid, "G1", mcu.uid, "GND", "#64748b"),
    wire(fader.uid, "SIG", mcu.uid, "GPIO 35", "#f59e0b"),
    wire(dip.uid, "S1", mcu.uid, "GPIO 13", "#38bdf8"),
    wire(ntc.uid, "AO", mcu.uid, "GPIO 34", "#f59e0b"),
    wire(fan.uid, "PWM", mcu.uid, "GPIO 25", "#a78bfa"),
    wire(oled.uid, "SDA", mcu.uid, "GPIO 21", "#34d399"),
    wire(oled.uid, "SCL", mcu.uid, "GPIO 22", "#38bdf8"),
    wire(bt.uid, "TX", mcu.uid, "GPIO 16", "#38bdf8"),
  ];

  const allParts = [mcu, bus, fader, dip, ntc, fan, oled, bt];
  const logic = new Map();
  const log = stepLabSimulation(allParts, wires, "", 1.0, logic);

  assert.ok((fan.state.rpm ?? 0) >= 2400, `Expected thermal-coupled fan RPM >= 2400 at 60C, got ${fan.state.rpm}`);
  assert.ok((bt.state.lit ?? 0) > 0.2, "HC-05 Bluetooth must show active paired/TX state");
  assert.ok(oled.state.lines?.[0]?.includes("NTC:60.0C"), `SH1106 OLED must display live NTC telemetry, got: ${oled.state.lines?.[0]}`);
  assert.ok(log?.includes("fan:") && log?.includes("dip:0xA") && log?.includes("bt:tx"), `Expected fan/dip/bt in log, got: ${log}`);

  const scan = scanLabI2cBus(allParts, wires);
  assert.ok(scan.found.some((d) => d.addr.toLowerCase() === "0x3c"), "I2C scanner must detect SH1106 OLED at 0x3C");

  const nets = computeAllNets(allParts, wires);
  assert.ok(nets.length >= 6, `Expected >= 6 grouped nets, got ${nets.length}`);
  assert.ok(nets.some((n) => n.kind === "power") && nets.some((n) => n.kind === "gnd") && nets.some((n) => n.kind === "i2c"));

  const sketch = generateSketchFromLab(allParts, wires);
  for (const token of ["#include <Adafruit_SH110X.h>", "FADER_", "DIP_", "FAN_", "analogWrite", "Serial2.begin(9600"]) {
    assert.ok(sketch.includes(token), `Generated v9 sketch missing ${token}`);
  }
});

test("Circuit Lab v10 (72 parts): TMC2209, TFmini-S LiDAR, INA226, MCP4725, ADS1115, 30A ESC, Pinout Matrix, Analog Scope & Auto-Fix ERC", async () => {
  const { LAB_CATALOG, renderPartBodySvg, renderCatalogThumbSvg } = await import("../src/lab_parts");
  const {
    stepLabSimulation,
    computeMcuPinoutMatrix,
    recordAnalogTraces,
    autoFixCircuitIssues,
    scanLabI2cBus,
  } = await import("../src/lab_sim");
  const { labIcon } = await import("../src/lab_icons");

  assert.equal(LAB_CATALOG.length, 72, "Circuit Lab v10 catalog must contain 72 hardware parts");
  for (const ic of ["scope", "pinmap", "wrench"] as const) {
    assert.ok(labIcon(ic).includes("<svg") && labIcon(ic).includes("wb-ic"), `Missing v10 icon: ${ic}`);
  }

  const mcu = createMcuBoard("esp32", 372, 56);
  const tmc = createComponent("stepper_tmc2209", 648, 44, 1);
  const lidar = createComponent("lidar_tfmini", 38, 44, 2);
  lidar.state.value = 240; // 2.40m
  const ina226 = createComponent("ina226_power", 34, 172, 3);
  const dac = createComponent("dac_mcp4725", 648, 172, 4);
  const ads = createComponent("ads1115_adc", 34, 298, 5);
  const esc = createComponent("esc_bldc", 644, 298, 6);

  for (const p of [tmc, lidar, ina226, dac, ads, esc]) {
    assert.ok(renderPartBodySvg(p, true, false).length > 60, `Invalid SVG body for ${p.type}`);
    assert.ok(renderCatalogThumbSvg(p.type).includes("wb-part-thumb"), `Missing thumbnail for ${p.type}`);
  }

  const wires = [
    wire(tmc.uid, "STEP", mcu.uid, "GPIO 18", "#a78bfa"),
    wire(lidar.uid, "TX", mcu.uid, "GPIO 16", "#f43f5e"),
    wire(ina226.uid, "SDA", mcu.uid, "GPIO 21", "#34d399"),
    wire(dac.uid, "SDA", mcu.uid, "GPIO 21", "#34d399"),
    wire(ads.uid, "SDA", mcu.uid, "GPIO 21", "#34d399"),
    wire(esc.uid, "PWM", mcu.uid, "GPIO 26", "#fb923c"),
  ];

  const allParts = [mcu, tmc, lidar, ina226, dac, ads, esc];
  const logic = new Map();
  const analog = new Map();
  const log = stepLabSimulation(allParts, wires, "", 1.2, logic);
  recordAnalogTraces(allParts, analog);

  assert.ok((tmc.state.angle ?? 0) > 0, "TMC2209 must advance stepper angle when wired");
  assert.ok((esc.state.lit ?? 0) > 0.2 && (esc.state.value ?? 0) > 0, "30A BLDC ESC must arm and output throttle");
  assert.ok(log?.includes("lidar:2.40m") && log?.includes("P226:") && log?.includes("dac:") && log?.includes("adc:") && log?.includes("esc:"), `Unexpected v10 log: ${log}`);
  assert.ok(analog.size >= 4, `Expected >= 4 analog scope channels, got ${analog.size}`);

  // I2C scanner detects INA226 (0x41), MCP4725 (0x60), ADS1115 (0x48)
  const scan = scanLabI2cBus(allParts, wires);
  const addrs = new Set(scan.found.map((d) => d.addr.toLowerCase()));
  assert.ok(addrs.has("0x41") && addrs.has("0x60") && addrs.has("0x48"), `Missing v10 I2C devices in scan: ${Array.from(addrs).join(",")}`);

  // MCU Pinout Matrix checks shared I2C, used GPIO, free pins, and Input-Only ADC1 note
  const pinMatrix = computeMcuPinoutMatrix(allParts, wires);
  assert.equal(pinMatrix.find((r) => r.label === "GPIO 21")?.status, "shared");
  assert.equal(pinMatrix.find((r) => r.label === "GPIO 18")?.status, "used");
  assert.ok(pinMatrix.some((r) => r.status === "free"));
  assert.ok(pinMatrix.find((r) => r.gpio === 34)?.note.includes("Input-Only"));

  // Auto-Fix ERC resolves I2C address collision (two MPU6050 at 0x68) & inserts 220R on bare LED
  const imu1 = createComponent("mpu6050", 40, 40, 10);
  const imu2 = createComponent("mpu6050", 40, 140, 11);
  const bareLed = createComponent("led", 650, 40, 12);
  const fixParts = [mcu, imu1, imu2, bareLed];
  const fixWires = [
    wire(imu1.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(imu2.uid, "SDA", mcu.uid, "GPIO 21"),
    wire(bareLed.uid, "A", mcu.uid, "GPIO 25"),
    wire(bareLed.uid, "K", mcu.uid, "GND"),
  ];
  const fixRes = autoFixCircuitIssues(fixParts, fixWires, 20);
  assert.equal(fixRes.fixedCount, 2, `Expected 2 ERC auto-fixes (I2C + bare LED), got ${fixRes.fixedCount}`);
  assert.equal(imu2.props.i2cAddr, "0x69", "Colliding MPU6050 must be auto-reassigned to 0x69");
  assert.ok(fixParts.some((p) => p.type === "resistor" && p.props.ohms === 220), "Bare LED must get an auto-inserted 220R resistor");

  // C++ Codegen includes all v10 headers & macros
  const sketch = generateSketchFromLab(allParts, wires);
  for (const token of ["#include <TMCStepper.h>", "#include <INA226_WE.h>", "#include <Adafruit_MCP4725.h>", "#include <Adafruit_ADS1X15.h>", "ESC_", "TFmini-S LiDAR"]) {
    assert.ok(sketch.includes(token), `Generated v10 sketch missing ${token}`);
  }
});

test("Circuit Lab v10 Final Polish: ANODE bare LED Auto-Fix, ESP32 Auto-Wire output safety, v10 Thermal Map & Full Design Report", async () => {
  const {
    autoFixCircuitIssues,
    computeAutoWirePlan,
    computePartThermalMap,
    generateCircuitReportMarkdown,
  } = await import("../src/lab_sim");

  const mcu = createMcuBoard("esp32", 372, 56);
  const led = createComponent("led", 650, 40, 1);
  const fan = createComponent("fan_pwm", 650, 160, 2);
  const mq2 = createComponent("mq2_gas", 40, 40, 3);
  const lock = createComponent("solenoid_lock", 40, 160, 4);
  lock.state.toggled = true;

  // 1. Auto-Fix ERC must catch real canvas LED wired on ANODE/GND
  const parts = [mcu, led, fan, mq2, lock];
  const wires = [
    wire(led.uid, "ANODE", mcu.uid, "GPIO 25"),
    wire(led.uid, "GND", mcu.uid, "GND"),
  ];
  const fix = autoFixCircuitIssues(parts, wires, 10);
  assert.equal(fix.fixedCount, 1, "Must auto-insert 220R on real canvas LED wired via ANODE");
  assert.ok(parts.some((p) => p.type === "resistor" && p.props.ohms === 220));

  // 2. Auto-Wire Plan must NEVER route PWM/output pins to ESP32 Input-Only (34/35/36/39) or Boot Strap (12)
  const fanPlan = computeAutoWirePlan(parts, wires, fan.uid);
  const forbidden = new Set([12, 34, 35, 36, 39]);
  for (const edge of fanPlan) {
    const mp = mcu.pins.find((p) => p.id === edge.toPin);
    if (mp?.gpio !== undefined) {
      assert.ok(!forbidden.has(mp.gpio), `Auto-Wire must not route Fan output to forbidden ESP32 GPIO ${mp.gpio}`);
    }
  }

  // 3. Thermal map models MQ-2 SnO2 heater and energized Solenoid Lock accurately
  const th = computePartThermalMap(parts, true, "none");
  assert.ok((th.get(mq2.uid)?.tempC ?? 0) >= 50, "MQ-2 internal heater must register >= 50C in FLIR thermal map");
  assert.ok((th.get(lock.uid)?.tempC ?? 0) >= 70, "Energized 12V Solenoid Lock must register >= 70C");

  // 4. Full Markdown Design Report includes all engineering sections
  const report = generateCircuitReportMarkdown(parts, wires);
  for (const sec of [
    "# ASTRO Circuit Lab — Full Hardware Design Report",
    "## 1. Electrical Rules Check (ERC)",
    "## 2. MCU Pinout Utilization",
    "## 3. Electrical Nets",
    "Bill of Materials",
    "Pin-to-Pin Wiring Table",
  ]) {
    assert.ok(report.includes(sec), `Design Report missing section: ${sec}`);
  }
});

test("Scope & Split Pro v1: Channel Stats (RMS/P2P), Math Channel (ERR/d/dt/ABS), FFT Windows & Biquad Notch C++", async () => {
  const { computeChannelStats, computeMathChannel } = await import("../src/oscilloscope");
  const { computeWindowWeight, computeFftSpectrum, generateBiquadNotchCpp } = await import("../src/fft");

  // 1. Per-channel true RMS & Peak-to-Peak stats (NaN-safe)
  const st = computeChannelStats([-10, 10, -10, 10, NaN]);
  assert.ok(st !== null);
  assert.equal(st!.min, -10);
  assert.equal(st!.max, 10);
  assert.equal(st!.p2p, 20);
  assert.equal(st!.avg, 0);
  assert.ok(Math.abs(st!.rms - 10) < 1e-6, `Expected RMS=10 for ±10 square wave, got ${st!.rms}`);

  // 2. Derived Math Channel: ERR (Ch0 - Ch1), ABS (|Ch1|), DERIV (d/dt)
  const ts = [0, 1000, 2000, 3000];
  const ch0 = [30, 30, 30, 30];
  const ch1 = [-5, 10, 25, 40];
  const err = computeMathChannel(ts, [ch0, ch1], 0, 3, "err");
  assert.deepEqual(err, [35, 20, 5, -10]);
  const abs = computeMathChannel(ts, [ch0, ch1], 0, 3, "abs");
  assert.deepEqual(abs, [5, 10, 25, 40]);
  const deriv = computeMathChannel(ts, [ch0, ch1], 0, 3, "deriv");
  assert.ok(deriv[1] > 0 && deriv[2] > 0, "Positive slope must yield positive derivative");

  // 3. FFT Window functions (Hann, Hamming, Blackman, Rect) & spectrum peak accuracy
  assert.equal(computeWindowWeight(0, 64, "rect"), 1.0);
  assert.ok(computeWindowWeight(0, 64, "hamming") > 0.05 && computeWindowWeight(0, 64, "hann") === 0);
  assert.ok(computeWindowWeight(32, 65, "blackman") > 0.99);

  const N = 512;
  const fs = 1000;
  const sineTs = Array.from({ length: N }, (_, i) => i * (1_000_000 / fs));
  const sineCh = Array.from({ length: N }, (_, i) => 5.0 * Math.sin((2 * Math.PI * 125 * i) / fs));
  const spec = computeFftSpectrum(sineCh, sineTs, N, "blackman");
  assert.ok(spec !== null && Math.abs(spec!.peakFreq - 125) < 4, `Expected 125Hz peak with Blackman window, got ${spec?.peakFreq}`);

  // 4. Auto-Advised Biquad Notch Filter C++ codegen
  const cpp = generateBiquadNotchCpp({ centerHz: 125.0, qFactor: 4.2, lowHz: 110, highHz: 140, prominenceDb: 18 }, 1000);
  assert.ok(cpp.includes("struct BiquadNotch") && cpp.includes("125.0f") && cpp.includes("4.20f"));
});

test("Scope & Split Pro v2: Real-Time PID & Resonance Diagnostic Advisor covers all closed-loop regimes", async () => {
  const { diagnosePidResponse } = await import("../src/oscilloscope");

  const resDiag = diagnosePidResponse(null, 128, 18);
  assert.equal(resDiag.status, "critical");
  assert.ok(resDiag.headline.includes("128 Hz") && resDiag.advice.includes("NOTCH C++"));

  const osDiag = diagnosePidResponse({ riseTimeMs: 90, settlingTimeMs: 420, overshootPct: 28.5, steadyStateError: 0.2, stepSize: 35 });
  assert.equal(osDiag.status, "critical");
  assert.ok(osDiag.headline.includes("Overshoot"));

  const offsetDiag = diagnosePidResponse({ riseTimeMs: 140, settlingTimeMs: 310, overshootPct: 4.0, steadyStateError: 3.1, stepSize: 35 });
  assert.equal(offsetDiag.status, "warn");
  assert.ok(offsetDiag.advice.includes("Increase Ki"));

  const slowDiag = diagnosePidResponse({ riseTimeMs: 560, settlingTimeMs: 820, overshootPct: 0.0, steadyStateError: 0.1, stepSize: 35 });
  assert.equal(slowDiag.status, "warn");
  assert.ok(slowDiag.headline.includes("Sluggish"));

  const goodDiag = diagnosePidResponse({ riseTimeMs: 115, settlingTimeMs: 220, overshootPct: 3.2, steadyStateError: 0.15, stepSize: 35 });
  assert.equal(goodDiag.status, "optimal");
  assert.ok(goodDiag.headline.includes("Locked-In"));
});

test("Code IDE Pro v1: Symbol Outline, Breadcrumb Scope Resolver & C/C++ Auto-Formatter", async () => {
  const { extractCppSymbols, getScopeAtLine, formatCppCode } = await import("../src/code_intel");

  const sketch = `#define MOTOR_PIN 25
enum class Mode { IDLE, RUN };
struct PidState {
  float kp;
  float ki;
};
void IRAM_ATTR onEncoder() {
  // isr
}
void setup() {
  Serial.begin(115200);
}
void loop() {
  int x = 1;
}`;
  const syms = extractCppSymbols(sketch);
  assert.ok(syms.some((s) => s.kind === "macro" && s.name === "MOTOR_PIN" && s.line === 1));
  assert.ok(syms.some((s) => s.kind === "enum" && s.name === "Mode" && s.line === 2));
  assert.ok(syms.some((s) => s.kind === "struct" && s.name === "PidState" && s.line === 3));
  assert.ok(syms.some((s) => s.kind === "function" && s.name === "onEncoder" && s.line === 7));
  assert.ok(syms.some((s) => s.kind === "setup" && s.name === "setup"));
  assert.ok(syms.some((s) => s.kind === "loop" && s.name === "loop"));

  const scopeInLoop = getScopeAtLine(syms, 14);
  assert.equal(scopeInLoop?.name, "loop");
  const scopeInStruct = getScopeAtLine(syms, 4);
  assert.equal(scopeInStruct?.name, "PidState");

  const messy = `#include <Arduino.h>\nvoid loop(){\nif(true){\nSerial.println("hi }");\n}\n}\n`;
  const formatted = formatCppCode(messy, 2);
  assert.ok(formatted.includes("  if(true){\n    Serial.println(\"hi }\");\n  }\n}"));
});

test("Code IDE Pro v2: Embedded Linter FreeRTOS return trap, blocking while WDT, unsafe sprintf/strcpy & Fix All Safe", async () => {
  const { lintEmbeddedCode, applyAllSafeLintFixes } = await import("../src/linter");

  const riskySketch = `#include <Arduino.h>
int isrCount = 0;
void onPulse() {
  isrCount++;
}
void oneShotTask(void* pv) {
  Serial.println("done");
}
void setup() {
  attachInterrupt(digitalPinToInterrupt(32), onPulse, RISING);
  xTaskCreatePinnedToCore(oneShotTask, "oneshot", 4096, nullptr, 1, nullptr, 1);
  pinMode(6, OUTPUT);
  pinMode(34, OUTPUT);
}
void loop() {
  char buf[32];
  sprintf(buf, "val=%d", isrCount);
  strcpy(buf, "ok");
  String msg = "a";
  msg.concat("b");
  while (digitalRead(4) == LOW);
}`;
  const issues = lintEmbeddedCode(riskySketch, "esp32");
  assert.ok(issues.some((i) => i.rule === "freertos-task-return-trap"), "Must catch FreeRTOS task returning without vTaskDelete(NULL)");
  assert.ok(issues.some((i) => i.rule === "isr-missing-volatile"), "Must catch missing volatile");
  assert.ok(issues.some((i) => i.rule === "isr-missing-iram"), "Must catch missing IRAM_ATTR");
  assert.ok(issues.some((i) => i.rule === "unsafe-c-string" && i.title.includes("sprintf")), "Must catch unsafe sprintf");
  assert.ok(issues.some((i) => i.rule === "unsafe-c-string" && i.title.includes("strcpy")), "Must catch unsafe strcpy");
  assert.ok(issues.some((i) => i.rule === "blocking-while-wdt"), "Must catch blocking while() without yield()");
  assert.ok(issues.some((i) => i.rule === "string-heap-frag"), "Must catch String allocation/concat inside loop()");
  assert.ok(issues.some((i) => i.rule === "esp32-flash-pins-fatal"), "Must catch ESP32 SPI Flash GPIO 6");
  assert.ok(issues.some((i) => i.rule === "esp32-input-only"), "Must catch ESP32 Input-Only GPIO 34");

  const fixed = applyAllSafeLintFixes(riskySketch, "esp32");
  assert.ok(fixed.appliedCount >= 5, `Expected >=5 safe fixes applied, got ${fixed.appliedCount}`);
  assert.ok(fixed.code.includes("vTaskDelete(NULL);"));
  assert.ok(fixed.code.includes("volatile int isrCount = 0;"));
  assert.ok(fixed.code.includes("void IRAM_ATTR onPulse("));
  assert.ok(fixed.code.includes("snprintf(buf, sizeof(buf),"));
  assert.ok(fixed.code.includes("while (digitalRead(4) == LOW) { yield(); }"));
});

test("Code IDE Pro v3: Pin Usage Summary Table detects conflicts, SPI Flash fatal, Input-Only & Strapping", async () => {
  const { extractSketchPinUsage } = await import("../src/code_intel");

  const code = `
#define MOTOR_PWM_PIN 25
#define LED_PIN 25
#define FLASH_BAD_PIN 6
#define IN_ONLY_PIN 34
#define STRAP_PIN 12
void setup() {
  pinMode(MOTOR_PWM_PIN, OUTPUT);
  pinMode(IN_ONLY_PIN, OUTPUT);
  pinMode(STRAP_PIN, OUTPUT);
  Wire.begin(21, 22);
}`;
  const pins = extractSketchPinUsage(code, "esp32");
  const p25 = pins.find((p) => p.gpioNum === 25);
  assert.ok(p25 && p25.conflict && p25.aliases.length === 2, "GPIO 25 must flag alias conflict");
  assert.equal(pins.find((p) => p.gpioNum === 6)?.hazard, "flash-fatal");
  assert.equal(pins.find((p) => p.gpioNum === 34)?.hazard, "input-only");
  assert.equal(pins.find((p) => p.gpioNum === 12)?.hazard, "strapping");
  assert.ok(pins.find((p) => p.gpioNum === 21)?.modes.includes("I2C SDA"));
  assert.ok(pins.find((p) => p.gpioNum === 22)?.modes.includes("I2C SCL"));
});

test("Code IDE Pro v4: GCC/Clang Compiler Parser & Build History Flash/RAM Delta", async () => {
  const { parseCompilerDiagnostics, computeBuildDelta } = await import("../src/code_intel");

  const gccOut = `E:\\Astro\\sketches\\rover.ino:42:13: error: 'foo' was not declared in this scope
/home/dev/pid.cpp:18:5: warning: unused variable 'dt' [-Wunused-variable]
E:\\Astro\\sketches\\rover.ino:42:13: note: suggested alternative: 'for'`;
  const diags = parseCompilerDiagnostics(gccOut);
  assert.equal(diags.length, 3);
  assert.equal(diags[0].line, 42);
  assert.equal(diags[0].col, 13);
  assert.equal(diags[0].severity, "error");
  assert.equal(diags[1].severity, "warning");
  assert.equal(diags[2].severity, "note");

  const delta = computeBuildDelta(
    {
      id: "1",
      timestamp: 1000,
      file: "rover.ino",
      board: "ESP32",
      success: true,
      durationMs: 1200,
      flashUsed: 250000,
      ramUsed: 20000,
      errorCount: 0,
      warningCount: 0,
    },
    { flashUsed: 254096, ramUsed: 19488 }
  );
  assert.equal(delta.flashDelta, 4096);
  assert.equal(delta.ramDelta, -512);
});

test("Code IDE Pro v5: Serial Dual Hex-Dump, ms Timestamps, Plotter Auto-Detector (KV & CSV) & Live ESP32 Panic Detector", async () => {
  const {
    formatSerialTimestamp,
    formatSerialPayload,
    extractSerialPlotterSample,
    detectEsp32Panic,
  } = await import("../src/code_intel");

  const ts = formatSerialTimestamp(new Date(2026, 0, 1, 9, 5, 7, 42));
  assert.equal(ts, "[09:05:07.042]");

  assert.equal(formatSerialPayload("AB", "ascii"), "AB");
  assert.equal(formatSerialPayload("AB", "hex"), "41 42");
  const dual = formatSerialPayload("HELLO", "dual");
  assert.ok(dual.includes("0000 |") && dual.includes("48 45 4C 4C 4F") && dual.includes("| HELLO"));

  const kv = extractSerialPlotterSample("target:45.0,measured:42.5,pwm:12.3");
  assert.ok(kv && kv.format === "kv");
  assert.deepEqual(kv!.labels, ["target", "measured", "pwm"]);
  assert.deepEqual(kv!.values, [45, 42.5, 12.3]);

  const csv = extractSerialPlotterSample("10.5, -2.25, 0.0");
  assert.ok(csv && csv.format === "csv");
  assert.deepEqual(csv!.values, [10.5, -2.25, 0]);
  assert.equal(extractSerialPlotterSample("Guru Meditation Error: Core 1 panic'ed (LoadProhibited)"), null);

  assert.equal(detectEsp32Panic("Guru Meditation Error: Core 1 panic'ed (LoadProhibited)")?.kind, "LoadProhibited");
  assert.equal(detectEsp32Panic("Guru Meditation Error: Core 0 panic'ed (StoreProhibited)")?.kind, "StoreProhibited");
  assert.equal(detectEsp32Panic("***ERROR*** A stack overflow in task ctrl has been detected. Stack canary watchpoint triggered")?.kind, "Stack Canary");
  assert.equal(detectEsp32Panic("Brownout detector was triggered")?.kind, "Brownout");
  assert.equal(detectEsp32Panic("Task watchdog got triggered. The following tasks did not reset the watchdog")?.kind, "Task WDT");
  const bt = detectEsp32Panic("Backtrace: 0x400d1a2c:0x3ffb2210 0x400d1b84:0x3ffb2230");
  assert.equal(bt?.kind, "Backtrace");
  assert.equal(bt?.addresses.length, 2);
});

test("Code IDE Pro v6: ANSI SGR Escape Renderer & ESP-IDF/Zephyr Log Level Classifier", async () => {
  const { parseAnsiSegments, detectFirmwareLogLevel } = await import("../src/code_intel");

  const segs = parseAnsiSegments("\x1b[1;32mI (1240) ASTRO:\x1b[0m IMU OK \x1b[31mERR\x1b[0m");
  assert.equal(segs.length, 3);
  assert.equal(segs[0].text, "I (1240) ASTRO:");
  assert.equal(segs[0].bold, true);
  assert.equal(segs[0].color, "#4ade80");
  assert.equal(segs[1].text, " IMU OK ");
  assert.equal(segs[1].color, undefined);
  assert.equal(segs[2].color, "#fb7185");

  assert.equal(detectFirmwareLogLevel("\x1b[0;31mE (420) wifi: auth fail\x1b[0m"), "err");
  assert.equal(detectFirmwareLogLevel("W (500) twai: queue 80%"), "warn");
  assert.equal(detectFirmwareLogLevel("I (510) main: ready"), "info");
  assert.equal(detectFirmwareLogLevel("D (520) sensor: raw=12"), "dbg");
  assert.equal(detectFirmwareLogLevel("<wrn> ble: rssi low"), "warn");
  assert.equal(detectFirmwareLogLevel(">>> SET kp 8.0"), "tx");
  assert.equal(detectFirmwareLogLevel("[ASTRO] Connected"), "sys");
});

test("Code IDE Pro v7: HEX Serial TX Parser, Sketch Baud Mismatch Detector & TODO/FIXME Scanner", async () => {
  const { parseHexSendInput, detectSketchBaudRate, extractTodoTags } = await import("../src/code_intel");

  const hexOk = parseHexSendInput("0xAA, 55 01 0D");
  assert.equal(hexOk.ok, true);
  if (hexOk.ok) {
    assert.deepEqual(hexOk.bytes, [0xaa, 0x55, 0x01, 0x0d]);
    assert.equal(hexOk.hexLabel, "AA 55 01 0D");
  }
  assert.equal(parseHexSendInput("ZZ 12").ok, false);

  const sketch = `
// Serial.begin(9600); // commented out old rate
void setup() {
  Serial.begin(921600);
  // TODO: tune Ki gain on real rover
  /* FIXME: handle I2C bus recovery */
  // HACK: temporary offset
}`;
  assert.equal(detectSketchBaudRate(sketch), 921600);
  const todos = extractTodoTags(sketch);
  assert.equal(todos.length, 3);
  assert.equal(todos[0].tag, "TODO");
  assert.equal(todos[1].tag, "FIXME");
  assert.equal(todos[2].tag, "HACK");
});

test("Code IDE Pro v8: Live Sketch Metrics & Static RAM Estimator", async () => {
  const { computeSketchMetrics } = await import("../src/code_intel");

  const code = `#include <Arduino.h>
#include <Wire.h>
uint8_t rxBuf[256];
float pidGain = 4.5f;
void setup() {
  Serial.begin(115200);
}
void loop() {
  // idle
}`;
  const m = computeSketchMetrics(code);
  assert.equal(m.includes, 2);
  assert.equal(m.functions, 2);
  assert.equal(m.estimatedStaticRamBytes, 260);
  assert.ok(m.totalLines >= 10 && m.bytes > 100);
});

test("Code IDE Pro v9: Bitwise & Register Lab Converter (Hex/Bin/Dec/Bit-Shifts)", async () => {
  const { convertNumberRepresentations } = await import("../src/code_intel");

  const hex = convertNumberRepresentations("0xA5");
  assert.equal(hex.ok, true);
  if (hex.ok) {
    assert.equal(hex.unsigned32, 165);
    assert.equal(hex.bin, "0b1010_0101");
    assert.deepEqual(hex.activeBits, [0, 2, 5, 7]);
  }

  const mask = convertNumberRepresentations("(1 << 5) | (1 << 2)");
  assert.equal(mask.ok, true);
  if (mask.ok) {
    assert.equal(mask.unsigned32, 36);
    assert.equal(mask.hex, "0x24");
  }

  const neg = convertNumberRepresentations("-1");
  assert.equal(neg.ok, true);
  if (neg.ok) {
    assert.equal(neg.signed32, -1);
    assert.equal(neg.hex, "0xFFFFFFFF");
  }
  assert.equal(convertNumberRepresentations("alert(1)").ok, false);
});

test("Code IDE Pro v10: ESP32 Partition Table Fit Analyzer & Multi-File Workspace Search", async () => {
  const { evaluatePartitionFit, searchAcrossFiles } = await import("../src/code_intel");

  // 1.5 MB firmware overflows Default 4MB OTA (1.25 MB slot) but fits Huge APP (3 MB slot)
  const bigBin = 1500 * 1024;
  const defFit = evaluatePartitionFit("default_4mb", bigBin);
  assert.equal(defFit.fits, false);
  const hugeFit = evaluatePartitionFit("huge_app_4mb", bigBin);
  assert.equal(hugeFit.fits, true);
  assert.ok(hugeFit.freeKb > 1500);

  const files = [
    { path: "rover/main.ino", content: "void setup() {\n  Wire.begin(21, 22);\n}\n" },
    { path: "rover/imu.h", content: "// MPU6050\n#define IMU_ADDR 0x68\nWire.beginTransmission(IMU_ADDR);\n" },
  ];
  const plain = searchAcrossFiles(files, "Wire.begin");
  assert.equal(plain.length, 2);
  assert.equal(plain[0].path, "rover/main.ino");
  assert.equal(plain[0].line, 2);

  const rx = searchAcrossFiles(files, "0x[0-9a-f]{2}", { regexp: true });
  assert.equal(rx.length, 1);
  assert.equal(rx[0].path, "rover/imu.h");
});

test("Parts Studio Pro v1: 4-Band Resistor Color Decoder & SMD Code Decoder (472, 1001, 4R7, R22)", async () => {
  const { decode4BandResistor, decodeSmdResistorCode, formatOhms } = await import("../src/parts_calc");

  const r47k = decode4BandResistor(4, 7, 100, 5);
  assert.equal(r47k.ohms, 4700);
  assert.ok(r47k.formatted.includes("4.7 kΩ"));
  assert.equal(r47k.bands.length, 4);

  const smd3 = decodeSmdResistorCode("472");
  assert.equal(smd3.ok, true);
  if (smd3.ok) assert.equal(smd3.ohms, 4700);

  const smd4 = decodeSmdResistorCode("1001");
  assert.equal(smd4.ok, true);
  if (smd4.ok) assert.equal(smd4.ohms, 1000);

  const smdR = decodeSmdResistorCode("4R7");
  assert.equal(smdR.ok, true);
  if (smdR.ok) assert.equal(smdR.ohms, 4.7);

  const smdSub = decodeSmdResistorCode("R22");
  assert.equal(smdSub.ok, true);
  if (smdSub.ok) assert.equal(smdSub.ohms, 0.22);

  assert.equal(decodeSmdResistorCode("XYZ").ok, false);
  assert.equal(formatOhms(2_200_000), "2.2 MΩ");
});

test("Parts Studio Pro v2: RC Low-Pass Filter, IPC-2221 PCB Trace Width & MOSFET Thermal Tj", async () => {
  const { computeRcFilter, computePcbTraceWidth, computeMosfetThermal } = await import("../src/parts_calc");

  const rc = computeRcFilter(1000, 0.1, 1000);
  assert.ok(rc.cutoffHz > 1580 && rc.cutoffHz < 1600, `Expected ~1591.5 Hz, got ${rc.cutoffHz}`);
  assert.ok(rc.cppSnippet.includes("LPF_ALPHA"));

  const trace = computePcbTraceWidth(3.0, 1, 10);
  assert.ok(trace.extWidthMm > 1.0 && trace.intWidthMm > trace.extWidthMm);
  assert.ok(trace.resistanceOhmPerM > 0);

  const cool = computeMosfetThermal(2, 10, 62, 25);
  assert.equal(cool.status, "safe");
  const hot = computeMosfetThermal(12, 18, 62, 25);
  assert.equal(hot.status, "critical");
  assert.ok(hot.junctionTempC > 125);
});

test("Parts Studio Pro v3: Diff-Drive Kinematics, Solar Sizing, ADC Quantization & LDO vs Buck", async () => {
  const {
    computeDiffDriveKinematics,
    computeSolarOffGridSizing,
    computeAdcQuantization,
    computeLdoVsBuck,
  } = await import("../src/parts_calc");

  const straight = computeDiffDriveKinematics(65, 200, 120, 120, 600);
  assert.equal(straight.turnRadiusM, null);
  assert.ok(straight.linearMps > 0.4 && straight.mmPerTick > 0.3);

  const turn = computeDiffDriveKinematics(65, 200, 100, 150, 600);
  assert.ok(turn.angularRadPerSec > 0 && turn.turnRadiusM !== null && turn.turnRadiusM > 0);

  const solar = computeSolarOffGridSizing(45, 3.7, 4, 3);
  assert.ok(solar.dailyWh > 3.5 && solar.recommendedPanelW > 1.2 && solar.recommendedBatteryMah > 3500);

  const adc = computeAdcQuantization(3.3, 12, 5.7);
  assert.equal(adc.steps, 4096);
  assert.ok(adc.lsbMv > 0.8 && adc.lsbMv < 0.82);
  assert.ok(adc.maxMeasurableV > 18.7);

  const lb = computeLdoVsBuck(12, 3.3, 250);
  assert.equal(lb.recommendBuck, true);
  assert.ok(lb.ldoHeatWatts > 2.0 && lb.buckHeatWatts < 0.3 && lb.batterySavingsPct > 60);
});

test("Parts Studio Pro v4: 32-Chip Robotics I2C Address Registry Search", async () => {
  const { I2C_ADDRESS_REGISTRY, lookupI2cRegistry } = await import("../src/parts_calc");

  assert.ok(I2C_ADDRESS_REGISTRY.length >= 25, `Expected >= 25 I2C registry entries, got ${I2C_ADDRESS_REGISTRY.length}`);
  assert.ok(lookupI2cRegistry("MPU6050").some((d) => d.hex === "0x68"));
  assert.ok(lookupI2cRegistry("0x76").some((d) => d.chip.includes("BME280")));
  assert.ok(lookupI2cRegistry("TCA9548A").some((d) => d.hex === "0x70"));
});

test("Parts Studio Pro v5: Stack Composer Presets, Auto-Resolve Conflicts & BOM Markdown/CSV Export", async () => {
  const {
    COMPOSER_CATALOG,
    COMPOSER_STACK_PRESETS,
    autoResolveComposerConflicts,
    summarizeComposerPowerAndBom,
    generateComposerBomMarkdown,
    generateComposerBomCsv,
    auditWiring,
  } = await import("../src/composer");

  assert.ok(COMPOSER_STACK_PRESETS.length >= 6);
  const catalogIds = new Set(COMPOSER_CATALOG.map((c) => c.id));
  for (const preset of COMPOSER_STACK_PRESETS) {
    assert.ok(preset.partIds.length >= 2);
    for (const id of preset.partIds) {
      assert.ok(catalogIds.has(id), `Preset ${preset.id} references unknown catalog part ${id}`);
    }
  }

  // Simulate MPU6050 (0x68) + DS3231 (0x68) I2C collision + two HC-SR04 sharing GPIO 14/27
  const placed = [
    { uid: "p1", partId: "mpu6050", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
    { uid: "p2", partId: "ds3231", pins: { SDA: "GPIO 21", SCL: "GPIO 22" }, i2cAddr: "0x68" },
    { uid: "p3", partId: "hcsr04", pins: { TRIG: "GPIO 14", ECHO: "GPIO 27" } },
    { uid: "p4", partId: "hcsr04", pins: { TRIG: "GPIO 14", ECHO: "GPIO 27" } },
  ];
  const before = auditWiring(placed, "esp32");
  assert.ok(before.audits.some((c) => c.title.includes("0x68") || c.detail.includes("0x68")), "Must detect I2C 0x68 collision before auto-fix");

  const res = autoResolveComposerConflicts(placed, "esp32");
  assert.ok(res.fixedCount >= 2, `Expected >=2 conflicts auto-resolved, got ${res.fixedCount} (${res.actions.join("; ")})`);
  assert.notEqual(res.placed[0].i2cAddr, res.placed[1].i2cAddr, "Auto-fix must reassign colliding 0x68 address");
  assert.notEqual(res.placed[2].pins.TRIG, res.placed[3].pins.TRIG, "Auto-fix must reassign colliding TRIG pin");

  const summary = summarizeComposerPowerAndBom(placed);
  assert.equal(summary.rows.length, 3);
  assert.ok(summary.logicMa > 0 && summary.estUsd > 0 && summary.totalMa === summary.logicMa + summary.extMa);

  const md = generateComposerBomMarkdown(placed, "esp32");
  const csv = generateComposerBomCsv(placed, "esp32");
  assert.ok(md.includes("Hardware Stack BOM") && md.includes("MPU6050"));
  assert.ok(csv.startsWith("board,qty,module,category,bus,i2c_addr,"));
});

test("Parts Studio Pro v6: 555 Astable, Buck Inductor, UART Baud Error, SPI Frame Time, Decoupling Cap & NTC Beta", async () => {
  const {
    compute555Astable,
    computeBuckInductor,
    computeUartBaudError,
    computeSpiTransfer,
    computeDecouplingCap,
    computeNtcThermistor,
  } = await import("../src/parts_calc");

  const t5 = compute555Astable(1000, 10000, 0.1);
  assert.ok(t5.freqHz > 680 && t5.freqHz < 700 && t5.dutyPct > 50);

  const bk = computeBuckInductor(12, 5, 2, 500, 30);
  assert.ok(bk.inductanceUh > 9 && bk.peakInductorAmps > 2.2);

  const avrBad = computeUartBaudError(16, 115200);
  assert.equal(avrBad.safe, false, "16MHz AVR @ 115200bps 16x oversample exceeds 2% baud error");
  const espGood = computeUartBaudError(80, 115200);
  assert.equal(espGood.safe, true);

  const spi = computeSpiTransfer(80, 4, 1024);
  assert.equal(spi.spiClockMhz, 20);
  assert.ok(spi.transferUs > 400 && spi.maxFramesPerSec > 2000);

  const cap = computeDecouplingCap(300, 0.15, 0.5);
  assert.equal(cap.recommendedStandardUf, 1000);

  const ntc25 = computeNtcThermistor(10000, 10000, 3950);
  assert.ok(Math.abs(ntc25.tempC - 25) < 0.05);
  assert.ok(ntc25.cppSnippet.includes("ntcTempC"));
});

test("Parts Studio Pro v7: Quick I2C Conflict Checker, 6-Board MCU Pinout DB & 22-Module Stack Composer", async () => {
  const { checkI2cAddressList, MCU_PINOUT_DB } = await import("../src/parts_calc");
  const { COMPOSER_CATALOG } = await import("../src/composer");
  const { renderPartIllustration } = await import("../src/part_visuals");

  const clash = checkI2cAddressList("MPU6050, DS3231, 0x3C");
  assert.equal(clash.resolved.length, 3);
  assert.equal(clash.collisions.length, 1);
  assert.equal(clash.collisions[0].hex, "0x68");

  const clean = checkI2cAddressList("BME280, SSD1306, VL53L0X");
  assert.equal(clean.collisions.length, 0);

  assert.equal(MCU_PINOUT_DB.length, 6, "Must cover 6 MCU boards in Pinout & Boot-Safety DB");
  const esp32 = MCU_PINOUT_DB.find((b) => b.id === "esp32")!;
  assert.ok(esp32.pins.some((p) => p.safety === "FLASH_FATAL" && p.pin.includes("6-11")));

  assert.equal(COMPOSER_CATALOG.length, 22, "Stack Composer catalog must contain 22 modules");
  for (const id of ["ads1115", "tca9548a", "hx711", "gps-neo6m", "lora-sx1278", "ws2812b"]) {
    assert.ok(renderPartIllustration(id).includes("<svg"), `Missing custom SVG for ${id}`);
  }
});

test("board catalog: shared JSON drives pinout, library budgets, home and workbench metadata", async () => {
  const { BOARD_CATALOG, BOARD_BY_ID } = await import("../src/board_catalog");
  const { PINOUT_BOARDS } = await import("../src/pinout_intel");
  const { BOARD_MEMORY_BUDGETS } = await import("../src/lib_intel");
  const { MCU_PINOUT_DB } = await import("../src/parts_calc");

  assert.equal(BOARD_CATALOG.length, 8, "canonical catalog must contain 8 boards");
  assert.equal(new Set(BOARD_CATALOG.map((b) => b.id)).size, 8, "board ids must be unique");
  assert.equal(new Set(BOARD_CATALOG.map((b) => b.fqbn)).size, 8, "board FQBNs must be unique");
  assert.deepEqual(Object.keys(PINOUT_BOARDS).sort(), BOARD_CATALOG.map((b) => b.id).sort());
  for (const board of BOARD_CATALOG) {
    const pinout = PINOUT_BOARDS[board.id];
    assert.ok(pinout, `missing pinout for ${board.id}`);
    assert.equal(pinout.specs.clockMhz, board.clock_mhz, `clock mismatch for ${board.id}`);
    assert.equal(pinout.specs.flashKb, board.flash_kb, `flash mismatch for ${board.id}`);
    assert.equal(pinout.specs.sramKb, board.ram_kb, `RAM mismatch for ${board.id}`);
    assert.ok(board.badge && board.tagline && board.workbench_label, `missing UI metadata for ${board.id}`);
  }
  for (const mcu of MCU_PINOUT_DB) {
    assert.ok(BOARD_BY_ID[mcu.id], `MCU pinout references unknown board ${mcu.id}`);
  }
  for (const [arch, budget] of Object.entries(BOARD_MEMORY_BUDGETS)) {
    const board = BOARD_CATALOG.find((b) => b.arch === arch && b.lib_label);
    assert.ok(board, `missing library budget board for ${arch}`);
    assert.equal(budget.arduinoFqbn, board!.fqbn, `FQBN mismatch for ${arch}`);
    assert.equal(budget.label, board!.lib_label, `label mismatch for ${arch}`);
    assert.equal(budget.flashKb, board!.lib_flash_kb, `flash budget mismatch for ${arch}`);
    assert.equal(budget.ramKb, board!.lib_ram_kb, `RAM budget mismatch for ${arch}`);
  }
  const home = readFileSync("src/home.ts", "utf8");
  const workbench = readFileSync("src/workbench.ts", "utf8");
  assert.ok(home.includes("BOARD_CATALOG"));
  assert.ok(workbench.includes("BOARD_CATALOG"));
});

test("Library Manager Pro v1: Curated 37-Library Catalog, Multi-Layer Filters, Sorting & Zero-Emoji Integrity", async () => {
  const { CURATED_LIBS, filterAndSortLibraries, mapBoardIdToLibArch } = await import("../src/lib_intel");

  assert.ok(CURATED_LIBS.length >= 30, `Expected >= 30 curated libraries, got ${CURATED_LIBS.length}`);
  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const lib of CURATED_LIBS) {
    assert.ok(lib.name && lib.header && lib.latestVersion && lib.minimalExample, `Incomplete metadata for ${lib.id}`);
    assert.ok(lib.availableVersions.includes(lib.latestVersion), `availableVersions must include latestVersion for ${lib.name}`);
    assert.equal(emojiRe.test(lib.sentence), false, `Emoji found in ${lib.name} description`);
  }

  const espCan = filterAndSortLibraries(CURATED_LIBS, { bus: "CAN", arch: "ESP32" });
  assert.ok(espCan.length >= 2, "Should find CAN libraries for ESP32");

  const ramSorted = filterAndSortLibraries(CURATED_LIBS, { sort: "ram_asc" });
  assert.ok(ramSorted[0].ramKb <= ramSorted[ramSorted.length - 1].ramKb, "ram_asc must sort ascending by RAM");

  assert.equal(mapBoardIdToLibArch("esp32:esp32:esp32s3"), "ESP32-S3");
  assert.equal(mapBoardIdToLibArch("arduino:avr:uno"), "AVR");
  assert.equal(mapBoardIdToLibArch("teensy:avr:teensy41"), "TEENSY");
});

test("Library Manager Pro v2: SemVer Comparison, Update Classification & Safe Auto-Update Guard", async () => {
  const { parseSemVer, compareSemVer, classifyUpdateKind, isSafeUpdate } = await import("../src/lib_intel");

  assert.deepEqual(parseSemVer("v2.3.4"), { major: 2, minor: 3, patch: 4, prerelease: "" });
  assert.ok(compareSemVer("2.3.4", "2.3.3") > 0);
  assert.ok(compareSemVer("7.1.0", "7.2.1") < 0);
  assert.equal(compareSemVer("1.2.1", "1.2.1"), 0);

  assert.equal(classifyUpdateKind("7.1.0", "7.2.1"), "MINOR");
  assert.equal(classifyUpdateKind("2.3.3", "2.3.4"), "PATCH");
  assert.equal(classifyUpdateKind("6.21.5", "7.2.1"), "MAJOR");
  assert.equal(classifyUpdateKind("1.2.1", "1.2.1"), "NONE");

  assert.equal(isSafeUpdate("7.1.0", "7.2.1"), true);
  assert.equal(isSafeUpdate("6.21.5", "7.2.1"), false, "Major bumps must not be auto-applied by UPDATE ALL SAFE");
});

test("Library Manager Pro v3: Comment-Aware #include Scanner, Transitive Deps, Conflicts, ESP32 v3 & Unused Cleanup", async () => {
  const { auditSketchDependencies, detectUnusedInstalledLibraries, parseSketchIncludes } = await import("../src/lib_intel");

  const sketch = `
    // #include <FastLED.h>
    /* #include <TinyGPS++.h> */
    #include <Arduino.h>
    #include <Wire.h>
    #include <Servo.h>
    #include <Adafruit_SSD1306.h>
    #include <U8g2lib.h>
    #include "custom_local.h"
  `;

  const parsed = parseSketchIncludes(sketch);
  assert.equal(parsed.some((p) => p.header === "FastLED.h"), false, "Line-commented include must be ignored");
  assert.equal(parsed.some((p) => p.header === "TinyGPS++.h"), false, "Block-commented include must be ignored");
  assert.ok(parsed.some((p) => p.header === "Arduino.h" && p.isBuiltin));

  const installed = new Map([
    ["adafruit ssd1306", { name: "Adafruit SSD1306", version: "2.5.13", pinned: false, installedAt: "2026-01-01" }],
    ["pid", { name: "PID", version: "1.2.1", pinned: true, installedAt: "2026-01-01" }],
  ]);

  const audit = auditSketchDependencies(sketch, "ESP32", installed);
  assert.ok(audit.transitiveLibraries.some((l) => l.name === "Adafruit GFX Library"), "Must resolve GFX transitive dep");
  assert.ok(audit.transitiveLibraries.some((l) => l.name === "Adafruit BusIO"), "Must resolve BusIO transitive dep");
  assert.ok(audit.missingTransitiveNames.includes("Adafruit BusIO"));
  assert.ok(audit.unknownHeaders.includes("custom_local.h"));
  assert.ok(audit.conflicts.some((c) => c.code === "ARCH_INCOMPATIBLE" && c.libraries.includes("Servo")), "Servo.h on ESP32 must be flagged");
  assert.ok(audit.conflicts.some((c) => c.code === "CONFLICT_GROUP" && c.libraries.includes("U8g2")), "Dual OLED drivers must trigger conflict group warning");
  assert.ok(audit.totalFlashKb > 50 && audit.totalRamKb > 3);

  const unused = detectUnusedInstalledLibraries(sketch, installed);
  assert.equal(unused.length, 1);
  assert.equal(unused[0].name, "PID");
});

test("Library Manager Pro v4: Custom Source Validator (Git @tag / ZIP / Registry) & 6 Robotics Bundles", async () => {
  const { validateCustomLibSource, ROBOTICS_BUNDLES, findLibraryByName } = await import("../src/lib_intel");

  const sampleGit = ["https:", "", "github.com", "simplefoc", "Arduino-FOC@v2.3.4"].join("/");
  const expectedNorm = ["https:", "", "github.com", "simplefoc", "Arduino-FOC.git#v2.3.4"].join("/");
  const gitPinned = validateCustomLibSource("git", sampleGit);
  assert.equal(gitPinned.valid, true);
  assert.equal(gitPinned.repoOwner, "simplefoc");
  assert.equal(gitPinned.repoName, "Arduino-FOC");
  assert.equal(gitPinned.refTag, "v2.3.4");
  assert.equal(gitPinned.normalizedSource, expectedNorm);

  const badShell = validateCustomLibSource("git", ["https:", "", "github.com", "a", "b;rm -rf /"].join("/"));
  assert.equal(badShell.valid, false);

  const zipOk = validateCustomLibSource("zip", "C:\\Downloads\\MyLib.zip");
  assert.equal(zipOk.valid, true);
  assert.equal(zipOk.displayName, "MyLib");

  const regOk = validateCustomLibSource("registry", "ArduinoJson@7.2.1");
  assert.equal(regOk.valid, true);
  assert.equal(regOk.refTag, "7.2.1");

  assert.equal(ROBOTICS_BUNDLES.length, 6, "Must ship 6 curated robotics bundles");
  for (const b of ROBOTICS_BUNDLES) {
    for (const libName of b.libraries) {
      assert.ok(findLibraryByName(libName), `Bundle ${b.id} references unknown library ${libName}`);
    }
  }
});

test("Library Manager Pro v5: PlatformIO, sketch.yaml, idf_component.yml, Lockfile Round-Trip & #include Insertion", async () => {
  const {
    generatePlatformioIni,
    generateSketchYaml,
    generateIdfComponentYml,
    generateAstroLockJson,
    parseAstroLockJson,
    insertIncludeIntoCode,
  } = await import("../src/lib_intel");

  const installed = [
    { name: "Simple FOC", version: "2.3.4", pinned: true, installedAt: "2026-01-01T00:00:00Z", source: "curated" as const },
    { name: "ArduinoJson", version: "7.2.1", pinned: false, installedAt: "2026-01-01T00:00:00Z", source: "curated" as const },
  ];

  const pio = generatePlatformioIni(installed, "ESP32");
  assert.ok(pio.includes("[env:esp32dev]"));
  assert.ok(pio.includes("askuric/Simple FOC@==2.3.4"), "Pinned lib must emit == in platformio.ini");
  assert.ok(pio.includes("bblanchon/ArduinoJson@^7.2.1"), "Unpinned lib must emit ^ in platformio.ini");

  const yaml = generateSketchYaml(installed, "ESP32-S3");
  assert.ok(yaml.includes("fqbn: esp32:esp32:esp32s3"));
  assert.ok(yaml.includes("Simple FOC (2.3.4)"));

  const idf = generateIdfComponentYml(installed);
  assert.ok(idf.includes("bblanchon/arduinojson:"));
  assert.ok(idf.includes('"==2.3.4"'));

  const lockJson = generateAstroLockJson(installed, "ESP32", ["simple foc"], []);
  const roundTrip = parseAstroLockJson(lockJson);
  assert.equal(roundTrip.ok, true);
  if (roundTrip.ok) {
    assert.equal(roundTrip.data.libraries.length, 2);
    assert.equal(roundTrip.data.favorites[0], "simple foc");
  }
  assert.equal(parseAstroLockJson('{"schema":"bad"}').ok, false);

  const first = insertIncludeIntoCode("#include <Arduino.h>\nvoid setup() {}\n", "SimpleFOC.h");
  assert.equal(first.inserted, true);
  assert.ok(first.code.includes("#include <SimpleFOC.h>"));
  const dup = insertIncludeIntoCode(first.code, "SimpleFOC.h");
  assert.equal(dup.inserted, false, "Duplicate #include must not be inserted twice");
});

test("3D Pins Pro v1: 8-Board Electrical Database, #define Generator & Zero-Emoji Integrity", async () => {
  const { PINOUT_BOARDS, BOARD_FIELD_ERRATA, BRINGUP_CHECKLIST, getBoardPinList, getPinDefineSnippet } = await import(
    "../src/pinout_intel"
  );

  const boardIds = Object.keys(PINOUT_BOARDS);
  assert.equal(boardIds.length, 8, "Must include all 8 robotics MCU boards");
  assert.ok(BRINGUP_CHECKLIST.length >= 8, "Bring-up checklist must have >= 8 items");

  const emojiRe = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  for (const b of Object.values(PINOUT_BOARDS)) {
    assert.ok(b.specs.clockMhz > 0 && b.specs.flashKb > 0 && b.specs.sramKb > 0, `Incomplete specs for ${b.id}`);
    const pins = getBoardPinList(b);
    assert.ok(pins.length >= 24, `Expected >= 24 header pins for ${b.id}`);
    for (const item of pins) {
      assert.equal(emojiRe.test(item.pin.note), false, `Emoji found in ${b.id} pin ${item.pin.label}`);
    }
    assert.ok((BOARD_FIELD_ERRATA[b.id] || []).length >= 2, `Expected >= 2 field errata for ${b.id}`);
  }

  const espSda = PINOUT_BOARDS.esp32.right.find((p) => p.label === "D21")!;
  assert.ok(getPinDefineSnippet("esp32", espSda, "IMU_SDA").includes("#define IMU_SDA 21"));

  const stmPa8 = PINOUT_BOARDS.stm32.right.find((p) => p.label === "PA8")!;
  assert.ok(getPinDefineSnippet("stm32", stmPa8, "BLDC_UH").includes("#define BLDC_UH PA8"));

  const unoA4 = PINOUT_BOARDS.uno.left.find((p) => p.label === "A4")!;
  assert.ok(getPinDefineSnippet("uno", unoA4, "I2C_SDA").includes("#define I2C_SDA A4"));
});

test("3D Pins Pro v2: Comment-Aware Sketch Pin Scanner Extracts Macros, GPIO Calls & Buses", async () => {
  const { scanSketchPinUsage } = await import("../src/pinout_intel");

  const sketch = `
    // pinMode(12, OUTPUT); // commented out strapping pin must be ignored
    /* digitalWrite(34, HIGH); */
    #include <Arduino.h>
    #include <Wire.h>
    #define MOTOR_PWM 25
    const int ENC_A_PIN = 32;
    void setup() {
      pinMode(MOTOR_PWM, OUTPUT);
      pinMode(ENC_A_PIN, INPUT_PULLUP);
      Wire.begin(21, 22);
      ledcAttach(MOTOR_PWM, 20000, 10);
    }
    void loop() {
      int v = analogRead(35);
      (void)v;
    }
  `;

  const audit = scanSketchPinUsage(sketch, "esp32");
  assert.equal(audit.issues.length, 0, "Clean safe ESP32 sketch must have 0 pin issues");
  assert.equal(audit.healthScore, 100);
  assert.ok(audit.usedPins.some((u) => u.pinToken === "D25"));
  assert.ok(audit.usedPins.some((u) => u.pinToken === "D32"));
  assert.ok(audit.usedPins.some((u) => u.pinToken === "D21"));
  assert.ok(audit.usedPins.some((u) => u.pinToken === "D22"));
  assert.ok(audit.usedPins.some((u) => u.pinToken === "D35"));
  assert.equal(audit.usedPins.some((u) => u.pinToken === "D12"), false, "Commented GPIO 12 must not be flagged");
  assert.equal(audit.usedPins.some((u) => u.pinToken === "D34"), false, "Block-commented GPIO 34 must not be flagged");
});

test("3D Pins Pro v3: Electrical Hazard Detection (Input-Only, Strapping, ADC2+WiFi, Duplicate & USB)", async () => {
  const { scanSketchPinUsage } = await import("../src/pinout_intel");

  const riskyEsp32 = `
    #include <WiFi.h>
    #define MOTOR_A_PIN 25
    #define BUZZER_PIN 25
    #define BAD_OUT_PIN 34
    #define STRAP_PIN 12
    #define WIFI_ADC2_PIN 27
    void setup() {
      pinMode(BAD_OUT_PIN, OUTPUT);
      pinMode(STRAP_PIN, OUTPUT);
      pinMode(1, OUTPUT);
    }
    void loop() {
      int x = analogRead(WIFI_ADC2_PIN);
      (void)x;
    }
  `;

  const audit = scanSketchPinUsage(riskyEsp32, "esp32");
  assert.equal(audit.usesWifi, true);
  assert.ok(audit.issues.some((i) => i.code === "DUPLICATE_PIN" && i.pinLabel === "D25"), "Must flag duplicate D25");
  assert.ok(audit.issues.some((i) => i.code === "INPUT_ONLY_OUTPUT" && i.pinLabel === "D34"), "Must flag input-only D34 output");
  assert.ok(audit.issues.some((i) => i.code === "STRAPPING_HAZARD" && i.pinLabel === "D12"), "Must flag strapping D12");
  assert.ok(audit.issues.some((i) => i.code === "USB_UART_CONFLICT" && i.pinLabel === "TX0"), "Must flag UART0 TX0");
  assert.ok(audit.issues.some((i) => i.code === "ADC2_WIFI_CONFLICT" && i.pinLabel === "D27"), "Must flag ADC2 + Wi-Fi on D27");
  assert.ok(audit.healthScore < 50, `Expected low health score on risky sketch, got ${audit.healthScore}`);
});

test("3D Pins Pro v4: Interactive Pin Planner Auto-Allocate & Conflict Validator", async () => {
  const { autoAssignPeripheral, validatePinPlan, PINOUT_BOARDS } = await import("../src/pinout_intel");

  let plan: import("../src/pinout_intel").PinAssignment[] = [];
  const i2c = autoAssignPeripheral("esp32", "I2C", plan);
  assert.equal(i2c.added.length, 2, "Auto I2C must allocate SDA + SCL");
  plan = [...plan, ...i2c.added];

  const motor = autoAssignPeripheral("esp32", "MOTOR_PWM", plan);
  assert.equal(motor.added.length, 4, "Auto MOTOR_PWM must allocate 4 safe non-overlapping pins");
  plan = [...plan, ...motor.added];

  const enc = autoAssignPeripheral("esp32", "ENCODER", plan);
  assert.equal(enc.added.length, 2, "Auto ENCODER must allocate 2 safe non-overlapping pins");
  plan = [...plan, ...enc.added];

  const cleanIssues = validatePinPlan("esp32", plan);
  assert.equal(cleanIssues.length, 0, "Auto-allocated plan must have zero conflicts or strapping hazards");

  // Force an input-only output conflict on D34
  const d34Idx = PINOUT_BOARDS.esp32.left.findIndex((p) => p.label === "D34");
  const badPlan = [
    ...plan,
    {
      side: "left" as const,
      index: d34Idx,
      pinLabel: "D34",
      gpio: "GPIO 34",
      gpioNum: 34,
      signalName: "BAD_PWM",
      role: "PWM" as const,
    },
  ];
  const badIssues = validatePinPlan("esp32", badPlan);
  assert.ok(badIssues.some((i) => i.code === "INPUT_ONLY_OUTPUT" && i.pinLabel === "D34"));
});

test("3D Pins Pro v5: C++ Header, Markdown, CSV, JSON Round-Trip & Side-by-Side Board Compare", async () => {
  const {
    autoAssignPeripheral,
    generatePinPlanHeader,
    generatePinPlanMarkdown,
    generatePinPlanCsv,
    generatePinPlanJson,
    parsePinPlanJson,
    compareBoards,
  } = await import("../src/pinout_intel");

  const plan = [...autoAssignPeripheral("esp32s3", "I2C", []).added, ...autoAssignPeripheral("esp32s3", "UART", []).added];
  const cpp = generatePinPlanHeader("esp32s3", plan);
  assert.ok(cpp.includes("#pragma once"));
  assert.ok(cpp.includes("#define I2C_SDA"));
  assert.ok(cpp.includes("inline void astroInitPins()"));

  const md = generatePinPlanMarkdown("esp32s3", plan);
  assert.ok(md.includes("| `I2C_SDA` |"));

  const csv = generatePinPlanCsv("esp32s3", plan);
  assert.ok(csv.startsWith("board,signal_name,pin_label,gpio,gpio_num,role,side,notes"));
  assert.ok(csv.includes('"I2C_SDA"'));

  const json = generatePinPlanJson("esp32s3", plan);
  const parsed = parsePinPlanJson(json);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.boardId, "esp32s3");
  assert.equal(parsed.assignments?.length, plan.length);
  assert.equal(parsePinPlanJson("not-json").ok, false);

  const cmp = compareBoards("uno", "teensy41");
  const clkRow = cmp.find((r) => r.metric === "CPU Clock")!;
  assert.equal(clkRow.winner, "right", "Teensy 4.1 (600 MHz) must beat Uno (16 MHz)");
  const canRow = cmp.find((r) => r.metric === "Native CAN Bus")!;
  assert.equal(canRow.winner, "right", "Teensy 4.1 (3x CAN) must beat Uno (None)");
});

test("3D Pins Pro v6: 5 Full Robotics Stack Templates Auto-Adapt Across All 8 MCUs", async () => {
  const { ROBOTICS_PIN_TEMPLATES, applyRoboticsPinTemplate, validatePinPlan } = await import("../src/pinout_intel");

  assert.equal(ROBOTICS_PIN_TEMPLATES.length, 5, "Must ship 5 full robotics pin templates");
  const roverEsp = applyRoboticsPinTemplate("esp32", "rover_2wd");
  assert.equal(roverEsp.assignments.length, 10, "ESP32 should map all 10 signals of Autonomous 2WD Rover");
  assert.equal(validatePinPlan("esp32", roverEsp.assignments).length, 0, "Template mapping must be conflict-free");

  const focTeensy = applyRoboticsPinTemplate("teensy41", "bldc_foc");
  assert.equal(focTeensy.assignments.length, 10, "Teensy 4.1 should map full BLDC FOC + SPI + CAN stack");

  const greenhouseS3 = applyRoboticsPinTemplate("esp32s3", "iot_greenhouse");
  assert.equal(greenhouseS3.assignments.length, 6, "ESP32-S3 should map all 6 IoT Greenhouse signals");
});

test("3D Pins Pro v7: Cross-MCU Pin Plan Migration Assistant (Uno -> ESP32 -> Teensy 4.1)", async () => {
  const { applyRoboticsPinTemplate, migratePinPlan } = await import("../src/pinout_intel");

  const unoPlan = applyRoboticsPinTemplate("uno", "iot_greenhouse").assignments;
  assert.ok(unoPlan.length >= 5);

  const migToEsp = migratePinPlan("uno", "esp32", unoPlan);
  assert.equal(migToEsp.mappedCount, unoPlan.length, "All Uno Greenhouse signals must migrate cleanly to ESP32");
  assert.equal(migToEsp.unmappedCount, 0);
  const sdaRow = migToEsp.rows.find((r) => r.signalName === "CLIMATE_SDA");
  assert.equal(sdaRow?.toPin, "D21", "I2C SDA must remap from Uno A4 to ESP32 D21");

  const migToTeensy = migratePinPlan("esp32", "teensy41", migToEsp.migratedAssignments);
  assert.equal(migToTeensy.mappedCount, unoPlan.length, "All signals must migrate cleanly to Teensy 4.1");
});

test("3D Pins Pro v8: Hardware Timer / PWM Slice Collision & Power Headroom Analyzer", async () => {
  const { analyzeTimerAndBusResources, analyzePowerAndLevelShifting, applyRoboticsPinTemplate } = await import(
    "../src/pinout_intel"
  );

  const avrServoSketch = `#include <Servo.h>\nServo s;\nvoid setup() { s.attach(5); analogWrite(9, 128); tone(8, 440); analogWrite(11, 100); }`;
  const avrAlerts = analyzeTimerAndBusResources("uno", avrServoSketch, []);
  assert.ok(avrAlerts.some((a) => a.title.includes("Timer1 Collision")), "Must detect AVR Servo.h vs D9/D10 Timer1 collision");
  assert.ok(avrAlerts.some((a) => a.title.includes("Timer2 Collision")), "Must detect AVR tone() vs D3/D11 Timer2 collision");

  const stmCanPlan = applyRoboticsPinTemplate("stm32", "bldc_foc").assignments;
  const stmAlerts = analyzeTimerAndBusResources("stm32", "", stmCanPlan);
  assert.ok(stmAlerts.some((a) => a.title.includes("USB & CAN")), "Must warn about STM32F103 shared USB/CAN packet SRAM");

  const pwr = analyzePowerAndLevelShifting("esp32", [], 8);
  assert.equal(pwr.regulatorLimitMa, 500);
  assert.ok(pwr.levelShifterAdvice.includes("3.3V"));
});

test("3D Pins Pro v9: Quick Pin Advisor Ranks Wi-Fi Safe ADC, 5V-Tolerant & Motor PWM", async () => {
  const { findBestPinsForNeed } = await import("../src/pinout_intel");

  const espWifiAdc = findBestPinsForNeed("esp32", "wifi_adc");
  assert.ok(espWifiAdc.matches.length >= 6, "ESP32 must list >= 6 ADC1 Wi-Fi-safe analog pins");
  assert.ok(espWifiAdc.matches.every((m) => m.pin.adcGroup === "ADC1"));

  const teensy5v = findBestPinsForNeed("teensy41", "five_volt_ft");
  assert.equal(teensy5v.matches.length, 0, "Teensy 4.1 must report 0 5V-tolerant pins");

  const stm5v = findBestPinsForNeed("stm32", "five_volt_ft");
  assert.ok(stm5v.matches.length >= 8, "STM32 Blue Pill must list >= 8 5V-tolerant FT pins");
});

test("3D Pins Pro v10: 3D Bus Arcs Generator & Printable Vector SVG Pinout Sheet", async () => {
  const { applyRoboticsPinTemplate, computeBusArcsForBoard, generatePrintablePinoutSvg } = await import(
    "../src/pinout_intel"
  );

  const plan = applyRoboticsPinTemplate("esp32", "rover_2wd").assignments;
  const arcs = computeBusArcsForBoard("esp32", plan);
  assert.ok(arcs.some((a) => a.label === "I2C"), "Must generate 3D I2C bus arc");
  assert.ok(arcs.some((a) => a.label === "UART"), "Must generate 3D UART bus arc");

  const svg = generatePrintablePinoutSvg("esp32", plan);
  assert.ok(svg.startsWith("<svg ") && svg.endsWith("</svg>"));
  assert.ok(svg.includes("MOTOR_L_PWM"), "Printable SVG must annotate planned signal names");
  assert.ok(svg.includes("ESP32-WROOM"));
});

test("AI Copilot Pro v1: Token & Context Budget Estimator Across Gemini, Claude & Ollama Windows", async () => {
  const { estimateContextBudget, detectModelContextWindow } = await import("../src/ai_intel");

  assert.equal(detectModelContextWindow("gemini", "gemini-2.5-flash"), 1_000_000);
  assert.equal(detectModelContextWindow("anthropic", "claude-sonnet-4-20250514"), 200_000);
  assert.equal(detectModelContextWindow("openai_compat", "qwen2.5-coder:7b"), 32_768);

  const budget = estimateContextBudget(
    {
      systemPromptChars: 1200,
      skillsPromptChars: 800,
      code: "void setup(){}\n".repeat(400),
      buildLog: "error: expected ';'\n".repeat(50),
      serialTail: "Guru Meditation Error\n".repeat(30),
      lintSummary: "Line 10 [WARN] strapping pin",
      crashSummary: "WDT reset",
      historyChars: 2400,
      includeCode: true,
      includeBuild: true,
      includeSerial: true,
      includeLint: true,
      includeCrash: true,
    },
    "gemini",
    "gemini-2.5-flash",
  );
  assert.ok(budget.totalTokens > 2000 && budget.codeTokens > 1000);
  assert.equal(budget.status, "OPTIMAL");
});

test("AI Copilot Pro v2: 10 Robotics Slash Commands & @Mention Context Extraction", async () => {
  const { AI_SLASH_COMMANDS, expandSlashCommand, extractContextMentions } = await import("../src/ai_intel");

  assert.equal(AI_SLASH_COMMANDS.length, 10, "Must provide 10 embedded robotics slash commands");
  const audit = expandSlashCommand("/audit focus on ESP32-S3 deep sleep");
  assert.equal(audit.matched?.command, "/audit");
  assert.ok(audit.expandedPrompt.includes("24/7 embedded reliability audit"));
  assert.ok(audit.expandedPrompt.includes("focus on ESP32-S3 deep sleep"));

  const plain = expandSlashCommand("Explain PID anti-windup");
  assert.equal(plain.matched, null);
  assert.equal(plain.expandedPrompt, "Explain PID anti-windup");

  const m1 = extractContextMentions("Check @serial and @build for crash");
  assert.equal(m1.serial, true);
  assert.equal(m1.build, true);
  assert.equal(m1.sketch, false);

  const mAll = extractContextMentions("Fix everything @all");
  assert.equal(mAll.sketch && mAll.build && mAll.serial && mAll.lint && mAll.crash, true);
});

test("AI Copilot Pro v3: BYOK Configuration Validator & 6 Provider Presets", async () => {
  const { AI_PROVIDER_PRESETS, validateAiConfig } = await import("../src/ai_intel");

  assert.equal(AI_PROVIDER_PRESETS.length, 6, "Must ship 6 BYOK provider presets");

  const cloudNoKey = validateAiConfig({
    provider: "gemini",
    baseUrl: "",
    apiKey: "",
    model: "gemini-2.5-flash",
    temperature: 0.2,
  });
  assert.equal(cloudNoKey.valid, false, "Cloud provider without API key must fail validation");

  const ollamaLocal = validateAiConfig({
    provider: "openai_compat",
    baseUrl: ["http:", "", "127.0.0.1:11434", "v1"].join("/"),
    apiKey: "",
    model: "qwen2.5-coder:7b",
    temperature: 0.2,
  });
  assert.equal(ollamaLocal.valid, true, "Local Ollama endpoint must be valid without API key");

  const highTemp = validateAiConfig({
    provider: "anthropic",
    baseUrl: "",
    apiKey: "sk-ant-test",
    model: "claude-sonnet-4-20250514",
    temperature: 0.85,
  });
  assert.equal(highTemp.valid, true);
  assert.ok(highTemp.warnings.length > 0, "High temperature (>0.7) must emit firmware determinism warning");
});

test("AI Copilot Pro v4: Multi-Session Thread Helpers & Markdown Session Export", async () => {
  const { createAiSession, summarizeSessionTitle, exportSessionMarkdown } = await import("../src/ai_intel");

  const title = summarizeSessionTitle("   Diagnose ESP32 brownout reset when Wi-Fi transmits over 5V relay module   ");
  assert.ok(title.length <= 44 && title.endsWith("..."));

  const sess = createAiSession("Rover PID Debug");
  sess.turns.push({ role: "user", content: "/pid tune velocity loop" });
  sess.turns.push({ role: "assistant", content: "Increase Ki carefully with anti-windup.", latencyMs: 420 });
  const md = exportSessionMarkdown(sess, "ESP32 DevKit v1");
  assert.ok(md.includes("# ASTRO AI Session — Rover PID Debug"));
  assert.ok(md.includes("ESP32 DevKit v1"));
  assert.ok(md.includes("Latency: 420 ms"));
});

test("AI Copilot Pro v5: 8 Robotics Playbooks, 13 MCP Tools & Multi-Client MCP Config Generator", async () => {
  const { AI_PLAYBOOKS, ASTRO_MCP_TOOLS, generateMcpConfig } = await import("../src/ai_intel");

  assert.equal(AI_PLAYBOOKS.length, 8, "Must ship 8 categorized robotics playbooks");
  assert.equal(ASTRO_MCP_TOOLS.length, 13, "Must document all 13 built-in ASTRO MCP tools");

  const claudeCfg = JSON.parse(generateMcpConfig("claude_desktop", "sketches"));
  assert.ok(claudeCfg.mcpServers["astro-robotics-ide"].args.includes("--mcp"));

  const vscodeCfg = JSON.parse(generateMcpConfig("vscode", "my_bot"));
  assert.equal(vscodeCfg.servers["astro-robotics-ide"].type, "stdio");
  assert.ok(vscodeCfg.servers["astro-robotics-ide"].args.includes("my_bot"));
});

test("AI Copilot Pro v6: Offline Hardware Triage Correlates Serial Panics, GCC Errors & Sketch Traps", async () => {
  const { runOfflineHardwareTriage } = await import("../src/ai_intel");

  const report = runOfflineHardwareTriage({
    boardName: "ESP32 DevKit v1",
    fileName: "rover.ino",
    code: `void setup(){ Serial.begin(115200); while(!Serial); }\nvoid loop(){ String s = "x"; delay(2000); }`,
    buildLog: `rover.ino:12:5: error: 'Wire' was not declared in this scope\nfatal error: MPU6050.h: No such file or directory`,
    serialTail: `Brownout detector was triggered\nGuru Meditation Error: Core 1 panic'ed (LoadProhibited)\nTask watchdog got triggered`,
    lintSummary: `Line 1 [WARN] blocking delay(2000)`,
    crashSummary: "",
  });

  assert.ok(report.healthScore < 20, `Expected severe health penalty, got ${report.healthScore}`);
  assert.ok(report.findings.some((f) => f.title.includes("Brownout")), "Must catch Brownout");
  assert.ok(report.findings.some((f) => f.title.includes("Guru Meditation")), "Must catch Guru Meditation");
  assert.ok(report.findings.some((f) => f.title.includes("Watchdog")), "Must catch WDT reset");
  assert.ok(report.findings.some((f) => f.title.includes("GCC Compiler Error")), "Must catch GCC errors");
  assert.ok(report.findings.some((f) => f.title.includes("Missing Library Header")), "Must catch missing header");
  assert.ok(report.findings.some((f) => f.title.includes("while (!Serial)")), "Must catch unbounded while(!Serial)");
  assert.ok(report.markdown.includes("ASTRO Offline Hardware Triage"));
});

test("AI Copilot Pro v7: Thread Search Filter & Portable Session JSON Round-Trip", async () => {
  const { createAiSession, filterSessions, exportSessionsJson, parseSessionsJson } = await import("../src/ai_intel");

  const s1 = createAiSession("ESP32 I2C Freeze");
  s1.turns.push({ role: "user", content: "MPU6050 SDA stuck low" });
  const s2 = createAiSession("Teensy CAN-FD Tuning");
  s2.turns.push({ role: "user", content: "FlexCAN bitrate 1Mbps" });

  assert.equal(filterSessions([s1, s2], "mpu6050").length, 1);
  assert.equal(filterSessions([s1, s2], "teensy")[0].title, "Teensy CAN-FD Tuning");

  const json = exportSessionsJson([s1, s2]);
  const restored = parseSessionsJson(json);
  assert.equal(restored.ok, true);
  assert.equal(restored.sessions?.length, 2);
  assert.equal(parseSessionsJson("{bad").ok, false);
});

test("AI Copilot Pro v8: Portable Custom Robotics Skill Pack Export & Import", async () => {
  const { exportCustomSkillsJson, parseCustomSkillsJson } = await import("../src/ai_intel");

  const json = exportCustomSkillsJson([
    { id: "c1", name: "MAVLink v2 Expert", badge: "MAVLINK", prompt: "Always validate CRC_EXTRA.", enabled: true },
  ]);
  const parsed = parseCustomSkillsJson(json);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.skills?.[0].name, "MAVLink v2 Expert");
  assert.equal(parsed.skills?.[0].badge, "MAVLINK");
  assert.equal(parseCustomSkillsJson('{"skills":[]}').ok, false);
});

test("AI Copilot Pro v9: Pre-Flight AI Code Safety Gate (ESP32 v3, Input-Only GPIO, Blocking Calls)", async () => {
  const { auditAiProposedCode } = await import("../src/ai_intel");

  const risky = [
    "#include <Servo.h>",
    "void setup() {",
    "  while (!Serial);",
    "  pinMode(35, OUTPUT);",
    "  ledcSetup(0, 5000, 8);",
    "  char buf[16]; sprintf(buf, \"%d\", 42);",
    "}",
    "void loop() { delay(1500); }",
  ].join("\n");

  const audit = auditAiProposedCode(risky, "ESP32 DevKit v1");
  assert.equal(audit.safe, false);
  assert.equal(audit.criticalCount, 2);
  assert.ok(audit.warnCount >= 3);
  assert.ok(audit.issues.some((i) => i.rule === "ESP32_SERVO_LIB"));
  assert.ok(audit.issues.some((i) => i.rule === "ESP32_INPUT_ONLY"));
  assert.ok(audit.issues.some((i) => i.rule === "ESP32_V3_LEDC"));

  const clean = auditAiProposedCode("void setup() { pinMode(2, OUTPUT); }\nvoid loop() {}", "ESP32 DevKit v1");
  assert.equal(clean.safe, true);
  assert.equal(clean.issues.length, 0);
});

test("AI Copilot Pro v10: API Cost Estimator, Granular Tool Policies, Skill Packs & External Context Bundle", async () => {
  const {
    estimateApiCostUsd,
    resolveToolPolicy,
    DEFAULT_TOOL_POLICIES,
    COMMUNITY_ROBOTICS_SKILL_PACKS,
    buildExternalContextBundle,
  } = await import("../src/ai_intel");

  const localUrl = ["http:", "", "127.0.0.1:11434", "v1"].join("/");
  const localCost = estimateApiCostUsd(10000, 2000, "openai_compat", "qwen2.5-coder:14b", localUrl);
  assert.equal(localCost.isLocal, true);
  assert.equal(localCost.usd, 0);
  assert.equal(localCost.formatted, "$0.0000 (LOCAL)");

  const cloudCost = estimateApiCostUsd(10000, 2000, "gemini", "gemini-2.5-flash", "");
  assert.equal(cloudCost.isLocal, false);
  assert.ok(cloudCost.usd > 0);

  assert.equal(resolveToolPolicy("flash_board", DEFAULT_TOOL_POLICIES, false), "ASK");
  assert.equal(resolveToolPolicy("flash_board", { ...DEFAULT_TOOL_POLICIES, flash_board: "BLOCK" }, false), "BLOCK");
  assert.equal(resolveToolPolicy("compile_sketch", DEFAULT_TOOL_POLICIES, true), "AUTO");
  assert.equal(resolveToolPolicy("compile_sketch", { ...DEFAULT_TOOL_POLICIES, compile_sketch: "ASK" }, false), "ASK");

  assert.ok(COMMUNITY_ROBOTICS_SKILL_PACKS.length >= 6);
  const bundle = buildExternalContextBundle({
    boardName: "ESP32-S3",
    fileName: "main.ino",
    code: "void setup() {}",
    buildLog: "",
    serialTail: "Guru Meditation Error",
    lintSummary: "0 errors",
    crashSummary: "LoadProhibited",
  });
  assert.ok(bundle.includes("ASTRO Hardware Context Bundle"));
  assert.ok(bundle.includes("ESP32-S3"));
  assert.ok(bundle.includes("LoadProhibited"));
});

test("AI Copilot Pro v11: Deterministic Pre-Flight Auto-Fix Gate Repairs ESP32 & C-String Hazards", async () => {
  const { auditAiProposedCode, autoFixAiProposedCode } = await import("../src/ai_intel");

  const risky = [
    "#include <Servo.h>",
    "void setup() {",
    "  while (!Serial);",
    "  char msg[32];",
    "  sprintf(msg, \"val=%d\", 7);",
    "}",
  ].join("\n");

  const before = auditAiProposedCode(risky, "ESP32-S3");
  assert.equal(before.safe, false);

  const fixed = autoFixAiProposedCode(risky, "ESP32-S3");
  assert.equal(fixed.fixesApplied.length, 3);
  assert.ok(fixed.code.includes("<ESP32Servo.h>"));
  assert.ok(fixed.code.includes("snprintf(msg, sizeof(msg),"));
  assert.ok(fixed.code.includes("_astroT0"));

  const after = auditAiProposedCode(fixed.code, "ESP32-S3");
  assert.equal(after.safe, true);
  assert.equal(after.issues.length, 0);
});

test("AI Copilot Pro v12: LCS Unified Sketch Diff & @Mention Autocomplete", async () => {
  const { computeUnifiedSketchDiff, matchContextMentions } = await import("../src/ai_intel");

  const cur = "int x = 1;\nvoid setup() {}\nvoid loop() {}";
  const next = "int x = 2;\nvoid setup() {}\nvoid loop() {\n  yield();\n}";
  const diff = computeUnifiedSketchDiff(cur, next);
  assert.equal(diff.identical, false);
  assert.equal(diff.removed, 2);
  assert.equal(diff.added, 4);
  assert.ok(diff.lines.some((l) => l.type === "del" && l.text === "int x = 1;"));
  assert.ok(diff.lines.some((l) => l.type === "add" && l.text === "int x = 2;"));

  const same = computeUnifiedSketchDiff(cur, cur);
  assert.equal(same.identical, true);
  assert.equal(same.added, 0);

  assert.equal(matchContextMentions("check @sk").length, 1);
  assert.equal(matchContextMentions("check @sk")[0].token, "@sketch");
  assert.equal(matchContextMentions("check @").length, 6);
  assert.equal(matchContextMentions("plain text").length, 0);
});

test("AI Copilot Pro v13: Prompt Enhancer, Pinned Session Sorting, Fork & Agent Audit Ledger", async () => {
  const {
    enhanceEmbeddedPrompt,
    createAiSession,
    sortAndFilterSessions,
    forkSessionAtTurn,
    createAgentAuditEntry,
  } = await import("../src/ai_intel");

  const enhanced = enhanceEmbeddedPrompt("fix i2c freeze", "ESP32-S3", "rover.ino", true, true);
  assert.ok(enhanced.includes("ESP32-S3"));
  assert.ok(enhanced.includes("rover.ino"));
  assert.ok(enhanced.includes("Crash Doctor"));
  assert.equal(enhanceEmbeddedPrompt("/audit", "ESP32-S3", "rover.ino", false, false), "/audit");

  const s1 = createAiSession("Older Pinned");
  s1.pinned = true;
  s1.updatedAt = "2026-01-01T00:00:00.000Z";
  s1.turns.push({ role: "user", content: "q1" }, { role: "assistant", content: "a1" }, { role: "user", content: "q2" });
  const s2 = createAiSession("Newer Normal");
  s2.updatedAt = "2026-12-01T00:00:00.000Z";

  const sorted = sortAndFilterSessions([s2, s1], "");
  assert.equal(sorted[0].id, s1.id);

  const forked = forkSessionAtTurn(s1, 1);
  assert.equal(forked.turns.length, 2);
  assert.ok(forked.title.includes("(Fork)"));

  const entry = createAgentAuditEntry("flash_board", "BLOCK", "BLOCKED", "Policy blocked flash", 0);
  assert.equal(entry.tool, "flash_board");
  assert.equal(entry.status, "BLOCKED");
});

test("AI Copilot Pro v14: Proposed Library Extractor Maps Headers & Filters Built-ins", async () => {
  const { extractProposedLibraries } = await import("../src/ai_intel");

  const code = [
    "#include <Arduino.h>",
    "#include <Wire.h>",
    "#include <ESP32Servo.h>",
    "#include <Adafruit_SSD1306.h>",
    "#include <SimpleFOC.h>",
  ].join("\n");

  const libs = extractProposedLibraries(code);
  assert.equal(libs.length, 3);
  assert.equal(libs[0].library, "ESP32Servo");
  assert.equal(libs[1].library, "Adafruit SSD1306");
  assert.equal(libs[2].library, "Simple FOC");
});

test("AI Copilot Pro v15: Smart Contextual Quick-Fix Chips Adapt to Crash, Build, Lint & I2C/PID", async () => {
  const { generateContextualSuggestions } = await import("../src/ai_intel");

  const hot = generateContextualSuggestions({
    boardName: "ESP32-S3",
    code: "Wire.begin(); float kp = 1.2;",
    buildLog: "main.ino:12: error: expected ';'",
    serialTail: "Guru Meditation Error: Core 1 panic'ed",
    lintSummary: "2 warnings",
    crashSummary: "LoadProhibited",
  });
  assert.ok(hot.length >= 3 && hot.length <= 4);
  assert.equal(hot[0].id, "fix-crash");
  assert.equal(hot[0].severity, "err");
  assert.ok(hot.some((c) => c.id === "fix-build"));
  assert.ok(hot.some((c) => c.id === "fix-lint"));
});

test("AI Copilot Pro v16: Deterministic Context Compaction & Cumulative Session Telemetry", async () => {
  const { compactSessionTurns, computeSessionStats } = await import("../src/ai_intel");

  const turns = Array.from({ length: 8 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: i % 2 === 0 ? `User question ${i} about ESP32 I2C timing` : "```cpp\nvoid setup() {}\n```\nAnswer " + "x".repeat(400),
    latencyMs: i % 2 === 1 ? 400 + i * 20 : undefined,
  }));

  const compacted = compactSessionTurns(turns, 4);
  assert.equal(compacted.compactedCount, 4);
  assert.equal(compacted.turns.length, 5);
  assert.ok(compacted.turns[0].content.includes("ASTRO Context Compaction"));
  assert.ok(compacted.savedTokens > 0);

  const stats = computeSessionStats(turns, "gemini", "gemini-2.5-flash", "");
  assert.equal(stats.turnCount, 8);
  assert.equal(stats.codeBlockCount, 4);
  assert.ok(stats.avgLatencyMs > 400);
  assert.ok(stats.totalTokens > 100);
});

test("security_client: extracts URL tokens, builds approval requests, and sends approval headers", async () => {
  const {
    appendTokenToWsUrl,
    approvedFetch,
    authHeaders,
    buildApprovalRequest,
    extractTokenFromUrl,
    readApiError,
    requestApproval,
  } = await import("../src/security_client");

  const extracted = extractTokenFromUrl("?token=abc123&view=code");
  assert.equal(extracted.token, "abc123");
  assert.equal(extracted.cleanSearch, "?view=code");
  assert.equal(extractTokenFromUrl("?view=code").token, null);
  assert.equal(extractTokenFromUrl("").cleanSearch, "");

  const spec = buildApprovalRequest("write_file", "sketch/main.ino", { content: "void setup(){}" });
  assert.equal(spec.operation, "write_file");
  assert.equal(spec.target, "sketch/main.ino");
  assert.deepEqual(spec.params, { content: "void setup(){}" });

  assert.deepEqual(authHeaders("tok"), { Authorization: "Bearer tok" });
  assert.deepEqual(authHeaders(null), {});
  assert.equal(appendTokenToWsUrl("ws://127.0.0.1:7331/ws", "tok"), "ws://127.0.0.1:7331/ws?token=tok");
  assert.equal(appendTokenToWsUrl("ws://127.0.0.1:7331/ws?x=1", "tok"), "ws://127.0.0.1:7331/ws?x=1&token=tok");
  assert.equal(appendTokenToWsUrl("ws://127.0.0.1:7331/ws", null), "ws://127.0.0.1:7331/ws");

  const errMsg = await readApiError({
    status: 403,
    statusText: "Forbidden",
    text: async () => JSON.stringify({ error: "approval_required", message: "Approval required for this operation." }),
  });
  assert.equal(errMsg, "Approval required for this operation.");

  const calls: { url: string; init?: RequestInit }[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url === "/api/approvals") {
      return {
        ok: true,
        status: 200,
        json: async () => ({ approval_id: "id-1", token: "approval-token-123", operation: "write_file", target: "a.ino", expires_in_ms: 120000 }),
        text: async () => "",
      } as Response;
    }
    return { ok: true, status: 200, json: async () => ({ ok: true }), text: async () => "" } as Response;
  }) as typeof fetch;

  try {
    const token = await requestApproval(spec);
    assert.equal(token, "approval-token-123");

    const res = await approvedFetch(
      "/api/file",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: "a.ino", content: "x" }) },
      spec,
    );
    assert.equal(res.ok, true);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].url, "/api/approvals");
    assert.equal(calls[2].url, "/api/file");
    const headers = new Headers(calls[2].init?.headers);
    assert.equal(headers.get("X-Astro-Approval"), "approval-token-123");
    assert.equal(headers.get("Content-Type"), "application/json");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("security_client: approval failures surface server error messages", async () => {
  const { requestApproval } = await import("../src/security_client");
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => ({
    ok: false,
    status: 403,
    statusText: "Forbidden",
    text: async () => JSON.stringify({ error: "approval_invalid", message: "The approval grant is unknown or has already been used." }),
  })) as typeof fetch;
  try {
    await assert.rejects(
      () => requestApproval({ operation: "delete_file", target: "a.ino", params: {} }),
      /already been used/,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("MCP catalog matches the actual Rust MCP server tool set", async () => {
  const { ASTRO_MCP_TOOLS } = await import("../src/ai_intel");
  const names = ASTRO_MCP_TOOLS.map((t) => t.name).sort();
  assert.deepEqual(names, [
    "analyze_crash_log",
    "compile_sketch",
    "detect_missing_libraries",
    "i2c_pullup_calc",
    "lint_sketch",
    "list_hardware",
    "list_robotics_libraries",
    "list_sketches",
    "pid_autotune_calc",
    "read_sketch",
    "upload_sketch",
    "usb_doctor",
    "write_sketch",
  ]);
  assert.equal(ASTRO_MCP_TOOLS.find((t) => t.name === "write_sketch")?.safety, "APPROVAL");
  assert.equal(ASTRO_MCP_TOOLS.find((t) => t.name === "upload_sketch")?.safety, "APPROVAL");
});
