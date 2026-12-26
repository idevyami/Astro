use crate::protocol::TelemetryFrame;
use serde::{Deserialize, Serialize};
use std::f32::consts::PI;

/// Tunable live parameters for the built-in 1kHz BLDC / Attitude PID Simulator.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimulatorParams {
    pub kp: f32,
    pub ki: f32,
    pub kd: f32,
    pub setpoint: f32,
    pub noise_level: f32,
    pub auto_step: bool,
    #[serde(default)]
    pub load_torque: f32,
    #[serde(default)]
    pub encoder_ppr: f32,
    #[serde(default)]
    pub autotune_active: bool,
    #[serde(default)]
    pub autotune_status: String,
}

impl Default for SimulatorParams {
    fn default() -> Self {
        Self {
            kp: 4.5,
            ki: 1.2,
            kd: 0.28,
            setpoint: 35.0,
            noise_level: 0.35,
            auto_step: true,
            load_torque: 0.0,
            encoder_ppr: 0.0,
            autotune_active: false,
            autotune_status: String::new(),
        }
    }
}

/// Result emitted once the Åström–Hägglund relay feedback auto-tuner completes.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AutoTuneResult {
    pub profile: String,
    pub ku: f32,
    pub tu: f32,
    pub kp: f32,
    pub ki: f32,
    pub kd: f32,
    pub amplitude_deg: f32,
}

/// Computes PID gains `(kp, ki, kd)` from Ultimate Gain `ku` and Ultimate Period `tu` (seconds).
/// Supports `"tyreus_luyben"` (damped, low overshoot), `"ziegler_nichols"` (classic fast),
/// and `"pessen_integral"` (aggressive disturbance rejection).
pub fn compute_pid_from_ultimate(ku: f32, tu: f32, profile: &str) -> (f32, f32, f32) {
    let ku = ku.clamp(0.05, 500.0);
    let tu = tu.clamp(0.01, 30.0);
    let (kp, ki, kd) = match profile.trim().to_ascii_lowercase().as_str() {
        "ziegler_nichols" | "zn" | "fast" => {
            let kp = 0.60 * ku;
            let ki = 1.20 * ku / tu;
            let kd = 0.075 * ku * tu;
            (kp, ki, kd)
        }
        "pessen" | "pessen_integral" => {
            let kp = 0.70 * ku;
            let ki = 1.75 * ku / tu;
            let kd = 0.105 * ku * tu;
            (kp, ki, kd)
        }
        _ => {
            // Tyreus-Luyben (default): much less overshoot & gentler control effort on real robotics
            let kp = 0.454 * ku;
            let ti = 2.20 * tu;
            let td = tu / 6.30;
            let ki = kp / ti;
            let kd = kp * td;
            (kp, ki, kd)
        }
    };
    (
        (kp * 100.0).round() / 100.0,
        (ki * 100.0).round() / 100.0,
        (kd * 1000.0).round() / 1000.0,
    )
}

#[derive(Debug, Clone)]
struct RelayAutoTuner {
    profile: String,
    relay_amp: f32,
    hysteresis: f32,
    relay_high: bool,
    target_deg: f32,
    start_time_s: f64,
    last_switch_s: f64,
    half_periods: Vec<f32>,
    peak_highs: Vec<f32>,
    peak_lows: Vec<f32>,
    cur_max: f32,
    cur_min: f32,
}

impl RelayAutoTuner {
    fn new(profile: &str, target_deg: f32, now_s: f64) -> Self {
        let norm = match profile.trim().to_ascii_lowercase().as_str() {
            "ziegler_nichols" | "zn" | "fast" => "ziegler_nichols",
            "pessen" | "pessen_integral" => "pessen_integral",
            _ => "tyreus_luyben",
        };
        Self {
            profile: norm.to_string(),
            relay_amp: 32.0,
            hysteresis: 1.0,
            relay_high: true,
            target_deg,
            start_time_s: now_s,
            last_switch_s: now_s,
            half_periods: Vec::with_capacity(12),
            peak_highs: Vec::with_capacity(8),
            peak_lows: Vec::with_capacity(8),
            cur_max: target_deg,
            cur_min: target_deg,
        }
    }
}

