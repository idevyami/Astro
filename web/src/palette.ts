import { escapeHtml } from "./net_utils";

const MAX_VISIBLE_PALETTE_ITEMS = 14;

export interface PaletteItem {
  id: string;
  title: string;
  category: "ACTION" | "VIEW" | "SNIPPET" | "FILE";
  shortcut?: string;
  run: () => void;
}

export const ROBOTICS_SNIPPETS: Record<string, string> = {
  "Non-Blocking millis() Timer": `// 49.7-day rollover-safe non-blocking periodic timer
static uint32_t lastTaskMs = 0;
constexpr uint32_t TASK_PERIOD_MS = 100UL;
if ((uint32_t)(millis() - lastTaskMs) >= TASK_PERIOD_MS) {
  lastTaskMs = millis();
  // Periodic work here
}
`,
  "ESP32 TWAI / CAN 2.0A Frame TX": `// ESP32 TWAI (CAN 2.0A) Frame TX with automatic Bus-Off recovery
#include <driver/twai.h>

void sendCanFrame(uint32_t id, const uint8_t* payload, uint8_t dlc) {
  twai_message_t msg = {};
  msg.identifier = id;
  msg.data_length_code = min<uint8_t>(dlc, 8);
  memcpy(msg.data, payload, msg.data_length_code);
  if (twai_transmit(&msg, pdMS_TO_TICKS(5)) == ESP_ERR_INVALID_STATE) {
    twai_initiate_recovery();
  }
}
`,
  "ESP32 LEDC PWM Motor Setup": `// ESP32 Hardware LEDC PWM (20 kHz, 10-bit resolution)
constexpr int MOTOR_PWM_PIN = 25;
constexpr int PWM_FREQ_HZ   = 20000;
constexpr int PWM_RES_BITS  = 10;

void setupMotorPwm() {
  ledcAttach(MOTOR_PWM_PIN, PWM_FREQ_HZ, PWM_RES_BITS);
  ledcWrite(MOTOR_PWM_PIN, 0);
}
`,
  "I2C Bus Device Scanner": `// I2C Bus Scanner (MPU6050=0x68, BNO085=0x4A, OLED=0x3C)
void scanI2C() {
  Serial.println("# Scanning I2C bus...");
  for (uint8_t addr = 1; addr < 127; addr++) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) {
      Serial.print("# Found I2C device at 0x");
      Serial.println(addr, HEX);
    }
  }
}
`,
  "Quadrature Encoder ISR": `// High-speed Quadrature Encoder Interrupt (ESP32 / Arduino)
volatile int32_t encoderTicks = 0;
constexpr int ENC_A = 32;
constexpr int ENC_B = 33;

void IRAM_ATTR onEncoderA() {
  encoderTicks += digitalRead(ENC_B) ? -1 : 1;
}
`,
  "ASTRO Key:Value Telemetry Line": `// Auto-detected by ASTRO Oscilloscope & FFT
Serial.print("target:");   Serial.print(setpoint, 3);
Serial.print(",measured:"); Serial.print(measured, 3);
Serial.print(",pwm:");     Serial.println(control, 2);
`,
  "ESP32 FreeRTOS 1kHz Control Task": `// Deterministic 1 kHz FreeRTOS control loop pinned to Core 1
void controlTask(void* pv) {
  TickType_t lastWake = xTaskGetTickCount();
  for (;;) {
    // Read IMU / Encoder + compute PID here
    vTaskDelayUntil(&lastWake, pdMS_TO_TICKS(1));
  }
}
// In setup(): xTaskCreatePinnedToCore(controlTask, "ctrl", 4096, nullptr, 3, nullptr, 1);
`,
  "PT1-Filtered PID Step": `// Derivative-on-measurement PID with PT1 low-pass filter & anti-windup
float computePid(float sp, float meas, float dt, float kp, float ki, float kd) {
  static float integ = 0.0f, prevMeas = 0.0f, dFilt = 0.0f;
  if (dt <= 1e-5f) return 0.0f;
  float err = sp - meas;
  integ = constrain(integ + err * dt, -50.0f, 50.0f);
  float dRaw = -(meas - prevMeas) / dt;
  prevMeas = meas;
  dFilt += 0.15f * (dRaw - dFilt); // PT1 filter
  return kp * err + ki * integ + kd * dFilt;
}
`,
  "ESP32 24/7 Greenhouse Failsafe (NVS + WDT + Non-Blocking WiFi)": `// Field-Hardened ESP32 24/7 Scheduler: survives Wi-Fi outages, brownouts & WDT resets
#include <WiFi.h>
#include <Preferences.h>
#include <esp_task_wdt.h>
#include <time.h>

Preferences prefs;
RTC_DATA_ATTR uint32_t rtcBootCount = 0;
RTC_DATA_ATTR int64_t  rtcNextRunEpoch = 0; // Survives soft/WDT/deep-sleep resets!

constexpr uint32_t CHECK_INTERVAL_SEC = 3600; // 1 hour — never drifts across resets
uint32_t wifiRetryDelayMs = 2000;
uint32_t lastWifiAttemptMs = 0;

void setupFieldFailsafe(const char* ssid, const char* pass) {
  rtcBootCount++;
  esp_task_wdt_config_t wdtCfg = { .timeout_ms = 15000, .idle_core_mask = 0, .trigger_panic = true };
  esp_task_wdt_reconfigure(&wdtCfg);
  esp_task_wdt_add(NULL);

  prefs.begin("astro_field", false);
  if (rtcNextRunEpoch == 0) {
    rtcNextRunEpoch = prefs.getLong64("next_run", 0); // Restore across full power loss
  }

  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.setSleep(false); // Prevent router beacon drops on plugged-in boards
  WiFi.begin(ssid, pass);
  configTime(0, 0, "pool.ntp.org", "time.nist.gov");
}

void serviceFieldLoop() {
  esp_task_wdt_reset(); // Feed hardware watchdog

  // Non-blocking Wi-Fi reconnect with exponential backoff (never blocks relays/sensors!)
  if (WiFi.status() != WL_CONNECTED && (millis() - lastWifiAttemptMs) >= wifiRetryDelayMs) {
    lastWifiAttemptMs = millis();
    WiFi.reconnect();
    wifiRetryDelayMs = min<uint32_t>(wifiRetryDelayMs * 2, 60000UL);
  } else if (WiFi.status() == WL_CONNECTED) {
    wifiRetryDelayMs = 2000;
  }

  // Epoch-based schedule (immune to mid-hour reboots & 49.7-day millis() rollover)
  time_t now = time(nullptr);
  if (now > 1700000000 && now >= rtcNextRunEpoch) {
    rtcNextRunEpoch = now + CHECK_INTERVAL_SEC;
    prefs.putLong64("next_run", rtcNextRunEpoch); // Safe: writes only once per hour
    // >>> RUN GREENHOUSE / SENSOR / PUMP CHECK HERE <<<
  }
}
`,
  "I2C Stuck-Bus 9-Clock Recovery (TI SCPA069)": `// Releases a sensor holding SDA LOW after EMI/brownout (I2C Spec 3.1.16)
bool recoverI2cBus(int sdaPin, int sclPin) {
  pinMode(sdaPin, INPUT_PULLUP);
  pinMode(sclPin, OUTPUT);
  digitalWrite(sclPin, HIGH);
  delayMicroseconds(10);
  if (digitalRead(sdaPin) == HIGH) return true; // Bus already healthy

  for (int i = 0; i < 16; i++) {
    digitalWrite(sclPin, LOW);  delayMicroseconds(10);
    digitalWrite(sclPin, HIGH); delayMicroseconds(10);
    if (digitalRead(sdaPin) == HIGH) break;
  }
  // Generate clean STOP condition
  pinMode(sdaPin, OUTPUT);
  digitalWrite(sdaPin, LOW);  delayMicroseconds(10);
  digitalWrite(sclPin, HIGH); delayMicroseconds(10);
  digitalWrite(sdaPin, HIGH); delayMicroseconds(10);
  pinMode(sdaPin, INPUT_PULLUP);
  return digitalRead(sdaPin) == HIGH;
}
`,
  "AVR Watchdog + Rollover-Safe Timer": `// Arduino Uno/Nano/Mega Hardware Watchdog (4s) + 49.7-Day Rollover-Safe Scheduler
#include <avr/wdt.h>
uint32_t lastTaskMs = 0;
constexpr uint32_t TASK_PERIOD_MS = 1000UL;

void setupAvrSafety() {
  wdt_disable();
  delay(200);
  wdt_enable(WDTO_4S);
}

void loopAvrSafety() {
  wdt_reset();
  if ((uint32_t)(millis() - lastTaskMs) >= TASK_PERIOD_MS) {
    lastTaskMs += TASK_PERIOD_MS; // Drift-free & rollover-safe
  }
}
`,
  "Teensy 4.1 CrashReport Boot Diagnostics": `// Prints exact fault address & reason if Teensy 4.1 crashed on previous run
void checkTeensyCrashReport() {
  if (CrashReport) {
    Serial.println("[TEENSY] Previous CrashReport detected:");
    Serial.print(CrashReport);
    CrashReport.clear();
  }
}
`,
  "ESP32 Ultra-Low-Power Deep-Sleep (<20µA)": `// Minimal-drain ESP32 Deep-Sleep with Wi-Fi shutdown, RTC GPIO isolation & persistent boot counter
#include <WiFi.h>
#include <driver/rtc_io.h>

RTC_DATA_ATTR uint32_t sleepBootCount = 0;

void enterUltraLowPowerSleep(uint64_t sleepSeconds) {
  sleepBootCount++;
  WiFi.disconnect(true);
  WiFi.mode(WIFI_OFF);
  rtc_gpio_isolate(GPIO_NUM_12); // Prevent internal pull-up leakage during sleep
  esp_sleep_enable_timer_wakeup(sleepSeconds * 1000000ULL);
  Serial.flush();
  esp_deep_sleep_start();
}
`,
  "ASTRO 1kHz Binary COBS + CRC16 Telemetry Sender": `// Zero-dependency binary telemetry packet encoder (100% compatible with ASTRO Oscilloscope & FFT)
static uint16_t astroCrc16(const uint8_t* data, size_t len) {
  uint16_t crc = 0xFFFF;
  for (size_t i = 0; i < len; i++) {
    crc ^= (uint16_t)data[i] << 8;
    for (int b = 0; b < 8; b++) crc = (crc & 0x8000) ? (uint16_t)((crc << 1) ^ 0x1021) : (uint16_t)(crc << 1);
  }
  return crc;
}

void sendAstroBinaryFrame(const float* ch, uint8_t chCount) {
  if (chCount > 8) chCount = 8;
  uint8_t raw[4 + 8 + 32 + 2];
  raw[0] = 0xA5; raw[1] = 0x01; raw[2] = 0x00; raw[3] = chCount;
  uint64_t ts = (uint64_t)micros();
  memcpy(&raw[4], &ts, 8);
  memcpy(&raw[12], ch, chCount * 4);
  size_t bodyLen = 12 + chCount * 4;
  uint16_t crc = astroCrc16(raw, bodyLen);
  memcpy(&raw[bodyLen], &crc, 2);
  size_t rawLen = bodyLen + 2;

  uint8_t cobs[64];
  size_t codeIdx = 0, outIdx = 1;
  uint8_t code = 1;
  for (size_t i = 0; i < rawLen; i++) {
    if (raw[i] == 0) { cobs[codeIdx] = code; codeIdx = outIdx++; code = 1; }
    else { cobs[outIdx++] = raw[i]; if (++code == 0xFF) { cobs[codeIdx] = code; codeIdx = outIdx++; code = 1; } }
  }
  cobs[codeIdx] = code;
  cobs[outIdx++] = 0x00; // Frame delimiter
  Serial.write(cobs, outIdx);
}
`,
};

