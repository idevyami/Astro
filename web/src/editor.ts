import { basicSetup, EditorView } from "codemirror";
import { Compartment, EditorState, RangeSet, RangeSetBuilder, StateEffect, StateField } from "@codemirror/state";
import { cpp } from "@codemirror/lang-cpp";
import { oneDark } from "@codemirror/theme-one-dark";
import { gutter, GutterMarker, highlightWhitespace, keymap } from "@codemirror/view";
import { lintGutter, setDiagnostics, type Diagnostic } from "@codemirror/lint";
import {
  autocompletion,
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { foldAll, foldService, unfoldAll } from "@codemirror/language";
import {
  findNext,
  findPrevious,
  getSearchQuery,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery,
} from "@codemirror/search";
import { copyLineDown, moveLineDown, moveLineUp, toggleComment } from "@codemirror/commands";
import type { LintIssue } from "./linter";
import { formatCppCode, type CompilerDiagnostic } from "./code_intel";

export interface EditorSettings {
  fontSize: number;
  wordWrap: boolean;
  showWhitespace: boolean;
  showMinimap: boolean;
}

export interface EditorSearchOptions {
  search: string;
  replace?: string;
  caseSensitive?: boolean;
  regexp?: boolean;
  wholeWord?: boolean;
}

const EMBEDDED_SNIPPETS: Completion[] = [
  snippetCompletion(
    `static uint32_t \${lastMs} = 0;\nif ((uint32_t)(millis() - \${lastMs}) >= \${100}UL) {\n  \${lastMs} = millis();\n  \${// Non-blocking periodic task}\n}`,
    {
      label: "millis-timer",
      type: "keyword",
      detail: "Snippet: Non-blocking millis() timer",
      info: "49.7-day rollover-safe non-blocking periodic timer",
      boost: 20,
    }
  ),
  snippetCompletion(
    `void \${controlTask}(void* pvParameters) {\n  TickType_t lastWake = xTaskGetTickCount();\n  for (;;) {\n    \${// Task body}\n    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(\${10}));\n  }\n}\n// xTaskCreatePinnedToCore(\${controlTask}, "\${ctrl}", 4096, nullptr, 2, nullptr, 1);`,
    {
      label: "freertos-task",
      type: "keyword",
      detail: "Snippet: FreeRTOS pinned task",
      info: "Deterministic FreeRTOS loop pinned to ESP32 Core 1",
      boost: 20,
    }
  ),
  snippetCompletion(
    `volatile uint32_t \${pulseCount} = 0;\nconstexpr int \${ISR_PIN} = \${32};\n\nvoid IRAM_ATTR \${onPulseIsr}() {\n  \${pulseCount}++;\n}\n// In setup(): pinMode(\${ISR_PIN}, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(\${ISR_PIN}), \${onPulseIsr}, RISING);`,
    {
      label: "isr-volatile",
      type: "keyword",
      detail: "Snippet: IRAM_ATTR ISR + volatile",
      info: "ESP32-safe hardware interrupt handler with volatile shared counter",
      boost: 20,
    }
  ),
  snippetCompletion(
    `void scanI2C() {\n  Serial.println("# Scanning I2C bus...");\n  for (uint8_t addr = 1; addr < 127; addr++) {\n    Wire.beginTransmission(addr);\n    if (Wire.endTransmission() == 0) {\n      Serial.printf("# I2C device at 0x%02X\\n", addr);\n    }\n  }\n}`,
    {
      label: "i2c-scanner",
      type: "keyword",
      detail: "Snippet: I2C Bus Scanner",
      info: "Scans 0x01-0x7E and prints detected I2C addresses",
      boost: 18,
    }
  ),
  snippetCompletion(
    `float computePid(float sp, float meas, float dt, float kp, float ki, float kd) {\n  static float integ = 0.0f, prevMeas = 0.0f;\n  if (dt <= 1e-6f) return 0.0f;\n  float err = sp - meas;\n  integ = constrain(integ + err * dt, -\${50.0f}, \${50.0f});\n  float deriv = -(meas - prevMeas) / dt;\n  prevMeas = meas;\n  return kp * err + ki * integ + kd * deriv;\n}`,
    {
      label: "pid-loop",
      type: "keyword",
      detail: "Snippet: Anti-windup PID loop",
      info: "Derivative-on-measurement PID controller with dt divide-by-zero guard",
      boost: 18,
    }
  ),
  snippetCompletion(
    `// ESP32 TWAI (CAN 2.0A) Frame TX\ntwai_message_t txMsg = {};\ntxMsg.identifier = \${0x201};\ntxMsg.data_length_code = \${8};\ntxMsg.data[0] = \${0x01};\nif (twai_transmit(&txMsg, pdMS_TO_TICKS(5)) == ESP_ERR_INVALID_STATE) {\n  twai_initiate_recovery();\n}`,
    {
      label: "can-frame",
      type: "keyword",
      detail: "Snippet: ESP32 TWAI / CAN Frame",
      info: "Send CAN 2.0A frame with automatic Bus-Off recovery",
      boost: 18,
    }
  ),
];

const EMBEDDED_COMPLETIONS: Completion[] = [
  ...EMBEDDED_SNIPPETS,
  // Core Arduino / Timing
  { label: "pinMode", type: "function", detail: "(pin, mode)", info: "Configure GPIO as INPUT, OUTPUT, INPUT_PULLUP, or INPUT_PULLDOWN" },
  { label: "digitalWrite", type: "function", detail: "(pin, val)", info: "Write HIGH or LOW to a digital GPIO pin" },
  { label: "digitalRead", type: "function", detail: "(pin) -> int", info: "Read HIGH or LOW state from a digital GPIO pin" },
  { label: "analogRead", type: "function", detail: "(pin) -> int", info: "Read ADC value (10-bit AVR / 12-bit ESP32 & RP2040)" },
  { label: "analogWrite", type: "function", detail: "(pin, duty)", info: "Output hardware PWM duty cycle" },
  { label: "analogReadResolution", type: "function", detail: "(bits)", info: "Set ADC resolution in bits (e.g. 12 for 0-4095)" },
  { label: "millis", type: "function", detail: "() -> uint32_t", info: "Non-blocking elapsed milliseconds since boot" },
  { label: "micros", type: "function", detail: "() -> uint32_t", info: "Non-blocking elapsed microseconds since boot (for PID dt)" },
  { label: "attachInterrupt", type: "function", detail: "(digitalPinToInterrupt(pin), isr, mode)", info: "Attach hardware interrupt (mark ISR with IRAM_ATTR on ESP32)" },
  { label: "digitalPinToInterrupt", type: "function", detail: "(pin)", info: "Map Arduino pin number to hardware interrupt vector" },
  { label: "constrain", type: "function", detail: "(x, a, b)", info: "Clamp value x to range [a, b]" },
  { label: "map", type: "function", detail: "(x, in_min, in_max, out_min, out_max)", info: "Linearly map integer value between ranges" },
  { label: "snprintf", type: "function", detail: "(buf, sizeof(buf), fmt, ...)", info: "Bounds-checked string formatting (safe replacement for sprintf)" },
  { label: "INPUT_PULLUP", type: "constant", detail: "GPIO mode", info: "Enable internal pull-up resistor (~45kOhm)" },
  { label: "INPUT_PULLDOWN", type: "constant", detail: "GPIO mode", info: "Enable internal pull-down resistor (ESP32/RP2040/STM32)" },
  // Serial & Buses
  { label: "Serial.begin", type: "method", detail: "(baud)", info: "Initialize USB-Serial UART (e.g. 115200 or 921600)" },
  { label: "Serial.println", type: "method", detail: "(val)", info: "Print line to Serial monitor / ASTRO telemetry" },
  { label: "Serial.printf", type: "method", detail: "(fmt, ...)", info: "Formatted printf output (ESP32/Teensy/RP2040)" },
  { label: "Serial.available", type: "method", detail: "() -> int", info: "Bytes waiting in RX buffer" },
  { label: "Wire.begin", type: "method", detail: "(sda, scl)", info: "Initialize I2C bus (ESP32 supports custom SDA/SCL pins)" },
  { label: "Wire.setClock", type: "method", detail: "(400000)", info: "Set I2C bus speed (100kHz standard / 400kHz Fast Mode)" },
  { label: "Wire.setTimeOut", type: "method", detail: "(50)", info: "Set I2C timeout in ms to prevent SDA-stuck freeze" },
  { label: "Wire.setSDA", type: "method", detail: "(pin)", info: "Set I2C SDA pin on RP2040 / STM32 before Wire.begin()" },
  { label: "Wire.setSCL", type: "method", detail: "(pin)", info: "Set I2C SCL pin on RP2040 / STM32 before Wire.begin()" },
  { label: "SPI.begin", type: "method", detail: "(sck, miso, mosi, ss)", info: "Initialize hardware SPI bus" },
  // ESP32 / FreeRTOS / Hardware PWM
  { label: "IRAM_ATTR", type: "keyword", detail: "ESP32 attribute", info: "Place ISR function in Internal RAM so it runs safely during flash operations" },
  { label: "ledcAttach", type: "function", detail: "(pin, freq, resBits)", info: "ESP32 Core v3.x hardware LEDC PWM setup" },
  { label: "ledcWrite", type: "function", detail: "(pin, duty)", info: "Write duty cycle to ESP32 LEDC PWM channel" },
  { label: "xTaskCreatePinnedToCore", type: "function", detail: "(fn, name, stack, param, prio, handle, core)", info: "Spawn FreeRTOS task pinned to ESP32 Core 0 or Core 1" },
  { label: "vTaskDelayUntil", type: "function", detail: "(&lastWake, periodTicks)", info: "Deterministic fixed-frequency FreeRTOS control loop sleep" },
  { label: "vTaskDelay", type: "function", detail: "(pdMS_TO_TICKS(ms))", info: "Non-blocking FreeRTOS task yield" },
  { label: "vTaskDelete", type: "function", detail: "(NULL)", info: "Delete current FreeRTOS task safely before returning" },
  { label: "pdMS_TO_TICKS", type: "function", detail: "(ms)", info: "Convert milliseconds to FreeRTOS ticks" },
  { label: "xSemaphoreCreateMutex", type: "function", detail: "()", info: "Create FreeRTOS mutex for shared telemetry/sensor state" },
  { label: "esp_task_wdt_reset", type: "function", detail: "()", info: "Feed the ESP32 Task Watchdog Timer (TWDT)" },
  { label: "twai_initiate_recovery", type: "function", detail: "()", info: "Recover ESP32 TWAI (CAN) controller from Bus-Off state" },
  { label: "ESP.getFreeHeap", type: "method", detail: "() -> uint32_t", info: "Return remaining free heap bytes on ESP32" },
  // Robotics Libraries
  { label: "BLDCMotor", type: "class", detail: "SimpleFOC(pole_pairs)", info: "SimpleFOC brushless DC motor controller" },
  { label: "BLDCDriver3PWM", type: "class", detail: "(pwmA, pwmB, pwmC, en)", info: "SimpleFOC 3-PWM brushless gate driver" },
  { label: "MagneticSensorI2C", type: "class", detail: "(AS5600_I2C)", info: "12-bit contactless magnetic encoder for FOC" },
  { label: "Adafruit_MPU6050", type: "class", detail: "IMU 6-DoF", info: "I2C Accelerometer + Gyroscope driver (0x68/0x69)" },
  { label: "Adafruit_BME280", type: "class", detail: "Env Sensor", info: "Temp / Humidity / Barometric altitude sensor (0x76/0x77)" },
  { label: "Adafruit_INA219", type: "class", detail: "Power Monitor", info: "High-side I2C bus voltage & current monitor (0x40)" },
  { label: "Adafruit_SSD1306", type: "class", detail: "(128, 64, &Wire, -1)", info: "128x64 I2C OLED display driver (0x3C)" },
  { label: "Adafruit_PWMServoDriver", type: "class", detail: "(0x40)", info: "PCA9685 16-channel 12-bit I2C PWM servo controller" },
  { label: "AccelStepper", type: "class", detail: "(DRIVER, stepPin, dirPin)", info: "Non-blocking stepper acceleration library" },
  { label: "PacketSerial", type: "class", detail: "COBS Framing", info: "Zero-overhead COBS binary telemetry framing (ASTRO compatible)" },
  { label: "StaticJsonDocument", type: "class", detail: "<256>", info: "Zero-heap-fragmentation ArduinoJson document" },
  { label: "ArduinoOTA.begin", type: "method", detail: "()", info: "Start Wi-Fi Over-The-Air firmware update listener" },
  { label: "ArduinoOTA.handle", type: "method", detail: "()", info: "Service incoming OTA flash requests inside loop()" },
  // Headers
  { label: "#include <Wire.h>", type: "keyword", detail: "I2C Bus", info: "Standard Arduino/ESP32 I2C library" },
  { label: "#include <SPI.h>", type: "keyword", detail: "SPI Bus", info: "Standard hardware SPI library" },
  { label: "#include <driver/twai.h>", type: "keyword", detail: "ESP32 CAN", info: "ESP-IDF Two-Wire Automotive Interface (CAN 2.0)" },
  { label: "#include <SimpleFOC.h>", type: "keyword", detail: "BLDC FOC", info: "Simple Field Oriented Control library" },
  { label: "#include <Adafruit_MPU6050.h>", type: "keyword", detail: "6-DoF IMU", info: "Adafruit MPU6050 IMU driver" },
  { label: "#include <Adafruit_BME280.h>", type: "keyword", detail: "Baro/Temp", info: "Adafruit BME280 environmental sensor" },
  { label: "#include <Adafruit_INA219.h>", type: "keyword", detail: "Power Sensor", info: "Adafruit INA219 voltage/current monitor" },
  { label: "#include <ESP32Servo.h>", type: "keyword", detail: "ESP32 Servo", info: "LEDC-backed Servo & ESC PWM library" },
  { label: "#include <PacketSerial.h>", type: "keyword", detail: "COBS Binary", info: "COBS telemetry packet framing" },
];

function embeddedCompletionSource(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/#include\s*<[\w./]*|[\w.-]+/);
  if (!word) return null;
  if (word.from === word.to && !context.explicit) return null;
  if (word.text.length < 2 && !context.explicit) return null;

  return {
    from: word.from,
    options: EMBEDDED_COMPLETIONS,
    validFor: /^[\w.#<>-]*$/,
  };
}

// Custom preprocessor #ifdef / #ifndef / #if ... #endif fold service
const preprocessorFoldService = foldService.of((state, lineStart, lineEnd) => {
  const doc = state.doc;
  const startLine = doc.lineAt(lineStart);
  if (!/^\s*#\s*(?:ifdef|ifndef|if)\b/.test(startLine.text)) return null;
  let depth = 0;
  for (let n = startLine.number; n <= doc.lines; n++) {
    const ln = doc.line(n);
    if (/^\s*#\s*(?:ifdef|ifndef|if)\b/.test(ln.text)) {
      depth++;
    } else if (/^\s*#\s*endif\b/.test(ln.text)) {
      depth--;
      if (depth === 0) {
        if (n > startLine.number) {
          return { from: lineEnd, to: ln.to };
        }
        return null;
      }
    }
  }
  return null;
});

// Bookmark Gutter (Ctrl+F2 or click bookmark gutter)
class BookmarkMarker extends GutterMarker {
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-bookmark-marker";
    el.title = "Bookmarked line (Ctrl+F2 to toggle)";
    el.innerHTML = `<svg viewBox="0 0 12 12" width="10" height="10" fill="currentColor"><path d="M2.5 1.5h7a.5.5 0 0 1 .5.5v8.5l-4-2.4-4 2.4V2a.5.5 0 0 1 .5-.5z"/></svg>`;
    return el;
  }
}
const bookmarkMarker = new BookmarkMarker();
const toggleBookmarkEffect = StateEffect.define<{ pos: number }>();
const clearBookmarksEffect = StateEffect.define<void>();

const bookmarkField = StateField.define<RangeSet<GutterMarker>>({
  create() {
    return RangeSet.empty;
  },
  update(set, tr) {
    set = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(clearBookmarksEffect)) {
        set = RangeSet.empty;
      } else if (e.is(toggleBookmarkEffect)) {
        let has = false;
        set.between(e.value.pos, e.value.pos, () => {
          has = true;
        });
        if (has) {
          set = set.update({ filter: (from) => from !== e.value.pos });
        } else {
          set = set.update({ add: [bookmarkMarker.range(e.value.pos)] });
        }
      }
    }
    return set;
  },
});

const obsidianTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "#090b0f",
      color: "#e6ebf5",
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily: '"JetBrains Mono", ui-monospace, monospace',
      lineHeight: "1.62",
    },
    ".cm-gutters": {
      backgroundColor: "#0c0f15",
      color: "#4d566b",
      borderRight: "1px solid #1b202d",
      paddingRight: "6px",
    },
    ".cm-bookmark-gutter": {
      width: "16px",
      cursor: "pointer",
    },
    ".cm-bookmark-marker": {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      color: "#38bdf8",
    },
    ".cm-activeLineGutter": {
      backgroundColor: "#141824",
      color: "#cbd5e1",
    },
    ".cm-activeLine": {
      backgroundColor: "rgba(62, 139, 255, 0.06)",
    },
    ".cm-cursor": {
      borderLeftColor: "#e5484d",
      borderLeftWidth: "2px",
    },
    "&.cm-focused .cm-selectionBackground, ::selection": {
      backgroundColor: "rgba(62, 139, 255, 0.25)",
    },
    ".cm-searchMatch": {
      backgroundColor: "rgba(245, 158, 11, 0.28)",
      outline: "1px solid rgba(245, 158, 11, 0.55)",
      borderRadius: "2px",
    },
    ".cm-searchMatch.cm-searchMatch-selected": {
      backgroundColor: "rgba(56, 189, 248, 0.36)",
      outline: "1px solid #38bdf8",
    },
    ".cm-tooltip": {
      backgroundColor: "#111622",
      border: "1px solid #263044",
      borderRadius: "6px",
      boxShadow: "0 10px 28px rgba(0, 0, 0, 0.55)",
      color: "#e6ebf5",
    },
    ".cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "rgba(62, 139, 255, 0.24)",
      color: "#ffffff",
    },
    ".cm-completionDetail": {
      color: "#7e8ba3",
      fontStyle: "normal",
      marginLeft: "8px",
    },
    ".cm-diagnostic": {
      padding: "6px 10px",
      fontSize: "11.5px",
      lineHeight: "1.45",
      fontFamily: '"Inter", system-ui, sans-serif',
    },
    ".cm-diagnostic-error": {
      borderLeft: "3px solid #ff4757",
    },
    ".cm-diagnostic-warning": {
      borderLeft: "3px solid #f59e0b",
    },
    ".cm-diagnostic-info": {
      borderLeft: "3px solid #38bdf8",
    },
    ".cm-diagnosticAction": {
      backgroundColor: "#1d4ed8",
      color: "#ffffff",
      border: "none",
      borderRadius: "4px",
      padding: "2px 8px",
      marginLeft: "8px",
      fontSize: "11px",
      cursor: "pointer",
    },
    ".cm-panels": {
      display: "none",
    },
  },
  { dark: true }
);

