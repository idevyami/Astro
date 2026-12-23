/*
 * ASTRO — Minimal Arduino / ESP32 / Teensy Telemetry & Live PID Tuner Sketch
 *
 * Works immediately with:
 *   astro --serial COM3 --baud 921600 --open
 *
 * Supports bidirectional parameter tuning from the ASTRO Studio sliders:
 *   SET kp 22.5
 *   SET ki 4.0
 *   SET kd 3.2
 *   SET setpoint 45.0
 */

#include <Arduino.h>

float kp = 18.0f;
float ki = 3.5f;
float kd = 2.8f;
float setpoint = 30.0f;

float measured = 0.0f;
float velocity = 0.0f;
float integral = 0.0f;
float prevError = 0.0f;

String rxLine;

void handleCommand(const String& line) {
  if (!line.startsWith("SET ")) return;
  int firstSpace = line.indexOf(' ', 4);
  if (firstSpace < 0) return;
  String name = line.substring(4, firstSpace);
  float val = line.substring(firstSpace + 1).toFloat();

  if (name == "kp") kp = val;
  else if (name == "ki") ki = val;
  else if (name == "kd") kd = val;
  else if (name == "setpoint") setpoint = val;
}

void setup() {
  Serial.begin(921600);
}

void loop() {
  static uint32_t lastUs = micros();
  uint32_t nowUs = micros();

  // Receive live parameter updates from ASTRO Studio
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      handleCommand(rxLine);
      rxLine = "";
    } else if (c != '\r') {
      rxLine += c;
    }
  }

  // 1 kHz control & telemetry tick
  if (nowUs - lastUs >= 1000) {
    float dt = (nowUs - lastUs) * 1e-6f;
    lastUs = nowUs;

    float err = setpoint - measured;
    integral = constrain(integral + err * dt, -100.0f, 100.0f);
    float deriv = (err - prevError) / dt;
    prevError = err;

    float control = constrain(kp * err + ki * integral + kd * deriv, -100.0f, 100.0f);

    // Replace with real encoder / IMU sensor read on your hardware
    velocity += (control * 25.0f - 4.0f * velocity) * dt;
    measured += velocity * dt;

    // Plain CSV fallback stream (ASTRO parses this automatically)
    Serial.print(setpoint, 3); Serial.print(',');
    Serial.print(measured, 3); Serial.print(',');
    Serial.print(control, 3);  Serial.print(',');
    Serial.println(velocity * 0.1f, 3);
  }
}
