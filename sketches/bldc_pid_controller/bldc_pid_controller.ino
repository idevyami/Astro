/*
 * ASTRO Robotics Template — 1kHz BLDC Motor PID Controller (ESP32 / Arduino)
 *
 * Streams live telemetry directly to ASTRO Oscilloscope & FFT, and accepts
 * live parameter tuning from the PID Tuner sliders without reflashing:
 *   SET kp 4.5
 *   SET ki 1.2
 *   SET kd 0.28
 *   SET setpoint 45.0
 */

#include <Arduino.h>

// Hardware pin mapping (ESP32 DevKit v1)
constexpr int PIN_PWM_A    = 25;
constexpr int PIN_PWM_B    = 26;
constexpr int PIN_ENC_A    = 32;
constexpr int PIN_ENC_B    = 33;

// Live-tunable PID gains
float kp = 4.50f;
float ki = 1.20f;
float kd = 0.28f;
float setpointDeg = 35.0f;

// Controller state
float measuredDeg = 0.0f;
float prevMeasured = 0.0f;
float integral = 0.0f;
float dFiltered = 0.0f;
String rxBuffer;

void parseAstroCommand(const String& line) {
  if (!line.startsWith("SET ")) return;
  int sep = line.indexOf(' ', 4);
  if (sep < 0) return;

  String key = line.substring(4, sep);
  float val = line.substring(sep + 1).toFloat();

  if (key == "kp") kp = val;
  else if (key == "ki") ki = val;
  else if (key == "kd") kd = val;
  else if (key == "setpoint") setpointDeg = val;
}

void setup() {
  Serial.begin(921600);
  pinMode(PIN_PWM_A, OUTPUT);
  pinMode(PIN_PWM_B, OUTPUT);
  pinMode(PIN_ENC_A, INPUT_PULLUP);
  pinMode(PIN_ENC_B, INPUT_PULLUP);
  Serial.println("# ASTRO BLDC PID Controller Ready");
}

void loop() {
  static uint32_t lastUs = micros();
  uint32_t nowUs = micros();

  // Receive live tuning commands from ASTRO IDE
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      parseAstroCommand(rxBuffer);
      rxBuffer = "";
    } else if (c != '\r') {
      rxBuffer += c;
    }
  }

  // 1 kHz deterministic control loop
  if (nowUs - lastUs >= 1000) {
    float dt = (nowUs - lastUs) * 1e-6f;
    lastUs = nowUs;

    float err = setpointDeg - measuredDeg;
    integral = constrain(integral + err * dt, -80.0f, 80.0f);

    // PT1 low-pass filtered derivative-on-measurement (22 Hz cutoff)
    float rawD = -(measuredDeg - prevMeasured) / dt;
    prevMeasured = measuredDeg;
    float alpha = dt / ((1.0f / (2.0f * PI * 22.0f)) + dt);
    dFiltered += alpha * (rawD - dFiltered);

    float control = constrain(kp * err + ki * integral + kd * dFiltered, -100.0f, 100.0f);

    // Replace with your real encoder read & ESC/H-bridge PWM write
    static float vel = 0.0f;
    vel += (control * 28.0f - 4.8f * vel) * dt;
    measuredDeg += vel * dt;

    // Stream CSV telemetry (auto-decoded by ASTRO)
    Serial.print(setpointDeg, 3); Serial.print(',');
    Serial.print(measuredDeg, 3); Serial.print(',');
    Serial.print(control, 3);     Serial.print(',');
    Serial.println(vel * 0.1f, 3);
  }
}