/// Deterministic 1kHz Virtual Firmware Simulator:
/// Models a 2nd-order brushless actuator / attitude axis under PID control
/// with a PT1-filtered derivative-on-measurement term, Åström–Hägglund relay
/// auto-tuner, and realistic motor commutation harmonics (50Hz + 120Hz) for FFT.
pub struct VirtualFirmwareSim {
    pub params: SimulatorParams,
    time_s: f64,
    angle_deg: f32,
    velocity_dps: f32,
    integral: f32,
    prev_measured: f32,
    d_filtered: f32,
    disturbance_torque: f32,
    pitch_deg: f32,
    yaw_deg: f32,
    rng_state: u64,
    autotuner: Option<RelayAutoTuner>,
    pub last_autotune_result: Option<AutoTuneResult>,
}

impl VirtualFirmwareSim {
    pub fn new() -> Self {
        Self {
            params: SimulatorParams::default(),
            time_s: 0.0,
            angle_deg: 0.0,
            velocity_dps: 0.0,
            integral: 0.0,
            prev_measured: 0.0,
            d_filtered: 0.0,
            disturbance_torque: 0.0,
            pitch_deg: 0.0,
            yaw_deg: 0.0,
            rng_state: 0xA570_B01F_1234_5678,
            autotuner: None,
            last_autotune_result: None,
        }
    }

    pub fn reset(&mut self) {
        self.angle_deg = 0.0;
        self.velocity_dps = 0.0;
        self.integral = 0.0;
        self.prev_measured = 0.0;
        self.d_filtered = 0.0;
        self.disturbance_torque = 0.0;
        self.pitch_deg = 0.0;
        self.yaw_deg = 0.0;
        self.autotuner = None;
        self.params.autotune_active = false;
        self.params.autotune_status.clear();
    }

    pub fn start_autotune(&mut self, profile: &str) {
        let target = 0.0;
        self.params.auto_step = false;
        self.params.setpoint = target;
        self.integral = 0.0;
        self.d_filtered = 0.0;
        self.last_autotune_result = None;
        let tuner = RelayAutoTuner::new(profile, target, self.time_s);
        self.params.autotune_active = true;
        self.params.autotune_status =
            format!("Relay test ({}) — measuring oscillation...", tuner.profile);
        self.autotuner = Some(tuner);
    }

    pub fn stop_autotune(&mut self) {
        self.autotuner = None;
        self.params.autotune_active = false;
        self.params.autotune_status = "Auto-tune cancelled".to_string();
    }

    pub fn take_autotune_result(&mut self) -> Option<AutoTuneResult> {
        self.last_autotune_result.take()
    }

    pub fn inject_disturbance(&mut self, magnitude: f32) {
        if !magnitude.is_finite() {
            return;
        }
        self.disturbance_torque =
            (self.disturbance_torque + magnitude.clamp(-800.0, 800.0)).clamp(-1600.0, 1600.0);
    }

    pub fn set_param(&mut self, name: &str, value: f32) {
        if !value.is_finite() {
            return;
        }
        match name {
            "kp" => self.params.kp = value.clamp(0.0, 120.0),
            "ki" => self.params.ki = value.clamp(0.0, 60.0),
            "kd" => self.params.kd = value.clamp(0.0, 30.0),
            "setpoint" => {
                self.params.setpoint = value.clamp(-90.0, 90.0);
                self.params.auto_step = false;
            }
            "noise_level" => self.params.noise_level = value.clamp(0.0, 5.0),
            "auto_step" => self.params.auto_step = value > 0.5,
            "load_torque" => self.params.load_torque = value.clamp(-80.0, 80.0),
            "encoder_ppr" => self.params.encoder_ppr = value.clamp(0.0, 65536.0),
            _ => {}
        }
    }