export class CommandPalette {
  private overlay: HTMLElement;
  private input: HTMLInputElement;
  private listEl: HTMLElement;
  private items: PaletteItem[] = [];
  private filtered: PaletteItem[] = [];
  private selectedIdx = 0;
  private getItems: () => PaletteItem[];
  private onWindowKeyDown: (e: KeyboardEvent) => void;

  constructor(getItems: () => PaletteItem[]) {
    this.getItems = getItems;

    this.overlay = document.createElement("div");
    this.overlay.className = "palette-overlay hidden";
    this.overlay.innerHTML = `
      <div class="palette-modal">
        <div class="palette-input-wrap">
          <span class="palette-prompt">&gt;</span>
          <input type="text" class="palette-input" placeholder="Type a command, sketch name, or robotics snippet..." />
          <span class="palette-esc">ESC</span>
        </div>
        <div class="palette-list"></div>
      </div>
    `;
    document.body.appendChild(this.overlay);

    this.input = this.overlay.querySelector(".palette-input") as HTMLInputElement;
    this.listEl = this.overlay.querySelector(".palette-list") as HTMLElement;

    this.overlay.addEventListener("click", (e) => {
      if (e.target === this.overlay) this.close();
    });

    this.input.addEventListener("input", () => {
      this.selectedIdx = 0;
      this.render();
    });

    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        this.close();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        const maxIdx = Math.max(0, Math.min(this.filtered.length, MAX_VISIBLE_PALETTE_ITEMS) - 1);
        this.selectedIdx = Math.min(maxIdx, this.selectedIdx + 1);
        this.render();
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this.selectedIdx = Math.max(0, this.selectedIdx - 1);
        this.render();
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = this.filtered[this.selectedIdx];
        if (item) {
          this.close();
          item.run();
        }
      }
    });

    this.onWindowKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (this.overlay.classList.contains("hidden")) this.open();
        else this.close();
      }
    };
    window.addEventListener("keydown", this.onWindowKeyDown);
  }

  public dispose() {
    window.removeEventListener("keydown", this.onWindowKeyDown);
    this.overlay.remove();
  }

  public open() {
    this.items = this.getItems();
    this.input.value = "";
    this.selectedIdx = 0;
    this.overlay.classList.remove("hidden");
    this.render();
    requestAnimationFrame(() => this.input.focus());
  }

  public close() {
    this.overlay.classList.add("hidden");
  }

  private render() {
    const q = this.input.value.trim().toLowerCase();
    this.filtered = q
      ? this.items.filter(
          (i) =>
            i.title.toLowerCase().includes(q) || i.category.toLowerCase().includes(q)
        )
      : this.items;

    this.listEl.innerHTML = "";
    if (this.filtered.length === 0) {
      this.listEl.innerHTML = `<div class="palette-empty">No matching commands or snippets</div>`;
      return;
    }

    this.filtered.slice(0, MAX_VISIBLE_PALETTE_ITEMS).forEach((item, idx) => {
      const btn = document.createElement("button");
      btn.className = `palette-item ${idx === this.selectedIdx ? "selected" : ""}`;
      btn.innerHTML = `
        <span class="palette-cat cat-${escapeHtml(item.category.toLowerCase())}">${escapeHtml(item.category)}</span>
        <span class="palette-title">${escapeHtml(item.title)}</span>
        ${item.shortcut ? `<span class="palette-kbd">${escapeHtml(item.shortcut)}</span>` : ""}
      `;
      btn.addEventListener("click", () => {
        this.close();
        item.run();
      });
      this.listEl.appendChild(btn);
    });
  }
}