function makeFontSizeTheme(px: number) {
  const clamped = Math.max(11, Math.min(20, Math.round(px)));
  return EditorView.theme({
    "&": { fontSize: `${clamped}px` },
  });
}

export class AstroCodeEditor {
  private view: EditorView;
  private container: HTMLElement;
  private minimapCanvas: HTMLCanvasElement;
  private onDirty?: () => void;
  private onSave?: (content: string) => void;
  private onCursor?: (line: number, col: number) => void;
  private onOpenFind?: (withReplace: boolean) => void;
  private onOpenGotoLine?: () => void;
  private onFormat?: () => void;
  private onBookmarksChange?: (lines: number[]) => void;

  private suppressChange = false;
  private fontComp = new Compartment();
  private wrapComp = new Compartment();
  private wsComp = new Compartment();

  private settings: EditorSettings = {
    fontSize: 13,
    wordWrap: false,
    showWhitespace: false,
    showMinimap: true,
  };

  private latestLintIssues: LintIssue[] = [];
  private latestQuickFixCb?: (newCode: string) => void;
  private latestCompilerDiags: CompilerDiagnostic[] = [];
  private minimapRaf: number | null = null;
  private minimapCacheCanvas: HTMLCanvasElement | null = null;
  private minimapCacheDirty = true;
  private draggingMinimap = false;
  private onScrollBound: () => void;
  private onWindowMouseMoveBound: (e: MouseEvent) => void;
  private onWindowMouseUpBound: () => void;