    #[inline]
    fn next_noise(&mut self) -> f32 {
        // Fast xorshift64* PRNG mapped to [-1.0, 1.0]
        let mut x = self.rng_state;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.rng_state = x;
        let norm = ((x.wrapping_mul(0x2545F4914F6CDD1D) >> 40) as f32) / 16_777_216.0;
        (norm * 2.0) - 1.0
    }

    /// Advance physics by `dt_s` (typically 0.001s = 1kHz) and emit a `TelemetryFrame`.
    /// Channels:
    ///   0: Setpoint (deg)
    ///   1: Measured Angle (deg, with sensor noise & commutation ripple)
    ///   2: Control Output (torque / PWM %)
    ///   3: Angular Velocity (deg/s, scaled /10)
    ///   4: Phase Current (A)
    pub fn step(&mut self, dt_s: f32) -> TelemetryFrame {
        let dt_s = if dt_s.is_finite() && dt_s > 1e-6 {
            dt_s.min(0.1)
        } else {
            0.001
        };
        self.time_s += dt_s as f64;
        let t = self.time_s as f32;

        // Optional periodic step-wave target every 3.5 seconds for instant visual demo
        let target = if let Some(ref tuner) = self.autotuner {
            tuner.target_deg
        } else if self.params.auto_step {
            let phase = (t / 3.5).floor() as i32;
            match phase % 4 {
                0 => 35.0,
                1 => -25.0,
                2 => 45.0,
                _ => 0.0,
            }
        } else {
            self.params.setpoint
        };

        // Sensor measurement with realistic BLDC 50Hz fundamental + 120Hz commutation harmonic + white noise
        let ripple = (2.0 * PI * 50.0 * t).sin() * 0.45 * self.params.noise_level
            + (2.0 * PI * 120.0 * t).sin() * 0.28 * self.params.noise_level;
        let white = self.next_noise() * 0.35 * self.params.noise_level;
        let raw_measured = self.angle_deg + ripple + white;
        // Optional discrete rotary encoder quantization (e.g. 4096 PPR for 12-bit AS5600, 600 PPR optical)
        let measured = if self.params.encoder_ppr >= 12.0 {
            let deg_per_count = 360.0 / self.params.encoder_ppr;
            (raw_measured / deg_per_count).round() * deg_per_count
        } else {
            raw_measured
        };

        let control = if let Some(mut tuner) = self.autotuner.take() {
            // Åström–Hägglund Relay Feedback Auto-Tuner
            if measured > tuner.cur_max {
                tuner.cur_max = measured;
            }
            if measured < tuner.cur_min {
                tuner.cur_min = measured;
            }

            let switched = if tuner.relay_high && measured > tuner.target_deg + tuner.hysteresis {
                tuner.relay_high = false;
                tuner.peak_highs.push(tuner.cur_max);
                tuner.cur_min = measured;
                true
            } else if !tuner.relay_high && measured < tuner.target_deg - tuner.hysteresis {
                tuner.relay_high = true;
                tuner.peak_lows.push(tuner.cur_min);
                tuner.cur_max = measured;
                true
            } else {
                false
            };

            if switched {
                let half_p = (self.time_s - tuner.last_switch_s) as f32;
                tuner.last_switch_s = self.time_s;
                if half_p > 0.02 {
                    tuner.half_periods.push(half_p);
                }
                let done_cycles = tuner.half_periods.len();
                self.params.autotune_status = format!(
                    "Relay test ({}) — cycle {}/7",
                    tuner.profile,
                    done_cycles.min(7)
                );
            }

            let timed_out = (self.time_s - tuner.start_time_s) > 10.0;
            if tuner.half_periods.len() >= 7 || (timed_out && tuner.half_periods.len() >= 3) {
                // Skip initial transient half-cycles for clean steady-state Ku / Tu
                let skip = if tuner.half_periods.len() >= 5 { 2 } else { 1 };
                let steady_hp = &tuner.half_periods[skip..];
                let avg_hp = steady_hp.iter().sum::<f32>() / (steady_hp.len().max(1) as f32);
                let tu = (avg_hp * 2.0).max(0.05);

                let high_skip = usize::from(tuner.peak_highs.len() > 2);
                let low_skip = usize::from(tuner.peak_lows.len() > 2);
                let avg_high = if tuner.peak_highs.len() > high_skip {
                    tuner.peak_highs[high_skip..].iter().sum::<f32>()
                        / ((tuner.peak_highs.len() - high_skip) as f32)
                } else {
                    tuner.target_deg + 5.0
                };
                let avg_low = if tuner.peak_lows.len() > low_skip {
                    tuner.peak_lows[low_skip..].iter().sum::<f32>()
                        / ((tuner.peak_lows.len() - low_skip) as f32)
                } else {
                    tuner.target_deg - 5.0
                };
                let amplitude = ((avg_high - avg_low) * 0.5).max(0.5);
                let ku = (4.0 * tuner.relay_amp) / (PI * amplitude);
                let (kp, ki, kd) = compute_pid_from_ultimate(ku, tu, &tuner.profile);

                self.params.kp = kp.clamp(0.1, 120.0);
                self.params.ki = ki.clamp(0.0, 60.0);
                self.params.kd = kd.clamp(0.0, 30.0);
                self.params.auto_step = true;
                self.params.autotune_active = false;
                self.params.autotune_status = format!(
                    "Done ({}): Ku={:.2}, Tu={:.2}s → Kp={:.2}, Ki={:.2}, Kd={:.3}",
                    tuner.profile, ku, tu, self.params.kp, self.params.ki, self.params.kd
                );
                self.integral = 0.0;
                self.d_filtered = 0.0;
                self.prev_measured = measured;
                self.last_autotune_result = Some(AutoTuneResult {
                    profile: tuner.profile,
                    ku,
                    tu,
                    kp: self.params.kp,
                    ki: self.params.ki,
                    kd: self.params.kd,
                    amplitude_deg: amplitude,
                });
                0.0
            } else if timed_out {
                self.params.autotune_active = false;
                self.params.autotune_status =
                    "Auto-tune timed out (insufficient oscillation)".to_string();
                0.0
            } else {
                let out = if tuner.relay_high {
                    tuner.relay_amp
                } else {
                    -tuner.relay_amp
                };
                self.prev_measured = measured;
                self.autotuner = Some(tuner);
                out
            }
        } else {
            // PID controller with integral anti-windup and PT1-filtered derivative-on-measurement
            let error = target - measured;
            self.integral = (self.integral + error * dt_s).clamp(-80.0, 80.0);

            let raw_d = -(measured - self.prev_measured) / dt_s;
            self.prev_measured = measured;
            let d_cutoff_hz = 22.0;
            let rc = 1.0 / (2.0 * PI * d_cutoff_hz);
            let alpha = dt_s / (rc + dt_s);
            self.d_filtered += alpha * (raw_d - self.d_filtered);

            (self.params.kp * error
                + self.params.ki * self.integral
                + self.params.kd * self.d_filtered)
                .clamp(-100.0, 100.0)
        };

        // 2nd-order plant dynamics (inertia J=0.045, damping b=0.22, optional constant external load torque)
        let inertia = 0.045;
        let damping = 0.22;
        let torque = control * 1.35 + self.disturbance_torque
            - self.params.load_torque
            - damping * self.velocity_dps;
        let accel = torque / inertia;

        self.velocity_dps = (self.velocity_dps + accel * dt_s).clamp(-1200.0, 1200.0);
        self.angle_deg = (self.angle_deg + self.velocity_dps * dt_s).clamp(-175.0, 175.0);

        // Exponentially decay external disturbance impulse
        self.disturbance_torque *= (-14.0 * dt_s).exp();

        // Coupled secondary axes for rich 3D quaternion visualization
        self.pitch_deg = 12.0 * (t * 0.7).sin() + 0.12 * self.angle_deg;
        self.yaw_deg = (self.yaw_deg + 14.0 * dt_s) % 360.0;

        let current_a =
            (control.abs() * 0.18 + 0.35 + (2.0 * PI * 120.0 * t).sin().abs() * 0.15).min(24.0);

        let quat = euler_deg_to_quat(self.angle_deg, self.pitch_deg, self.yaw_deg);

        TelemetryFrame {
            timestamp_us: (self.time_s * 1_000_000.0) as u64,
            channels: vec![
                target,
                measured,
                control,
                self.velocity_dps * 0.1,
                current_a,
            ],
            quaternion: Some(quat),
        }
    }
}

