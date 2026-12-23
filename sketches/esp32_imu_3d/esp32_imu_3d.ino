/*
 * ASTRO Robotics Template — ESP32 MPU6050 / BNO085 IMU 3D Attitude Streamer
 *
 * I2C Wiring (ESP32 DevKit v1):
 *   SDA -> GPIO 21
 *   SCL -> GPIO 22
 *   VCC -> 3.3V
 *   GND -> GND
 */

#include <Arduino.h>
#include <Wire.h>

constexpr int I2C_SDA = 21;
constexpr int I2C_SCL = 22;

float rollDeg = 0.0f;
float pitchDeg = 0.0f;
float yawDeg = 0.0f;

void setup() {
  Serial.begin(921600);
  Wire.begin(I2C_SDA, I2C_SCL, 400000);
  Serial.println("# ASTRO ESP32 IMU 3D Streamer Initialized");
}

void loop() {
  static uint32_t lastMs = millis();
  if (millis() - lastMs >= 5) { // 200 Hz IMU loop
    float t = millis() * 0.001f;
    lastMs = millis();

    // Replace with real IMU sensor fusion (Madgwick / Mahony filter)
    rollDeg  = 25.0f * sinf(t * 1.4f);
    pitchDeg = 15.0f * cosf(t * 0.9f);
    yawDeg   = fmodf(t * 20.0f, 360.0f);

    Serial.print(rollDeg, 2);  Serial.print(',');
    Serial.print(pitchDeg, 2); Serial.print(',');
    Serial.println(yawDeg, 2);
  }
}
