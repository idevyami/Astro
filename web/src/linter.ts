export interface LintIssue {
  id: string;
  rule: string;
  severity: "error" | "warning" | "info";
  line: number;
  title: string;
  detail: string;
  fixLabel?: string;
  safeFix?: boolean;
  applyFix?: (code: string) => string;
}

const ESP32_STRAPPING_PINS = new Set([0, 2, 5, 12, 15]);
const ESP32S3_STRAPPING_PINS = new Set([0, 3, 45, 46]);
const ESP32_INPUT_ONLY_PINS = new Set([34, 35, 36, 39]);
const ESP32_ADC2_PINS = new Set([0, 2, 4, 12, 13, 14, 15, 25, 26, 27]);
const ESP32S3_ADC2_PINS = new Set([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);

function stripCommentsAndStrings(line: string, state: { inBlock: boolean }): string {
  let out = "";
  let inStr: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    const next = line[i + 1];
    if (state.inBlock) {
      if (ch === "*" && next === "/") {
        state.inBlock = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (ch === "\\") {
        i++;
      } else if (ch === inStr) {
        inStr = null;
      }
      continue;
    }
    if (ch === "/" && next === "/") break;
    if (ch === "/" && next === "*") {
      state.inBlock = true;
      i++;
      continue;
    }
    if (ch === "\"" || ch === "'") {
      inStr = ch;
      out += ch + ch;
      continue;
    }
    out += ch;
  }
  return out;
}

export function lintEmbeddedCode(code: string, boardId: string): LintIssue[] {
  const issues: LintIssue[] = [];
  const lines = code.split(/\r?\n/);
  const isEsp32Classic = boardId === "esp32";
  const isEsp32S3 = boardId === "esp32s3";
  const isEsp32 = isEsp32Classic || isEsp32S3;
  const isPico = boardId === "pico";
  const isTeensy = boardId === "teensy41";
  const isStm32 = boardId === "stm32";
  const usesWifi = /#include\s*<WiFi\.h>|WiFi\.begin\s*\(/i.test(code);

  // Track which lines are inside void loop()
  let inLoop = false;
  let loopDepth = 0;
  const commentState = { inBlock: false };

  // Track pin definitions for duplicate pin collision detection
  const pinDefs = new Map<number, { name: string; line: number }[]>();

  // Track ISR names referenced by attachInterrupt
  const isrRefs: { name: string; line: number }[] = [];

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1;
    const stripped = stripCommentsAndStrings(rawLine, commentState);

    // Detect entering void loop() (ignore forward declarations like `void loop();`)
    if (
      !inLoop &&
      /\bvoid\s+loop\s*\(\s*(?:void)?\s*\)/.test(stripped) &&
      !/\bvoid\s+loop\s*\(\s*(?:void)?\s*\)\s*;/.test(stripped)
    ) {
      inLoop = true;
      loopDepth = 0;
    }
    if (inLoop) {
      for (const ch of stripped) {
        if (ch === "{") loopDepth++;
        if (ch === "}") {
          loopDepth--;
          if (loopDepth <= 0) {
            inLoop = false;
          }
        }
      }
    }

    // 1. Blocking delay() inside loop()
    const delayMatch = inLoop ? stripped.match(/\bdelay\s*\(\s*(\d+)\s*\)\s*;/) : null;
    if (delayMatch) {
      const ms = delayMatch[1];
      issues.push({
        id: `delay-${lineNum}`,
        rule: "blocking-delay",
        severity: "warning",
        line: lineNum,
        title: `Blocking delay(${ms}) inside loop()`,
        detail: "Blocks PID control, sensor reads, and serial telemetry. Convert to a non-blocking millis() timer.",
        fixLabel: "Convert to millis()",
        applyFix: (src) => {
          const arr = src.split(/\r?\n/);
          if (idx >= arr.length) return src;
          const indent = (arr[idx].match(/^(\s*)/) || ["", "  "])[1];
          arr[idx] =
            `${indent}static uint32_t _t_${lineNum} = 0; if (millis() - _t_${lineNum} < ${ms}UL) return; _t_${lineNum} = millis(); // Non-blocking replacement`;
          return arr.join("\n");
        },
      });
    }

    // 2. String heap fragmentation inside loop()
    if (
      inLoop &&
      (/\bString\s+\w+\s*=/.test(stripped) ||
        /\w+\s*\+=\s*(?:["']|String\s*\()/.test(stripped) ||
        /\w+\.concat\s*\(/.test(stripped))
    ) {
      issues.push({
        id: `string-frag-${lineNum}`,
        rule: "string-heap-frag",
        severity: "warning",
        line: lineNum,
        title: "Dynamic String allocation / concatenation inside loop()",
        detail: "Repeated Arduino String concatenation fragments RAM (drops MaxAllocHeap) and can crash Wi-Fi/TLS. Prefer char buf[64] + snprintf().",
      });
    }

    // 2b. Unsafe C string functions: sprintf() / strcpy() buffer overflow hazard
    const sprintfMatch = stripped.match(/\bsprintf\s*\(\s*([A-Za-z_]\w*)\s*,/);
    if (sprintfMatch) {
      const targetBuf = sprintfMatch[1];
      issues.push({
        id: `unsafe-sprintf-${lineNum}`,
        rule: "unsafe-c-string",
        severity: "warning",
        line: lineNum,
        title: `Unsafe sprintf(${targetBuf}, ...) Buffer Overflow Risk`,
        detail: "sprintf() does not bound output length and can silently corrupt stack memory or trigger Stack Canary panics. Use snprintf(buf, sizeof(buf), ...).",
        fixLabel: "Convert to snprintf",
        safeFix: true,
        applyFix: (src) => {
          const arr = src.split(/\r?\n/);
          if (idx >= arr.length) return src;
          arr[idx] = arr[idx].replace(
            /\bsprintf\s*\(\s*([A-Za-z_]\w*)\s*,/,
            "snprintf($1, sizeof($1),"
          );
          return arr.join("\n");
        },
      });
    }
    const strcpyMatch = stripped.match(/\bstrcpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)/);
    if (strcpyMatch) {
      const dstBuf = strcpyMatch[1];
      issues.push({
        id: `unsafe-strcpy-${lineNum}`,
        rule: "unsafe-c-string",
        severity: "warning",
        line: lineNum,
        title: `Unsafe strcpy(${dstBuf}, ...) Buffer Overflow Risk`,
        detail: "strcpy() performs no bounds check. Convert to snprintf(dst, sizeof(dst), \"%s\", src) to guarantee null-termination and prevent stack smashing.",
        fixLabel: "Convert to snprintf",
        safeFix: true,
        applyFix: (src) => {
          const arr = src.split(/\r?\n/);
          if (idx >= arr.length) return src;
          arr[idx] = arr[idx].replace(
            /\bstrcpy\s*\(\s*([A-Za-z_]\w*)\s*,\s*([^)]+)\)/,
            'snprintf($1, sizeof($1), "%s", $2)'
          );
          return arr.join("\n");
        },
      });
    }

    // 2c. Blocking while(...) loop without yield()/vTaskDelay()/timeout inside loop() (Task WDT risk)
    const whileCondRe = /\bwhile\s*\((?:[^()]|\([^()]*\))+\)/;
    const emptySpinRe = /(\bwhile\s*\((?:[^()]|\([^()]*\))+\))\s*(?:;|\{\s*\})/;
    if (
      inLoop &&
      whileCondRe.test(stripped) &&
      !/\bwhile\s*\(\s*WiFi\.status/.test(stripped) &&
      !/\bwhile\s*\(\s*!\s*Serial/.test(stripped) &&
      !/millis\s*\(|micros\s*\(|timeout|yield\s*\(|vTaskDelay|delay\s*\(/.test(stripped)
    ) {
      const windowText = lines.slice(idx, Math.min(lines.length, idx + 4)).join("\n");
      const hasYieldOrGuard = /\b(yield|vTaskDelay|vTaskDelayUntil|esp_task_wdt_reset|wdt_reset|delay|millis|micros)\s*\(|timeout/i.test(windowText);
      const isEmptySpin = emptySpinRe.test(stripped);
      if (!hasYieldOrGuard && (isEmptySpin || /\bwhile\s*\(\s*(?:true|1|!|digitalRead|Serial\.available)/.test(stripped))) {
        issues.push({
          id: `blocking-while-${lineNum}`,
          rule: "blocking-while-wdt",
          severity: "warning",
          line: lineNum,
          title: "Blocking while() Loop Without yield() / Timeout (Task WDT Risk)",
          detail: "Tight while() loops starve the Idle Task and Wi-Fi stack, triggering ESP32 Task Watchdog (TWDT) resets. Add yield() / vTaskDelay(1) or a millis() timeout.",
          fixLabel: isEmptySpin ? "Insert yield()" : undefined,
          safeFix: isEmptySpin,
          applyFix: isEmptySpin
            ? (src) => {
                const arr = src.split(/\r?\n/);
                if (idx >= arr.length) return src;
                arr[idx] = arr[idx].replace(emptySpinRe, "$1 { yield(); }");
                return arr.join("\n");
              }
            : undefined,
        });
      }
    }

    // 3. Collect #define / const int PIN_* declarations for collision check
    const defMatch = stripped.match(/^\s*#define\s+([A-Z0-9_]*PIN[A-Z0-9_]*|[A-Z0-9_]+_(?:TX|RX|SDA|SCL|PWM|DIR|EN|CS))\s+(\d+)\b/);
    const constMatch = stripped.match(/^\s*(?:constexpr|const)\s+(?:int|uint8_t)\s+(\w*(?:pin|Pin|PIN|Sda|Scl|Pwm|Dir)\w*)\s*=\s*(\d+)\s*;/);
    const pinDecl = defMatch || constMatch;
    if (pinDecl) {
      const name = pinDecl[1];
      const pinNum = parseInt(pinDecl[2], 10);
      if (!Number.isNaN(pinNum)) {
        const list = pinDefs.get(pinNum) || [];
        list.push({ name, line: lineNum });
        pinDefs.set(pinNum, list);
      }
    }

    // 4. ESP32 / ESP32-S3 strapping pin hazards
    if (isEsp32) {
      const strappingSet = isEsp32S3 ? ESP32S3_STRAPPING_PINS : ESP32_STRAPPING_PINS;
      const adc2Set = isEsp32S3 ? ESP32S3_ADC2_PINS : ESP32_ADC2_PINS;
      for (const pm of stripped.matchAll(/\b(pinMode|digitalWrite)\s*\(\s*(\d+)\s*,\s*([^)]*)\)/g)) {
        const fnName = pm[1];
        const pin = parseInt(pm[2], 10);
        const restArg = pm[3] || "";
        if (strappingSet.has(pin)) {
          issues.push({
            id: `strap-${lineNum}-${pin}`,
            rule: "esp32-strapping-pin",
            severity: isEsp32Classic && pin === 12 ? "error" : "warning",
            line: lineNum,
            title: `${isEsp32S3 ? "ESP32-S3" : "ESP32"} Strapping Pin GPIO ${pin}`,
            detail:
              isEsp32Classic && pin === 12
                ? "GPIO 12 sets flash voltage on boot! Pulling it HIGH at boot will prevent ESP32 from booting."
                : `GPIO ${pin} controls ${isEsp32S3 ? "ESP32-S3" : "ESP32"} boot/strapping mode. Avoid external pull-ups/downs that conflict with boot.`,
          });
        }
        if (isEsp32Classic && ESP32_INPUT_ONLY_PINS.has(pin) && (fnName === "digitalWrite" || /\bOUTPUT\b/.test(restArg))) {
          issues.push({
            id: `input-only-${lineNum}-${pin}`,
            rule: "esp32-input-only",
            severity: "error",
            line: lineNum,
            title: `GPIO ${pin} is Input-Only on ESP32`,
            detail: "GPIO 34, 35, 36, and 39 cannot be driven as OUTPUT and have no internal pull-up/pull-down resistors.",
          });
        }
      }

      // 5. ADC2 + Wi-Fi conflict
      if (usesWifi) {
        for (const adc of stripped.matchAll(/\banalogRead\s*\(\s*(\d+)\s*\)/g)) {
          const pin = parseInt(adc[1], 10);
          if (adc2Set.has(pin)) {
            issues.push({
              id: `adc2-wifi-${lineNum}-${pin}`,
              rule: "esp32-adc2-wifi",
              severity: "error",
              line: lineNum,
              title: `ADC2 Conflict: analogRead(${pin}) with Wi-Fi`,
              detail: isEsp32S3
                ? "ESP32-S3 ADC2 pins (GPIO 11–20) cannot be used while Wi-Fi is active. Move this sensor to an ADC1 pin (GPIO 1–10)."
                : "ESP32 ADC2 pins cannot be used while Wi-Fi is active. Move this sensor to an ADC1 pin (GPIO 32–39).",
            });
          }
        }
      }
    }

    // 4b. Board-specific hardware guards for Nano, Uno/Mega, Pico (RP2040), STM32 Blue Pill
    if (boardId === "nano") {
      for (const m of stripped.matchAll(/\b(pinMode|digitalWrite)\s*\(\s*(A6|A7)\s*,\s*([^)]*)\)/g)) {
        const fnName = m[1];
        const pinName = m[2];
        const arg = m[3] || "";
        if (fnName === "digitalWrite" || /\bOUTPUT\b/.test(arg)) {
          issues.push({
            id: `nano-analog-only-${lineNum}-${pinName}`,
            rule: "nano-analog-only",
            severity: "error",
            line: lineNum,
            title: `Arduino Nano ${pinName} is Analog Input-Only`,
            detail: "A6 and A7 on Arduino Nano (ATmega328P TQFP-32) have no digital output drivers and can only be read with analogRead().",
          });
        }
      }
    }

    if ((boardId === "uno" || boardId === "nano" || boardId === "mega") && /Serial\.begin\s*\(/i.test(code)) {
      for (const m of stripped.matchAll(/\b(pinMode|digitalWrite)\s*\(\s*(0|1)\s*,/g)) {
        const pin = m[2];
        issues.push({
          id: `avr-uart0-${lineNum}-${pin}`,
          rule: "avr-uart0-conflict",
          severity: "warning",
          line: lineNum,
          title: `Pin D${pin} conflicts with USB Serial (UART0)`,
          detail: "D0 (RX0) and D1 (TX0) are wired to the USB-UART bridge. Using them as GPIO breaks Serial Monitor telemetry and sketch uploads.",
        });
      }
    }

    if (boardId === "pico") {
      for (const adc of stripped.matchAll(/\banalogRead\s*\(\s*(\d+)\s*\)/g)) {
        const pin = parseInt(adc[1], 10);
        if (pin !== 26 && pin !== 27 && pin !== 28) {
          issues.push({
            id: `pico-adc-${lineNum}-${pin}`,
            rule: "pico-invalid-adc",
            severity: "error",
            line: lineNum,
            title: `RP2040 GP${pin} has no ADC channel`,
            detail: "Raspberry Pi Pico only supports hardware 12-bit ADC on GP26 (A0), GP27 (A1), and GP28 (A2).",
          });
        }
      }
    }

    if (boardId === "stm32") {
      for (const m of stripped.matchAll(/\b(pinMode|digitalWrite)\s*\(\s*(PC13|PA11|PA12)\s*,/g)) {
        const pinName = m[2];
        if (pinName === "PC13") {
          issues.push({
            id: `stm32-pc13-${lineNum}`,
            rule: "stm32-pc13-limit",
            severity: "info",
            line: lineNum,
            title: "STM32 PC13 Current Limit (3 mA max)",
            detail: "PC13 is connected to the RTC domain (max 3 mA sink, active-low onboard LED). Do not drive relays, servos, or MOSFET gates from PC13.",
          });
        } else {
          issues.push({
            id: `stm32-usb-${lineNum}-${pinName}`,
            rule: "stm32-usb-can-conflict",
            severity: "warning",
            line: lineNum,
            title: `STM32 ${pinName} is shared with Native USB`,
            detail: "PA11 (USB D-) and PA12 (USB D+) are shared between USB CDC and CAN1. Driving them as GPIO disables USB Serial.",
          });
        }
      }
    }

    // 5b. Real-World 24/7 Field Reliability Rules (Greenhouse / IoT / Industrial Robotics)
    // (a) Infinite blocking Wi-Fi reconnect loop (freezes relays/sensors & trips WDT when router drops)
    if (/\bwhile\s*\(\s*WiFi\.status\s*\(\s*\)\s*!=\s*WL_CONNECTED\s*\)/.test(stripped)) {
      issues.push({
        id: `wifi-block-${lineNum}`,
        rule: "esp32-wifi-blocking",
        severity: "error",
        line: lineNum,
        title: "Infinite Blocking Wi-Fi Loop (Freezes System on Outage)",
        detail: "If your router drops or reboots, `while (WiFi.status() != WL_CONNECTED)` permanently stalls sensors/relays and triggers Watchdog resets. Use a bounded timeout + non-blocking reconnect in loop().",
        fixLabel: "Add 15s Timeout",
        applyFix: (src) =>
          src.replace(
            /\bwhile\s*\(\s*WiFi\.status\s*\(\s*\)\s*!=\s*WL_CONNECTED\s*\)/,
            "unsigned long _w0 = millis(); while (WiFi.status() != WL_CONNECTED && millis() - _w0 < 15000UL)"
          ),
      });
    }

    // (b) Native USB CDC `while (!Serial)` hang when running on battery/wall adapter
    if (
      (boardId === "esp32s3" || boardId === "pico" || boardId === "teensy41" || boardId === "stm32") &&
      /\bwhile\s*\(\s*!\s*Serial\s*\)\s*;/.test(stripped)
    ) {
      issues.push({
        id: `usb-serial-hang-${lineNum}`,
        rule: "usb-cdc-serial-hang",
        severity: "error",
        line: lineNum,
        title: "while (!Serial) Hangs Forever Without PC USB",
        detail: `On ${boardId.toUpperCase()} Native USB CDC, \`while (!Serial);\` blocks boot indefinitely when powered by a battery or wall adapter. Add a 2.5s timeout.`,
        fixLabel: "Add 2.5s Timeout",
        applyFix: (src) =>
          src.replace(
            /\bwhile\s*\(\s*!\s*Serial\s*\)\s*;/,
            "unsigned long _s0 = millis(); while (!Serial && millis() - _s0 < 2500UL) { delay(10); }"
          ),
      });
    }

    // (c) 49.7-day millis() rollover bug: `millis() > nextRun` instead of `(millis() - lastRun) >= interval`
    if (/\bmillis\s*\(\s*\)\s*(?:>=|>)\s*[A-Za-z_]\w*/.test(stripped) && !/millis\s*\(\s*\)\s*-/.test(stripped)) {
      issues.push({
        id: `millis-rollover-${lineNum}`,
        rule: "millis-rollover-bug",
        severity: "warning",
        line: lineNum,
        title: "49.7-Day millis() Rollover Bug",
        detail: "Comparing `millis() >= nextTime` fails silently after 49.7 days when uint32_t wraps to 0. Always use subtraction: `(millis() - lastMs) >= intervalMs`.",
      });
    }

    // (d) Volatile long-interval schedule risk (e.g. 1-hour greenhouse check reset by reboot!)
    const longMsMatch = stripped.match(/\b(?:interval|period|delay|check|schedule)\w*\s*=\s*(\d{6,})(?:UL|ul|L|l)?\b/i)
      || stripped.match(/\b(\d{6,})(?:UL|ul)?\b.*(?:hour|min|greenhouse|water|pump|sensor)/i);
    if (
      longMsMatch &&
      !/Preferences|RTC_DATA_ATTR|DS3231|RTClib|nvs_flash|RTC_DS3231/i.test(code)
    ) {
      issues.push({
        id: `volatile-sched-${lineNum}`,
        rule: "volatile-timer-reset-risk",
        severity: "warning",
        line: lineNum,
        title: "Long Timer Lost on Reboot (Greenhouse / 24-7 Risk)",
        detail: "A long-interval timer stored only in RAM (`millis()`) restarts from 0 after any brownout or Wi-Fi WDT reset (e.g. a 1h check becomes 1.5h+ late). Persist timestamps in ESP32 NVS (`Preferences`), `RTC_DATA_ATTR`, or a DS3231 battery-backed RTC.",
      });
    }

    // (e) Flash / EEPROM wear-out inside loop()
    if (inLoop && /\b(EEPROM\.(?:write|put|commit)|prefs\.put\w+)\s*\(/.test(stripped)) {
      issues.push({
        id: `eeprom-wear-${lineNum}`,
        rule: "eeprom-wearout-in-loop",
        severity: "warning",
        line: lineNum,
        title: "Flash / EEPROM Write Inside loop() (Wear-Out Risk)",
        detail: "AVR EEPROM (~100k cycles) and ESP32 Flash (~10k–100k cycles) wear out in hours if written every loop(). Guard writes with a dirty flag, value-change check, or hourly rate limit.",
      });
    }

    // (f) ESP32 I2C Wire.begin() without Wire.setTimeOut() (SDA stuck-low freeze risk)
    if (isEsp32 && /\bWire\.begin\s*\(/.test(stripped) && !/Wire\.setTimeOut\s*\(/i.test(code)) {
      issues.push({
        id: `i2c-timeout-${lineNum}`,
        rule: "i2c-hang-no-timeout",
        severity: "info",
        line: lineNum,
        title: "I2C Bus Missing Timeout Protection",
        detail: "EMI from relays/motors can latch a sensor's SDA line LOW and hang Wire calls indefinitely. Add `Wire.setTimeOut(50);` and a 9-clock bus recovery routine.",
        fixLabel: "Add Wire.setTimeOut(50)",
        applyFix: (src) => src.replace(/(\bWire\.begin\s*\([^)]*\)\s*;)/, "$1\n  Wire.setTimeOut(50); // Prevent I2C SDA-stuck freeze"),
      });
    }

    // (g) ESP32 Arduino Core v3.x removed ledcSetup() & ledcAttachPin()
    if (isEsp32 && /\b(ledcSetup|ledcAttachPin)\s*\(/.test(stripped)) {
      issues.push({
        id: `esp32-ledc-v3-${lineNum}`,
        rule: "esp32-core3-ledc-deprecated",
        severity: "error",
        line: lineNum,
        title: "ESP32 Core v3.x Removed ledcSetup / ledcAttachPin",
        detail: "Arduino-ESP32 Core v3.0+ replaced `ledcSetup(ch, freq, res)` + `ledcAttachPin(pin, ch)` with `ledcAttach(pin, freq, res)` and changed `ledcWrite(pin, duty)` to take the GPIO pin.",
      });
    }

    // (h) ESP32 Deep-Sleep battery drain without disabling Wi-Fi / isolating RTC GPIO
    if (isEsp32 && /\besp_deep_sleep_start\s*\(\s*\)/.test(stripped) && !/WiFi\.mode\s*\(\s*WIFI_OFF\s*\)|rtc_gpio_isolate/i.test(code)) {
      issues.push({
        id: `esp32-sleep-leak-${lineNum}`,
        rule: "esp32-deep-sleep-leak",
        severity: "warning",
        line: lineNum,
        title: "Deep-Sleep Current Leak Risk (Wi-Fi / Floating RTC Pins)",
        detail: "Before `esp_deep_sleep_start()`, call `WiFi.disconnect(true); WiFi.mode(WIFI_OFF);` and `rtc_gpio_isolate(GPIO_NUM_12)` to avoid mA-level battery drain. (Note: AMS1117 dev boards also burn ~5–15 mA quiescent).",
      });
    }

    // (i) Classic ESP32 GPIO 6–11 are wired to internal SPI Flash (fatal boot loop / crash)
    if (isEsp32Classic) {
      for (const fm of stripped.matchAll(/\b(?:pinMode|digitalWrite|digitalRead|analogWrite|ledcAttach)\s*\(\s*(\d+)\s*[,)]/g)) {
        const pin = parseInt(fm[1], 10);
        if (pin >= 6 && pin <= 11) {
          issues.push({
            id: `esp32-flash-pin-${lineNum}-${pin}`,
            rule: "esp32-flash-pins-fatal",
            severity: "error",
            line: lineNum,
            title: `FATAL: ESP32 GPIO ${pin} Is Connected to Internal SPI Flash`,
            detail: "GPIO 6, 7, 8, 9, 10, and 11 are hardwired to the ESP32-WROOM SPI Flash chip. Driving or reconfiguring them causes immediate crashes or permanent boot loops.",
          });
        }
      }
    }

    // (j) Blocking pulseIn(pin, state) without timeout stalls robot/control loop for 1 full second
    const pulseMatch = stripped.match(/\bpulseIn\s*\(\s*([^,]+),\s*([^,)]+)\s*\)/);
    if (pulseMatch) {
      issues.push({
        id: `pulsein-block-${lineNum}`,
        rule: "blocking-pulsein",
        severity: "warning",
        line: lineNum,
        title: "pulseIn() Missing Timeout (1-Second Loop Freeze Risk)",
        detail: "Without a 3rd timeout argument, `pulseIn()` blocks for 1,000,000 µs (1 second!) when an ultrasonic echo or RC signal drops. Pass a timeout like `25000UL` (~4.2m max).",
        fixLabel: "Add 25ms Timeout",
        applyFix: (src) =>
          src.replace(
            /\bpulseIn\s*\(\s*([^,]+),\s*([^,)]+)\s*\)/,
            "pulseIn($1, $2, 25000UL)"
          ),
      });
    }

    // (k) Blocking Serial.readString / parseInt / parseFloat inside loop() (1000ms default timeout)
    if (inLoop && /\bSerial\.(?:readString|readStringUntil|parseInt|parseFloat)\s*\(/.test(stripped)) {
      issues.push({
        id: `serial-parse-block-${lineNum}`,
        rule: "blocking-serial-parse",
        severity: "warning",
        line: lineNum,
        title: "Blocking Serial Stream Parse Inside loop() (1000ms Default Timeout)",
        detail: "`Serial.readString()` / `parseInt()` / `parseFloat()` blocks for up to 1 second waiting for more bytes. Call `Serial.setTimeout(15);` in setup() or parse bytes non-blockingly via `Serial.available()`.",
      });
    }

    // (l) ESP32 dacWrite() only works on GPIO 25 (DAC1) and GPIO 26 (DAC2)
    if (isEsp32Classic) {
      for (const dm of stripped.matchAll(/\bdacWrite\s*\(\s*(\d+)\s*,/g)) {
        const pin = parseInt(dm[1], 10);
        if (pin !== 25 && pin !== 26) {
          issues.push({
            id: `esp32-dac-${lineNum}-${pin}`,
            rule: "esp32-dac-pins-only",
            severity: "error",
            line: lineNum,
            title: `ESP32 GPIO ${pin} Has No Hardware DAC`,
            detail: "Classic ESP32 only has 8-bit hardware DAC channels on GPIO 25 (DAC1) and GPIO 26 (DAC2). Use `ledcAttach/ledcWrite` PWM on other pins.",
          });
        }
      }
    }

    // (m) AVR Uno/Nano (2KB SRAM): long Serial.print("...") string literals without F() macro
    if (boardId === "uno" || boardId === "nano") {
      const strLit = rawLine.match(/\bSerial\.print(?:ln)?\s*\(\s*"([^"]{24,})"\s*\)/);
      if (strLit && !rawLine.includes("F(\"")) {
        const literal = strLit[1];
        issues.push({
          id: `avr-f-macro-${lineNum}`,
          rule: "avr-sram-string-literal",
          severity: "warning",
          line: lineNum,
          title: "Long String Literal Wastes AVR 2KB SRAM (Missing F() Macro)",
          detail: "On Arduino Uno/Nano (2 KB RAM), string literals in `Serial.println(\"...\")` are copied into SRAM at boot. Wrap them in `F(\"...\")` to keep them in Flash.",
          fixLabel: "Wrap in F()",
          applyFix: (src) => src.replace(`"${literal}"`, `F("${literal}")`),
        });
      }
    }

    // (n) Unguarded division by `dt` in PID / sensor loops (NaN/Inf spike on first boot tick)
    if (/\s\/\s*dt\b/.test(stripped) && !/dt\s*(?:<=|<|>|>=|==)\s*0|dt\s*<=?\s*1e-/.test(code)) {
      issues.push({
        id: `pid-div-dt-${lineNum}`,
        rule: "pid-divide-by-zero-dt",
        severity: "warning",
        line: lineNum,
        title: "Unguarded Division by 'dt' (NaN / Motor Spike Risk)",
        detail: "Dividing by `dt` without guarding `if (dt <= 1e-6f) return;` produces `Inf`/`NaN` on the first loop tick and can command 100% motor torque.",
      });
    }

    // (o) 16-bit AVR signed `int` overflow (max 32,767 on Uno/Nano/Mega!)
    if (boardId === "uno" || boardId === "nano" || boardId === "mega") {
      const intOv = stripped.match(/\bint\s+([A-Za-z_]\w*)\s*=\s*(\d{5,})\b/);
      if (intOv && parseInt(intOv[2], 10) > 32767) {
        const varName = intOv[1];
        const valStr = intOv[2];
        issues.push({
          id: `avr-int16-${lineNum}-${varName}`,
          rule: "avr-int16-overflow",
          severity: "error",
          line: lineNum,
          title: `AVR 16-bit int Overflow: '${varName} = ${valStr}' (> 32767)`,
          detail: `On Arduino ${boardId.toUpperCase()}, \`int\` is 16-bit signed (max 32,767). Assigning ${valStr} overflows into a negative number and breaks timers/counters. Use \`uint32_t\`.`,
          fixLabel: "Change to uint32_t",
          applyFix: (src) =>
            src.replace(
              new RegExp(`\\bint\\s+${varName}\\s*=\\s*${valStr}`),
              `uint32_t ${varName} = ${valStr}UL`
            ),
        });
      }
    }

    // (p) ESP32 WiFi.begin() missing WiFi.setAutoReconnect(true)
    if (isEsp32 && /\bWiFi\.begin\s*\(/.test(stripped) && !/WiFi\.setAutoReconnect\s*\(/i.test(code)) {
      issues.push({
        id: `esp32-wifi-autorec-${lineNum}`,
        rule: "esp32-wifi-no-autoreconnect",
        severity: "info",
        line: lineNum,
        title: "ESP32 WiFi.begin() Without WiFi.setAutoReconnect(true)",
        detail: "If your router reboots overnight, ESP32 may stay offline until manual reset unless `WiFi.setAutoReconnect(true);` is enabled.",
        fixLabel: "Add AutoReconnect",
        applyFix: (src) =>
          src.replace(
            /(\bWiFi\.begin\s*\([^)]*\)\s*;)/,
            "WiFi.setAutoReconnect(true);\n  $1"
          ),
      });
    }

    // (q) Exact float equality comparison (e.g. `temp == 25.0`) fails due to IEEE-754 rounding
    if (/\b(?:temp|hum|volt|angle|speed|pressure|moisture|ph|ec|dist)\w*\s*==\s*\d+\.\d+/i.test(stripped)) {
      issues.push({
        id: `float-eq-${lineNum}`,
        rule: "float-equality-trap",
        severity: "warning",
        line: lineNum,
        title: "Exact Float Equality Check ('==') on Sensor Value",
        detail: "Floating-point sensor readings almost never hit an exact decimal (e.g. 25.000000). Use range hysteresis (`temp >= 25.0f` / `temp <= 23.5f`) or `fabsf(a - b) < 0.05f`.",
      });
    }

    // (r) AVR Uno/Nano Timer1 conflict: <Servo.h> disables analogWrite() PWM on pins D9 & D10!
    if ((boardId === "uno" || boardId === "nano") && /#include\s*<Servo\.h>/i.test(code)) {
      for (const sm of stripped.matchAll(/\banalogWrite\s*\(\s*(9|10)\s*,/g)) {
        issues.push({
          id: `avr-servo-pwm-${lineNum}-${sm[1]}`,
          rule: "avr-servo-timer1-conflict",
          severity: "error",
          line: lineNum,
          title: `Servo.h Disables PWM on Pin D${sm[1]} (Timer1 Conflict)`,
          detail: "On Arduino Uno/Nano, including <Servo.h> claims hardware Timer1 and silently disables `analogWrite()` on pins D9 and D10. Move motor/LED PWM to D3, D5, D6, or D11.",
        });
      }
    }

    // (s) AVR Uno/Nano Timer2 conflict: tone() disables analogWrite() PWM on pins D3 & D11!
    if ((boardId === "uno" || boardId === "nano") && /\btone\s*\(/i.test(code)) {
      for (const tm of stripped.matchAll(/\banalogWrite\s*\(\s*(3|11)\s*,/g)) {
        issues.push({
          id: `avr-tone-pwm-${lineNum}-${tm[1]}`,
          rule: "avr-tone-timer2-conflict",
          severity: "error",
          line: lineNum,
          title: `tone() Disables PWM on Pin D${tm[1]} (Timer2 Conflict)`,
          detail: "On Arduino Uno/Nano, calling `tone()` claims hardware Timer2 and silently breaks `analogWrite()` on pins D3 and D11. Move PWM to D5, D6, D9, or D10.",
        });
      }
    }

    // (t) AVR 8-bit analogWrite() overflow (duty > 255 wraps modulo 256 — e.g. 256 turns motor OFF!)
    if (boardId === "uno" || boardId === "nano" || boardId === "mega") {
      for (const pm of stripped.matchAll(/\banalogWrite\s*\(\s*[^,]+,\s*(\d+)\s*\)/g)) {
        const duty = parseInt(pm[1], 10);
        if (duty > 255) {
          issues.push({
            id: `avr-pwm-wrap-${lineNum}-${duty}`,
            rule: "avr-pwm-duty-overflow",
            severity: "error",
            line: lineNum,
            title: `AVR analogWrite() Overflow: ${duty} > 255 (Wraps to ${duty % 256})`,
            detail: `AVR \`analogWrite()\` is strictly 8-bit (0–255). Passing ${duty} wraps modulo 256 to ${duty % 256} (e.g. 256 = 0% OFF!). Clamp to 255.`,
            fixLabel: "Clamp to 255",
            applyFix: (src) => src.replace(new RegExp(`(\\banalogWrite\\s*\\([^,]+,\\s*)${duty}(\\s*\\))`), "$1255$2"),
          });
        }
      }
    }

    // (u) ESP32 FreeRTOS tiny task stack (< 2048 bytes -> Stack Canary Watchpoint crash!)
    if (isEsp32) {
      const taskStackM = stripped.match(/\bxTaskCreate(?:PinnedToCore)?\s*\(\s*[^,]+,\s*[^,]+,\s*(\d+)\s*,/);
      if (taskStackM) {
        const bytes = parseInt(taskStackM[1], 10);
        if (bytes > 0 && bytes < 2048) {
          issues.push({
            id: `esp32-freertos-stack-${lineNum}-${bytes}`,
            rule: "esp32-freertos-tiny-stack",
            severity: "error",
            line: lineNum,
            title: `ESP32 FreeRTOS Task Stack Too Small (${bytes} bytes)`,
            detail: `On ESP32 (ESP-IDF), \`xTaskCreate\` stack depth is in BYTES (not 32-bit words). ${bytes} bytes overflows immediately on \`Serial.printf\` or Wi-Fi/I2C calls ("Stack canary watchpoint triggered"). Use at least 4096 bytes.`,
            fixLabel: "Bump Stack to 4096",
            applyFix: (src) =>
              src.replace(
                new RegExp(`(\\bxTaskCreate(?:PinnedToCore)?\\s*\\(\\s*[^,]+,\\s*[^,]+,\\s*)${bytes}(\\s*,)`),
                "$14096$2"
              ),
          });
        }
      }
    }

    // (v) ESP32 TWAI / CAN Bus without twai_initiate_recovery() -> permanent Bus-Off freeze (ret=263)
    if (isEsp32 && /\btwai_(?:driver_install|transmit)\s*\(/.test(stripped) && !/\btwai_initiate_recovery\s*\(/.test(code)) {
      issues.push({
        id: `esp32-twai-busoff-${lineNum}`,
        rule: "esp32-twai-no-busoff-recovery",
        severity: "warning",
        line: lineNum,
        title: "ESP32 TWAI (CAN) Missing Bus-Off Recovery Handler",
        detail: "If noisy wiring or a disconnected motor node pushes TEC >= 256, ESP32 TWAI enters BUS-OFF and returns `ESP_ERR_INVALID_STATE` (ret=263) permanently until `twai_initiate_recovery()` is called.",
      });
    }

    // (w) Raw IMU gyro integration without bias calibration / sensor fusion
    if (/\b(?:yaw|pitch|roll|angle\w*)\s*\+=\s*(?:gx|gy|gz|gyro\w*)\s*\*\s*dt\b/i.test(stripped) && !/(?:bias|offset|madgwick|mahony|kalman|complementary)/i.test(code)) {
      issues.push({
        id: `imu-gyro-drift-${lineNum}`,
        rule: "imu-gyro-no-bias-cal",
        severity: "info",
        line: lineNum,
        title: "Raw Gyro Integration Without Bias Calibration or Sensor Fusion",
        detail: "Integrating raw gyroscope rates (`angle += gyro * dt`) accumulates unbounded drift within seconds. Subtract a stationary boot bias offset and fuse with accelerometer via Complementary / Madgwick / Mahony filter.",
      });
    }

    // 6. attachInterrupt ISR tracking
    const isrMatch = stripped.match(/\battachInterrupt\s*\([^,]+,\s*([A-Za-z_]\w*)\s*,/);
    if (isrMatch) {
      isrRefs.push({ name: isrMatch[1], line: lineNum });
    }
  });

  // 6b. Unsafe Serial/delay/Wire calls & missing `volatile` inside ISR bodies
  const isrBodyRe = /\bvoid\s+(?:IRAM_ATTR\s+)?([A-Za-z_]\w*)\s*\([^)]*\)\s*\{([^}]*)\}/g;
  const knownIsrNames = new Set(isrRefs.map((r) => r.name));
  let isrBodyMatch: RegExpExecArray | null;
  while ((isrBodyMatch = isrBodyRe.exec(code)) !== null) {
    const fnHeader = isrBodyMatch[0].slice(0, isrBodyMatch[0].indexOf("{"));
    const fnName = isrBodyMatch[1];
    const isMarkedIsr = /\bIRAM_ATTR\b/.test(fnHeader) || knownIsrNames.has(fnName);
    if (!isMarkedIsr) continue;
    const body = isrBodyMatch[2];
    const fnLine = code.slice(0, isrBodyMatch.index).split(/\r?\n/).length;

    if (/\b(Serial\.(?:print|println|printf)|delay\s*\(|Wire\.)/.test(body)) {
      issues.push({
        id: `isr-unsafe-${fnName}`,
        rule: "isr-unsafe-call",
        severity: "error",
        line: fnLine,
        title: `Unsafe Blocking/I/O Call Inside ISR '${fnName}()'`,
        detail: "Calling `Serial.print()`, `delay()`, or `Wire.*` inside an ISR causes Guru Meditation panics or deadlocks. Set a `volatile bool` flag in the ISR and handle I/O inside `loop()`.",
      });
    }

    const mutatedVars = new Set<string>();
    for (const m of body.matchAll(/\b([A-Za-z_]\w*)\s*(?:\+\+|--|\+=|-=|=[^=])/g)) {
      mutatedVars.add(m[1]);
    }
    for (const varName of mutatedVars) {
      const declRe = new RegExp(`(^|\\n)([ \\t]*)(?!volatile\\b)(?:static\\s+)?(?:unsigned\\s+)?(?:bool|int|long|uint8_t|uint16_t|uint32_t|int32_t|float|double)\\s+${varName}\\b`, "m");
      const declMatch = code.match(declRe);
      if (declMatch) {
        const declLine = code.slice(0, declMatch.index || 0).split(/\r?\n/).length + (declMatch[1] === "\n" ? 1 : 0);
        issues.push({
          id: `isr-volatile-${varName}`,
          rule: "isr-missing-volatile",
          severity: "warning",
          line: declLine,
          title: `Variable '${varName}' Modified in ISR '${fnName}()' Missing 'volatile'`,
          detail: `Without \`volatile\`, GCC optimization (-Os/-O2) can cache '${varName}' in a CPU register inside loop() and never see changes made by ISR '${fnName}()'.`,
          fixLabel: `Make '${varName}' volatile`,
          applyFix: (src) =>
            src.replace(
              new RegExp(`(^|\\n)([ \\t]*)((?:static\\s+)?(?:unsigned\\s+)?(?:bool|int|long|uint8_t|uint16_t|uint32_t|int32_t|float|double)\\s+${varName}\\b)`, "m"),
              "$1$2volatile $3"
            ),
        });
      }
    }
  }

  // Check missing IRAM_ATTR for ESP32 ISRs
  if (isEsp32) {
    for (const ref of isrRefs) {
      const fnRegex = new RegExp(`(^|\\n)([^\\n]*\\bvoid\\s+(?:IRAM_ATTR\\s+)?${ref.name}\\s*\\()`, "m");
      const match = code.match(fnRegex);
      if (match && !match[2].includes("IRAM_ATTR")) {
        const fnLine = code.slice(0, match.index || 0).split(/\r?\n/).length + (match[1] === "\n" ? 1 : 0);
        issues.push({
          id: `iram-${ref.name}`,
          rule: "isr-missing-iram",
          severity: "error",
          line: fnLine,
          title: `ISR '${ref.name}()' missing IRAM_ATTR`,
          detail: "ESP32 interrupt handlers without IRAM_ATTR trigger 'Cache disabled' Guru Meditation panics during flash access.",
          fixLabel: "Add IRAM_ATTR",
          applyFix: (src) =>
            src.replace(
              new RegExp(`\\bvoid\\s+${ref.name}\\s*\\(`),
              `void IRAM_ATTR ${ref.name}(`
            ),
        });
      }
    }
  }

  // 7. Native USB-CDC `while (!Serial)` infinite hang on battery power (ESP32-S3 / RP2040 / Teensy)
  if (isEsp32S3 || isPico || isTeensy) {
    const cdcRe = /\bwhile\s*\(\s*!Serial\s*\)\s*(?:\{\s*(?:delay\s*\([^)]*\)\s*;\s*)?\}|;)/m;
    const cdcMatch = code.match(cdcRe);
    if (cdcMatch && !/while\s*\(\s*!Serial\s*&&/.test(code)) {
      const cdcLine = code.slice(0, cdcMatch.index || 0).split(/\r?\n/).length;
      issues.push({
        id: "usb-cdc-wait-hang",
        rule: "usb-cdc-serial-wait-hang",
        severity: "error",
        line: cdcLine,
        title: "Infinite `while (!Serial)` Hang on Battery Power (Native USB-CDC)",
        detail: "On native USB-CDC boards (ESP32-S3, RP2040, Teensy 4.1), `while (!Serial)` blocks forever when the robot runs on battery without a USB host attached. Always add a 2-second timeout.",
        fixLabel: "Add 2s USB timeout",
        applyFix: (src) =>
          src.replace(
            cdcRe,
            "uint32_t _usbT0 = millis(); while (!Serial && millis() - _usbT0 < 2000) { delay(10); }"
          ),
      });
    }
  }

  // 8. FreeRTOS Priority Inversion trap: using Binary Semaphore instead of Mutex for resource locking
  if (/\bxSemaphoreCreateBinary\s*\(/.test(code) && /\bxSemaphoreTake\s*\(/.test(code) && /\bxSemaphoreGive\s*\(/.test(code) && !/\bxSemaphoreGiveFromISR\s*\(/.test(code)) {
    const semMatch = code.match(/\bxSemaphoreCreateBinary\s*\(\s*\)/);
    if (semMatch) {
      const semLine = code.slice(0, semMatch.index || 0).split(/\r?\n/).length;
      issues.push({
        id: "freertos-prio-inv",
        rule: "freertos-priority-inversion-binary-sem",
        severity: "warning",
        line: semLine,
        title: "FreeRTOS Priority Inversion Risk (Binary Semaphore Used as Lock)",
        detail: "`xSemaphoreCreateBinary()` lacks priority inheritance. Using it for task-to-task mutual exclusion (without `xSemaphoreGiveFromISR`) can starve high-priority control loops. Use `xSemaphoreCreateMutex()` instead.",
        fixLabel: "Switch to Mutex",
        applyFix: (src) => src.replace(/\bxSemaphoreCreateBinary\s*\(\s*\)/, "xSemaphoreCreateMutex()"),
      });
    }
  }

  // 9. Cortex-M7 / STM32 / Teensy 4.1 DMA Cache Coherency guard
  if ((isStm32 || isTeensy) && /\bHAL_(?:ADC|UART|SPI|I2C)_(?:Start|Receive|Transmit)_DMA\s*\(/.test(code)) {
    if (!/\b(?:SCB_InvalidateDCache|SCB_CleanDCache|DMAMEM|__attribute__\s*\(\s*\(\s*section)/i.test(code)) {
      const dmaMatch = code.match(/\bHAL_(?:ADC|UART|SPI|I2C)_(?:Start|Receive|Transmit)_DMA\s*\(/);
      const dmaLine = dmaMatch ? code.slice(0, dmaMatch.index || 0).split(/\r?\n/).length : 1;
      issues.push({
        id: "dma-cache-coherency",
        rule: "cortex-m7-dma-cache-coherency",
        severity: "warning",
        line: dmaLine,
        title: "DMA Buffer Without D-Cache Maintenance / Non-Cacheable Region",
        detail: "On Cortex-M7 MCUs (STM32H7, Teensy 4.1), CPU D-Cache can serve stale RAM after DMA writes. Place buffers in `DMAMEM` / non-cacheable MPU SRAM or call `SCB_InvalidateDCache_by_Addr()` before reading.",
      });
    }
  }

  // 10. SimpleFOC unbounded motor.voltage_limit safety guard
  if (/\bBLDCDriver(?:3PWM|6PWM)\b/.test(code) && /\bvoltage_power_supply\s*=\s*(?:1[2-9]|[2-9]\d)/.test(code)) {
    if (!/\bmotor\d*\.voltage_limit\s*=|\bmotor\d*\.current_limit\s*=/.test(code)) {
      const vpsMatch = code.match(/\bvoltage_power_supply\s*=/);
      const vpsLine = vpsMatch ? code.slice(0, vpsMatch.index || 0).split(/\r?\n/).length : 1;
      issues.push({
        id: "foc-no-vlimit",
        rule: "foc-voltage-limit-unbounded",
        severity: "error",
        line: vpsLine,
        title: "SimpleFOC High Supply Voltage Without `motor.voltage_limit`",
        detail: "Driving a low-resistance BLDC motor from >=12V without setting `motor.voltage_limit` or `motor.current_limit` can overheat and burn motor windings or MOSFETs during startup alignment.",
      });
    }
  }

  // 11. FreeRTOS task returning without vTaskDelete(NULL) trap (instant abort/panic on ESP32)
  const taskNames = new Set<string>();
  for (const tm of code.matchAll(/\bxTaskCreate(?:PinnedToCore)?\s*\(\s*([A-Za-z_]\w*)\s*,/g)) {
    taskNames.add(tm[1]);
  }
  for (const taskName of taskNames) {
    const fnStartRe = new RegExp(`\\bvoid\\s+${taskName}\\s*\\([^)]*\\)\\s*\\{`, "m");
    const fnMatch = code.match(fnStartRe);
    if (!fnMatch || fnMatch.index === undefined) continue;
    const openBraceIdx = fnMatch.index + fnMatch[0].length - 1;
    let depth = 0;
    let closeIdx = -1;
    for (let i = openBraceIdx; i < code.length; i++) {
      if (code[i] === "{") depth++;
      else if (code[i] === "}") {
        depth--;
        if (depth === 0) {
          closeIdx = i;
          break;
        }
      }
    }
    if (closeIdx <= openBraceIdx) continue;
    const body = code.slice(openBraceIdx + 1, closeIdx);
    const hasInfiniteLoop = /\bfor\s*\(\s*;\s*;\s*\)|\bwhile\s*\(\s*(?:true|1)\s*\)/.test(body);
    const hasTaskDelete = /\bvTaskDelete\s*\(\s*(?:NULL|nullptr|0)\s*\)/.test(body);
    if (!hasInfiniteLoop && !hasTaskDelete) {
      const fnLine = code.slice(0, fnMatch.index).split(/\r?\n/).length;
      issues.push({
        id: `freertos-task-return-${taskName}`,
        rule: "freertos-task-return-trap",
        severity: "error",
        line: fnLine,
        title: `FreeRTOS Task '${taskName}()' Returns Without vTaskDelete(NULL)`,
        detail: "A FreeRTOS task function must never return to its caller; falling off the closing brace triggers configASSERT / abort() panic. Add an infinite loop or call vTaskDelete(NULL); before returning.",
        fixLabel: "Add vTaskDelete(NULL)",
        safeFix: true,
        applyFix: (src) => {
          const m = src.match(new RegExp(`\\bvoid\\s+${taskName}\\s*\\([^)]*\\)\\s*\\{`, "m"));
          if (!m || m.index === undefined) return src;
          const start = m.index + m[0].length - 1;
          let d = 0;
          for (let i = start; i < src.length; i++) {
            if (src[i] === "{") d++;
            else if (src[i] === "}") {
              d--;
              if (d === 0) {
                return `${src.slice(0, i)}  vTaskDelete(NULL);\n${src.slice(i)}`;
              }
            }
          }
          return src;
        },
      });
    }
  }

  // Check duplicate pin collisions
  pinDefs.forEach((defs, pinNum) => {
    if (defs.length > 1) {
      const names = defs.map((d) => d.name).join(", ");
      issues.push({
        id: `pin-dup-${pinNum}`,
        rule: "pin-collision",
        severity: "error",
        line: defs[defs.length - 1].line,
        title: `Pin Collision on GPIO ${pinNum}`,
        detail: `Multiple signals (${names}) are assigned to pin ${pinNum}. Reassign one to prevent electrical contention.`,
      });
    }
  });

  // Mark safe deterministic auto-fixes so Fix All Safe Issues can batch them reliably
  const SAFE_RULES = new Set([
    "unsafe-c-string",
    "freertos-task-return-trap",
    "isr-missing-volatile",
    "isr-missing-iram",
    "i2c-hang-no-timeout",
    "esp32-wifi-no-autoreconnect",
    "blocking-pulsein",
    "avr-sram-string-literal",
    "avr-int16-overflow",
    "avr-pwm-duty-overflow",
    "esp32-freertos-tiny-stack",
    "esp32-wifi-blocking",
    "usb-cdc-serial-hang",
    "usb-cdc-serial-wait-hang",
    "freertos-priority-inversion-binary-sem",
  ]);
  for (const issue of issues) {
    if (issue.safeFix === undefined && issue.applyFix && SAFE_RULES.has(issue.rule)) {
      issue.safeFix = true;
    }
  }

  return issues.sort((a, b) => a.line - b.line);
}

export interface SafeFixAllResult {
  code: string;
  appliedCount: number;
  appliedRules: string[];
}

/**
 * Iteratively applies all safe deterministic Quick Fixes across the active sketch.
 */
export function applyAllSafeLintFixes(code: string, boardId: string, maxPasses = 20): SafeFixAllResult {
  let current = code;
  let appliedCount = 0;
  const appliedRules: string[] = [];

  for (let pass = 0; pass < maxPasses; pass++) {
    const issues = lintEmbeddedCode(current, boardId);
    const fixable = issues.find((i) => i.safeFix && typeof i.applyFix === "function");
    if (!fixable || !fixable.applyFix) break;
    const next = fixable.applyFix(current);
    if (next === current) break;
    current = next;
    appliedCount++;
    appliedRules.push(fixable.rule);
  }

  return { code: current, appliedCount, appliedRules };
}

export interface DetectedSketchLibrary {
  header: string;
  library: string;
}

const HEADER_LIBRARY_MAP: [string, string][] = [
  ["SimpleFOC.h", "Simple FOC"],
  ["ESP32Servo.h", "ESP32Servo"],
  ["AccelStepper.h", "AccelStepper"],
  ["Adafruit_PWMServoDriver.h", "Adafruit PWM Servo Driver Library"],
  ["Adafruit_MPU6050.h", "Adafruit MPU6050"],
  ["Adafruit_BNO08x.h", "Adafruit BNO08x"],
  ["Adafruit_BME280.h", "Adafruit BME280 Library"],
  ["Adafruit_INA219.h", "Adafruit INA219"],
  ["Adafruit_SSD1306.h", "Adafruit SSD1306"],
  ["Adafruit_GFX.h", "Adafruit GFX Library"],
  ["MadgwickAHRS.h", "Madgwick"],
  ["PID_v1.h", "PID"],
  ["BasicLinearAlgebra.h", "BasicLinearAlgebra"],
  ["VL53L0X.h", "VL53L0X"],
  ["AS5600.h", "AS5600"],
  ["NewPing.h", "NewPing"],
  ["CAN.h", "CAN"],
  ["mcp2515.h", "autowp-mcp2515"],
  ["RF24.h", "RF24"],
  ["PacketSerial.h", "PacketSerial"],
  ["ArduinoJson.h", "ArduinoJson"],
  ["FastLED.h", "FastLED"],
  ["DHT.h", "DHT sensor library"],
];

export function detectSketchLibraries(code: string): DetectedSketchLibrary[] {
  const out: DetectedSketchLibrary[] = [];
  const seen = new Set<string>();
  const re = /^\s*#\s*include\s*[<"]([^>"]+)[>"]/gm;
  let m: RegExpExecArray | null;
  while ((m = re.exec(code)) !== null) {
    const hdr = m[1].trim();
    const match = HEADER_LIBRARY_MAP.find(([h]) => h.toLowerCase() === hdr.toLowerCase());
    if (match && !seen.has(match[1])) {
      seen.add(match[1]);
      out.push({ header: match[0], library: match[1] });
    }
  }
  return out;
}

export interface DiffLine {
  kind: "ctx" | "add" | "del";
  text: string;
}

export interface CodeDiffSummary {
  added: number;
  removed: number;
  lines: DiffLine[];
}

/**
 * Lightweight Myers/LCS-based line diff for AI Agent sketch patch previews.
 * Falls back gracefully on very large files (>600 lines) to prefix/suffix diffing.
 */
export function computeLineDiff(oldCode: string, newCode: string, maxPreviewLines = 48): CodeDiffSummary {
  const a = oldCode.replace(/\r\n/g, "\n").split("\n");
  const b = newCode.replace(/\r\n/g, "\n").split("\n");

  // Trim common prefix and suffix
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length - 1;
  let endB = b.length - 1;
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--;
    endB--;
  }

  const midA = a.slice(start, endA + 1);
  const midB = b.slice(start, endB + 1);
  const raw: DiffLine[] = [];

  if (start > 0) {
    raw.push({ kind: "ctx", text: a[start - 1] });
  }

  if (midA.length * midB.length <= 80_000) {
    const n = midA.length;
    const m = midB.length;
    const dp: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        raw.push({ kind: "ctx", text: midA[i] });
        i++;
        j++;
      } else if (j < m && (i === n || dp[i][j + 1] >= dp[i + 1][j])) {
        raw.push({ kind: "add", text: midB[j] });
        j++;
      } else {
        raw.push({ kind: "del", text: midA[i] });
        i++;
      }
    }
  } else {
    for (const line of midA) raw.push({ kind: "del", text: line });
    for (const line of midB) raw.push({ kind: "add", text: line });
  }

  if (endA + 1 < a.length) {
    raw.push({ kind: "ctx", text: a[endA + 1] });
  }

  let added = 0;
  let removed = 0;
  for (const l of raw) {
    if (l.kind === "add") added++;
    else if (l.kind === "del") removed++;
  }

  // Keep only changed lines and 1-line context around changes for compact UI preview
  const compact: DiffLine[] = [];
  for (let idx = 0; idx < raw.length; idx++) {
    const cur = raw[idx];
    const nearChange =
      cur.kind !== "ctx" ||
      (idx > 0 && raw[idx - 1].kind !== "ctx") ||
      (idx + 1 < raw.length && raw[idx + 1].kind !== "ctx");
    if (nearChange) {
      compact.push(cur);
      if (compact.length >= maxPreviewLines) break;
    }
  }

  return { added, removed, lines: compact };
}