  constructor(
    container: HTMLElement,
    opts: {
      onDirty?: () => void;
      onSave?: (content: string) => void;
      onCursor?: (line: number, col: number) => void;
      onOpenFind?: (withReplace: boolean) => void;
      onOpenGotoLine?: () => void;
      onFormat?: () => void;
      onBookmarksChange?: (lines: number[]) => void;
    }
  ) {
    this.container = container;
    this.onDirty = opts.onDirty;
    this.onSave = opts.onSave;
    this.onCursor = opts.onCursor;
    this.onOpenFind = opts.onOpenFind;
    this.onOpenGotoLine = opts.onOpenGotoLine;
    this.onFormat = opts.onFormat;
    this.onBookmarksChange = opts.onBookmarksChange;

    const editorHost = document.createElement("div");
    editorHost.className = "cm-host-wrap";
    this.minimapCanvas = document.createElement("canvas");
    this.minimapCanvas.className = "editor-minimap";
    this.minimapCanvas.width = 80;
    this.minimapCanvas.height = 400;
    this.minimapCanvas.title = "Minimap — click or drag to jump";
    container.appendChild(editorHost);
    container.appendChild(this.minimapCanvas);

    const customKeymap = keymap.of([
      {
        key: "Mod-s",
        run: (v) => {
          this.onSave?.(v.state.doc.toString());
          return true;
        },
      },
      {
        key: "Mod-f",
        run: () => {
          this.onOpenFind?.(false);
          return true;
        },
      },
      {
        key: "Mod-h",
        run: () => {
          this.onOpenFind?.(true);
          return true;
        },
      },
      {
        key: "Mod-g",
        run: () => {
          this.onOpenGotoLine?.();
          return true;
        },
      },
      {
        key: "Mod-F2",
        run: () => {
          this.toggleBookmark();
          return true;
        },
      },
      {
        key: "F2",
        run: () => {
          this.nextBookmark();
          return true;
        },
      },
      {
        key: "Alt-Shift-f",
        run: () => {
          this.formatCode();
          this.onFormat?.();
          return true;
        },
      },
      {
        key: "Mod-Shift-d",
        run: (v) => copyLineDown(v),
      },
      {
        key: "Alt-ArrowUp",
        run: (v) => moveLineUp(v),
      },
      {
        key: "Alt-ArrowDown",
        run: (v) => moveLineDown(v),
      },
      {
        key: "Mod-/",
        run: (v) => toggleComment(v),
      },
    ]);

    const bookmarkGutterExt = gutter({
      class: "cm-bookmark-gutter",
      markers: (v) => v.state.field(bookmarkField),
      initialSpacer: () => bookmarkMarker,
      domEventHandlers: {
        mousedown: (v, line) => {
          v.dispatch({ effects: toggleBookmarkEffect.of({ pos: line.from }) });
          this.emitBookmarks();
          this.scheduleMinimapRender();
          return true;
        },
      },
    });

    this.view = new EditorView({
      state: EditorState.create({
        doc: "// Select a sketch from the Explorer or press Ctrl+K for commands & robotics snippets.\n",
        extensions: [
          customKeymap,
          bookmarkField,
          bookmarkGutterExt,
          basicSetup,
          cpp(),
          preprocessorFoldService,
          search({ top: true }),
          oneDark,
          obsidianTheme,
          this.fontComp.of(makeFontSizeTheme(this.settings.fontSize)),
          this.wrapComp.of([]),
          this.wsComp.of([]),
          lintGutter({ hoverTime: 180 }),
          autocompletion({
            activateOnTypingDelay: 150,
            maxRenderedOptions: 16,
            override: [embeddedCompletionSource],
          }),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              this.minimapCacheDirty = true;
              if (!this.suppressChange) this.onDirty?.();
            }
            if (update.selectionSet || update.docChanged) {
              const pos = update.state.selection.main.head;
              const line = update.state.doc.lineAt(pos);
              this.onCursor?.(line.number, pos - line.from + 1);
            }
            if (update.docChanged || update.viewportChanged || update.selectionSet) {
              this.scheduleMinimapRender();
            }
          }),
        ],
      }),
      parent: editorHost,
    });

    const jumpFromMinimapY = (clientY: number) => {
      const rect = this.minimapCanvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientY - rect.top) / Math.max(1, rect.height)));
      const scroller = this.view.scrollDOM;
      const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = ratio * maxScroll;
      this.scheduleMinimapRender();
    };
    this.onScrollBound = () => this.scheduleMinimapRender();
    this.onWindowMouseMoveBound = (e: MouseEvent) => {
      if (this.draggingMinimap) jumpFromMinimapY(e.clientY);
    };
    this.onWindowMouseUpBound = () => {
      this.draggingMinimap = false;
    };

    this.view.scrollDOM.addEventListener("scroll", this.onScrollBound, { passive: true });
    this.minimapCanvas.addEventListener("mousedown", (e) => {
      this.draggingMinimap = true;
      jumpFromMinimapY(e.clientY);
    });
    window.addEventListener("mousemove", this.onWindowMouseMoveBound);
    window.addEventListener("mouseup", this.onWindowMouseUpBound);

    this.applySettings(this.settings);
    this.scheduleMinimapRender();
  }

  public getSettings(): EditorSettings {
    return { ...this.settings };
  }

  public applySettings(partial: Partial<EditorSettings>) {
    this.settings = { ...this.settings, ...partial };
    this.view.dispatch({
      effects: [
        this.fontComp.reconfigure(makeFontSizeTheme(this.settings.fontSize)),
        this.wrapComp.reconfigure(this.settings.wordWrap ? EditorView.lineWrapping : []),
        this.wsComp.reconfigure(this.settings.showWhitespace ? highlightWhitespace() : []),
      ],
    });
    this.minimapCanvas.classList.toggle("hidden", !this.settings.showMinimap);
    this.scheduleMinimapRender();
  }

  public setContent(content: string) {
    this.suppressChange = true;
    try {
      this.view.dispatch({
        changes: { from: 0, to: this.view.state.doc.length, insert: content },
        effects: clearBookmarksEffect.of(undefined),
      });
      this.emitBookmarks();
      this.scheduleMinimapRender();
    } finally {
      this.suppressChange = false;
    }
  }

  public getContent(): string {
    return this.view.state.doc.toString();
  }

  public formatCode(): boolean {
    const before = this.getContent();
    const formatted = formatCppCode(before, 2);
    if (formatted === before) return false;
    const curLine = this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
    this.view.dispatch({
      changes: { from: 0, to: this.view.state.doc.length, insert: formatted },
    });
    const clampedLine = Math.max(1, Math.min(curLine, this.view.state.doc.lines));
    const lineObj = this.view.state.doc.line(clampedLine);
    this.view.dispatch({
      selection: { anchor: lineObj.from },
      effects: EditorView.scrollIntoView(lineObj.from, { y: "center" }),
    });
    this.scheduleMinimapRender();
    return true;
  }

  public foldAllBlocks() {
    foldAll(this.view);
    this.scheduleMinimapRender();
  }

  public unfoldAllBlocks() {
    unfoldAll(this.view);
    this.scheduleMinimapRender();
  }

  public duplicateLine(): boolean {
    return copyLineDown(this.view);
  }

  public moveCurrentLineUp(): boolean {
    return moveLineUp(this.view);
  }

  public moveCurrentLineDown(): boolean {
    return moveLineDown(this.view);
  }

  public toggleLineComment(): boolean {
    return toggleComment(this.view);
  }

  public getSelectedText(): string {
    const sel = this.view.state.selection.main;
    if (sel.empty) return "";
    return this.view.state.doc.sliceString(sel.from, sel.to);
  }

  public sortSelectedLines(): boolean {
    const sel = this.view.state.selection.main;
    const doc = this.view.state.doc;
    const fromLine = doc.lineAt(sel.from);
    const toLine = doc.lineAt(sel.to);
    if (fromLine.number === toLine.number) return false;
    const lines: string[] = [];
    for (let n = fromLine.number; n <= toLine.number; n++) {
      lines.push(doc.line(n).text);
    }
    const sorted = [...lines].sort((a, b) => a.localeCompare(b));
    this.view.dispatch({
      changes: { from: fromLine.from, to: toLine.to, insert: sorted.join("\n") },
    });
    return true;
  }

  public insertHeaderGuard() {
    const content = this.getContent();
    if (/^\s*#\s*pragma\s+once\b/m.test(content)) return;
    this.view.dispatch({
      changes: { from: 0, to: 0, insert: "#pragma once\n\n" },
    });
    this.view.focus();
  }

  public toggleBookmark(lineNumber?: number): number[] {
    const doc = this.view.state.doc;
    const targetLine = lineNumber
      ? Math.max(1, Math.min(Math.floor(lineNumber), doc.lines))
      : doc.lineAt(this.view.state.selection.main.head).number;
    const pos = doc.line(targetLine).from;
    this.view.dispatch({ effects: toggleBookmarkEffect.of({ pos }) });
    const lines = this.getBookmarks();
    this.onBookmarksChange?.(lines);
    this.scheduleMinimapRender();
    return lines;
  }

  public getBookmarks(): number[] {
    const doc = this.view.state.doc;
    const set = this.view.state.field(bookmarkField);
    const lines: number[] = [];
    const cursor = set.iter();
    while (cursor.value) {
      if (cursor.from <= doc.length) {
        lines.push(doc.lineAt(cursor.from).number);
      }
      cursor.next();
    }
    return lines;
  }

  public nextBookmark(): number | null {
    const bms = this.getBookmarks();
    if (bms.length === 0) return null;
    const cur = this.view.state.doc.lineAt(this.view.state.selection.main.head).number;
    const next = bms.find((ln) => ln > cur) ?? bms[0];
    this.jumpToLine(next);
    return next;
  }

  private emitBookmarks() {
    this.onBookmarksChange?.(this.getBookmarks());
  }

  public applySearch(opts: EditorSearchOptions): { total: number; current: number; valid: boolean } {
    const q = new SearchQuery({
      search: opts.search,
      replace: opts.replace ?? "",
      caseSensitive: !!opts.caseSensitive,
      regexp: !!opts.regexp,
      wholeWord: !!opts.wholeWord,
    });
    if (!q.valid) {
      return { total: 0, current: 0, valid: false };
    }
    this.view.dispatch({ effects: setSearchQuery.of(q) });
    if (!opts.search) {
      return { total: 0, current: 0, valid: true };
    }
    let total = 0;
    let current = 0;
    const selFrom = this.view.state.selection.main.from;
    const cursor = q.getCursor(this.view.state.doc);
    let next = cursor.next();
    while (!next.done && total < 2000) {
      total++;
      if (current === 0 && next.value.from >= selFrom) {
        current = total;
      }
      next = cursor.next();
    }
    if (total > 0 && current === 0) current = 1;
    return { total, current, valid: true };
  }

  public findNextMatch(): boolean {
    const ok = findNext(this.view);
    this.scheduleMinimapRender();
    return ok;
  }

  public findPrevMatch(): boolean {
    const ok = findPrevious(this.view);
    this.scheduleMinimapRender();
    return ok;
  }

  public replaceCurrentMatch(): boolean {
    const ok = replaceNext(this.view);
    this.scheduleMinimapRender();
    return ok;
  }

  public replaceAllMatches(): boolean {
    const ok = replaceAll(this.view);
    this.scheduleMinimapRender();
    return ok;
  }

  public clearSearch() {
    const cur = getSearchQuery(this.view.state);
    if (cur.search) {
      this.view.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
    }
  }

  public setLintIssues(issues: LintIssue[], onQuickFixApplied?: (newCode: string) => void) {
    this.latestLintIssues = issues;
    this.latestQuickFixCb = onQuickFixApplied;
    this.pushCombinedDiagnostics();
  }

  public setCompilerDiagnostics(diags: CompilerDiagnostic[]) {
    this.latestCompilerDiags = diags;
    this.pushCombinedDiagnostics();
  }

  private pushCombinedDiagnostics() {
    const doc = this.view.state.doc;
    const diagnostics: Diagnostic[] = [];

    for (const issue of this.latestLintIssues) {
      const clampedLine = Math.max(1, Math.min(Math.floor(issue.line || 1), doc.lines));
      const lineObj = doc.line(clampedLine);
      const leadingWs = lineObj.text.match(/^\s*/)?.[0].length ?? 0;
      const from = Math.min(lineObj.from + leadingWs, lineObj.to);
      const to = Math.max(from, lineObj.to);

      const diag: Diagnostic = {
        from,
        to,
        severity: issue.severity,
        source: `ASTRO (${issue.rule})`,
        message: `${issue.title} — ${issue.detail}`,
      };

      if (issue.applyFix && issue.fixLabel) {
        const applyFn = issue.applyFix;
        diag.actions = [
          {
            name: issue.fixLabel,
            apply: (view) => {
              const updated = applyFn(view.state.doc.toString());
              view.dispatch({
                changes: { from: 0, to: view.state.doc.length, insert: updated },
              });
              this.latestQuickFixCb?.(updated);
            },
          },
        ];
      }
      diagnostics.push(diag);
    }

    for (const cd of this.latestCompilerDiags) {
      const clampedLine = Math.max(1, Math.min(Math.floor(cd.line || 1), doc.lines));
      const lineObj = doc.line(clampedLine);
      const colOffset = Math.max(0, Math.min((cd.col || 1) - 1, lineObj.length));
      const from = lineObj.from + colOffset;
      const to = Math.min(lineObj.to, Math.max(from + 1, lineObj.to));
      diagnostics.push({
        from,
        to,
        severity: cd.severity === "note" ? "info" : cd.severity,
        source: "GCC/Clang",
        message: cd.message,
      });
    }

    this.view.dispatch(setDiagnostics(this.view.state, diagnostics));
    this.scheduleMinimapRender();
  }

  public insertAtCursor(snippet: string) {
    const pos = this.view.state.selection.main.head;
    this.view.dispatch({
      changes: { from: pos, to: pos, insert: snippet },
      selection: { anchor: pos + snippet.length },
    });
    this.view.focus();
  }

  public jumpToLine(lineNumber: number, colNumber = 1) {
    const safeLine = Number.isFinite(lineNumber) ? Math.floor(lineNumber) : 1;
    const clamped = Math.max(1, Math.min(safeLine, this.view.state.doc.lines));
    const line = this.view.state.doc.line(clamped);
    const colOffset = Math.max(0, Math.min((Math.floor(colNumber) || 1) - 1, line.length));
    const anchor = line.from + colOffset;
    this.view.dispatch({
      selection: { anchor, head: colNumber > 1 ? Math.min(line.to, anchor + 1) : line.to },
      effects: EditorView.scrollIntoView(anchor, { y: "center" }),
    });
    this.view.focus();
  }

  public focus() {
    this.view.focus();
  }

  private scheduleMinimapRender() {
    if (!this.settings.showMinimap) return;
    if (this.minimapRaf !== null) return;
    this.minimapRaf = requestAnimationFrame(() => {
      this.minimapRaf = null;
      this.renderMinimap();
    });
  }

  /**
   * Renders the right-edge Minimap using a cached offscreen code layer so 60fps
   * scrolling only blits the bitmap and repaints the viewport band + gutter markers.
   */
  private renderMinimap() {
    const canvas = this.minimapCanvas;
    const h = Math.max(120, this.container.clientHeight || 360);
    const w = 80;
    if (canvas.height !== h || canvas.width !== w) {
      canvas.width = w;
      canvas.height = h;
      this.minimapCacheDirty = true;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const doc = this.view.state.doc;
    const totalLines = Math.max(1, doc.lines);

    // Rebuild offscreen code strokes only when document content or height changed
    if (!this.minimapCacheCanvas) {
      this.minimapCacheCanvas = document.createElement("canvas");
    }
    if (this.minimapCacheDirty || this.minimapCacheCanvas.height !== h || this.minimapCacheCanvas.width !== w) {
      this.minimapCacheCanvas.width = w;
      this.minimapCacheCanvas.height = h;
      const cctx = this.minimapCacheCanvas.getContext("2d");
      if (cctx) {
        cctx.fillStyle = "#0b0e15";
        cctx.fillRect(0, 0, w, h);
        const lineStep = Math.min(3, h / totalLines);
        const maxDrawLines = Math.min(totalLines, 700);
        for (let i = 1; i <= maxDrawLines; i++) {
          const ln = doc.line(i).text;
          const trimmed = ln.trim();
          if (!trimmed) continue;
          const y = ((i - 1) / totalLines) * h;
          const indentPx = Math.min(24, (ln.length - ln.trimStart().length) * 1.1);
          const barW = Math.max(4, Math.min(w - indentPx - 10, trimmed.length * 0.72));
          if (trimmed.startsWith("//") || trimmed.startsWith("/*") || trimmed.startsWith("*")) {
            cctx.fillStyle = "rgba(100, 116, 139, 0.42)";
          } else if (trimmed.startsWith("#")) {
            cctx.fillStyle = "rgba(167, 139, 250, 0.55)";
          } else if (/\b(?:void|int|float|double|bool|struct|class|enum|uint\d+_t)\b/.test(trimmed)) {
            cctx.fillStyle = "rgba(96, 165, 250, 0.55)";
          } else {
            cctx.fillStyle = "rgba(203, 213, 225, 0.34)";
          }
          cctx.fillRect(6 + indentPx, y, barW, Math.max(1, lineStep - 0.5));
        }
      }
      this.minimapCacheDirty = false;
    }

    // Blit cached code bitmap
    ctx.drawImage(this.minimapCacheCanvas, 0, 0);

    // Draw live viewport highlight band
    const scroller = this.view.scrollDOM;
    const scrollH = Math.max(1, scroller.scrollHeight);
    const vpTop = (scroller.scrollTop / scrollH) * h;
    const vpHeight = Math.max(18, (scroller.clientHeight / scrollH) * h);
    ctx.fillStyle = "rgba(59, 130, 246, 0.16)";
    ctx.fillRect(0, vpTop, w, vpHeight);
    ctx.fillStyle = "rgba(56, 189, 248, 0.58)";
    ctx.fillRect(0, vpTop, 2, vpHeight);

    // Draw bookmark ticks (cyan) and diagnostic ticks (red/amber)
    for (const bmLine of this.getBookmarks()) {
      const y = ((bmLine - 1) / totalLines) * h;
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(w - 8, y, 6, 3);
    }
    for (const issue of this.latestLintIssues) {
      const y = ((Math.max(1, issue.line) - 1) / totalLines) * h;
      ctx.fillStyle = issue.severity === "error" ? "#f43f5e" : "#f59e0b";
      ctx.fillRect(w - 5, y, 4, 3);
    }
    for (const cd of this.latestCompilerDiags) {
      const y = ((Math.max(1, cd.line) - 1) / totalLines) * h;
      ctx.fillStyle = cd.severity === "error" ? "#ff4757" : "#f59e0b";
      ctx.fillRect(w - 5, y, 4, 3);
    }
  }

  public dispose() {
    if (this.minimapRaf !== null) cancelAnimationFrame(this.minimapRaf);
    this.view.scrollDOM.removeEventListener("scroll", this.onScrollBound);
    window.removeEventListener("mousemove", this.onWindowMouseMoveBound);
    window.removeEventListener("mouseup", this.onWindowMouseUpBound);
    this.minimapCacheCanvas = null;
    this.view.destroy();
  }
}

export type _EditorInternalGuard = RangeSetBuilder<GutterMarker>;