impl Default for VirtualFirmwareSim {
    fn default() -> Self {
        Self::new()
    }
}

/// Convert intrinsic ZYX Euler angles (roll, pitch, yaw in degrees) to unit quaternion `[w, x, y, z]`.
pub fn euler_deg_to_quat(roll_deg: f32, pitch_deg: f32, yaw_deg: f32) -> [f32; 4] {
    let r = roll_deg.to_radians() * 0.5;
    let p = pitch_deg.to_radians() * 0.5;
    let y = yaw_deg.to_radians() * 0.5;

    let (sr, cr) = r.sin_cos();
    let (sp, cp) = p.sin_cos();
    let (sy, cy) = y.sin_cos();

    let w = cr * cp * cy + sr * sp * sy;
    let x = sr * cp * cy - cr * sp * sy;
    let yq = cr * sp * cy + sr * cp * sy;
    let z = cr * cp * sy - sr * sp * cy;
    [w, x, yq, z]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn load_torque_creates_steady_state_error_without_integral_and_is_rejected_with_ki() {
        let mut sim_pd = VirtualFirmwareSim::new();
        sim_pd.set_param("auto_step", 0.0);
        sim_pd.set_param("setpoint", 30.0);
        sim_pd.set_param("noise_level", 0.0);
        sim_pd.set_param("kp", 4.0);
        sim_pd.set_param("ki", 0.0);
        sim_pd.set_param("kd", 0.3);
        sim_pd.set_param("load_torque", 27.0);

        let mut last_pd = 0.0;
        for _ in 0..3000 {
            last_pd = sim_pd.step(0.001).channels[1];
        }
        // With Ki=0, steady-state error should be load_torque / (1.35 * Kp) = 27 / 5.4 = 5.0 deg -> ~25 deg
        assert!(
            last_pd < 26.5 && last_pd > 23.5,
            "expected ~25 deg droop, got {last_pd}"
        );

        let mut sim_pid = VirtualFirmwareSim::new();
        sim_pid.set_param("auto_step", 0.0);
        sim_pid.set_param("setpoint", 30.0);
        sim_pid.set_param("noise_level", 0.0);
        sim_pid.set_param("kp", 4.0);
        sim_pid.set_param("ki", 6.0);
        sim_pid.set_param("kd", 0.3);
        sim_pid.set_param("load_torque", 27.0);

        let mut last_pid = 0.0;
        for _ in 0..5000 {
            last_pid = sim_pid.step(0.001).channels[1];
        }
        assert!(
            (last_pid - 30.0).abs() < 0.3,
            "expected integral action to reject load torque, got {last_pid}"
        );
    }

    #[test]
    fn encoder_ppr_quantizes_measured_angle_to_exact_steps() {
        let mut sim = VirtualFirmwareSim::new();
        sim.set_param("auto_step", 0.0);
        sim.set_param("setpoint", 35.0);
        sim.set_param("noise_level", 0.0);
        sim.set_param("encoder_ppr", 360.0); // 1.0 deg per count

        for _ in 0..200 {
            let measured = sim.step(0.001).channels[1];
            assert!(
                (measured - measured.round()).abs() < 1e-4,
                "measured {measured} not quantized to 1.0 deg"
            );
        }
    }
}
