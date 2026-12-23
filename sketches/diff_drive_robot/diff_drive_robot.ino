/*
 * ASTRO Robotics Template — 2-Wheel Differential Drive Kinematics (Arduino / ESP32)
 */

#include <Arduino.h>

constexpr float WHEEL_RADIUS_M = 0.0325f;
constexpr float WHEEL_BASE_M   = 0.180f;

float targetLinearMps  = 0.45f;
float targetAngularRps = 0.0f;

void setup() {
  Serial.begin(115200);
  Serial.println("# ASTRO Differential Drive Controller Ready");
}

void loop() {
  float vLeft  = (targetLinearMps - (targetAngularRps * WHEEL_BASE_M * 0.5f)) / WHEEL_RADIUS_M;
  float vRight = (targetLinearMps + (targetAngularRps * WHEEL_BASE_M * 0.5f)) / WHEEL_RADIUS_M;

  Serial.print(targetLinearMps, 3); Serial.print(',');
  Serial.print(vLeft, 3);           Serial.print(',');
  Serial.println(vRight, 3);
  delay(20);
}
