use crate::protocol::TelemetryFrame;
use std::collections::VecDeque;

/// Bounded telemetry ring buffer with optional session recording and CSV export.
pub struct TelemetryStore {
    ring: VecDeque<TelemetryFrame>,
    capacity: usize,
    recording: bool,
    recorded: Vec<TelemetryFrame>,
    max_record_frames: usize,
    pub total_frames: u64,
    pub crc_errors: u64,
    pub dropped_frames: u64,
}

impl TelemetryStore {
    pub fn new(ring_capacity: usize, max_record_frames: usize) -> Self {
        let cap = ring_capacity.max(1);
        Self {
            ring: VecDeque::with_capacity(cap),
            capacity: cap,
            recording: false,
            recorded: Vec::new(),
            max_record_frames,
            total_frames: 0,
            crc_errors: 0,
            dropped_frames: 0,
        }
    }

    pub fn record_dropped(&mut self, count: u64) {
        self.dropped_frames = self.dropped_frames.saturating_add(count);
    }

    pub fn push(&mut self, frame: TelemetryFrame) {
        self.total_frames += 1;
        if self.recording {
            if self.recorded.len() < self.max_record_frames {
                self.recorded.push(frame.clone());
            } else {
                self.dropped_frames = self.dropped_frames.saturating_add(1);
            }
        }
        if self.ring.len() == self.capacity {
            self.ring.pop_front();
        }
        self.ring.push_back(frame);
    }

    pub fn start_recording(&mut self) {
        self.recorded.clear();
        self.recording = true;
    }

    pub fn stop_recording(&mut self) -> usize {
        self.recording = false;
        self.recorded.len()
    }

    pub fn is_recording(&self) -> bool {
        self.recording
    }

    pub fn recorded_count(&self) -> usize {
        self.recorded.len()
    }

    pub fn ring_len(&self) -> usize {
        self.ring.len()
    }

    /// Exports recorded frames (or the current ring buffer if no recording was made) to CSV.
    pub fn export_csv(&self, channel_names: &[String]) -> String {
        let source: Vec<&TelemetryFrame> = if !self.recorded.is_empty() {
            self.recorded.iter().collect()
        } else {
            self.ring.iter().collect()
        };

        let ch_count = source
            .first()
            .map(|f| f.channels.len())
            .unwrap_or(channel_names.len());
        let has_quat = source.first().and_then(|f| f.quaternion).is_some();

        let mut csv = String::with_capacity(source.len() * 64 + 128);
        csv.push_str("timestamp_us");
        for i in 0..ch_count {
            if let Some(name) = channel_names.get(i) {
                csv.push(',');
                push_csv_field(&mut csv, name);
            } else {
                csv.push_str(&format!(",ch{}", i));
            }
        }
        if has_quat {
            csv.push_str(",qw,qx,qy,qz");
        }
        csv.push('\n');

        for f in source {
            csv.push_str(&f.timestamp_us.to_string());
            for i in 0..ch_count {
                let raw = f.channels.get(i).copied().unwrap_or(0.0);
                let v = if raw.is_finite() { raw } else { 0.0 };
                csv.push_str(&format!(",{:.6}", v));
            }
            if has_quat {
                let q = f.quaternion.unwrap_or([1.0, 0.0, 0.0, 0.0]);
                let clean = |v: f32, fallback: f32| if v.is_finite() { v } else { fallback };
                csv.push_str(&format!(
                    ",{:.6},{:.6},{:.6},{:.6}",
                    clean(q[0], 1.0),
                    clean(q[1], 0.0),
                    clean(q[2], 0.0),
                    clean(q[3], 0.0)
                ));
            }
            csv.push('\n');
        }
        csv
    }
}

fn push_csv_field(out: &mut String, field: &str) {
    if field.contains([',', '"', '\n', '\r']) {
        out.push('"');
        for ch in field.chars() {
            if ch == '"' {
                out.push_str("\"\"");
            } else if ch != '\r' && ch != '\n' {
                out.push(ch);
            }
        }
        out.push('"');
    } else {
        out.push_str(field);
    }
}
