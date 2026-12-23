export interface TelemetryBatch {
  count: number;
  channelCount: number;
  hasQuat: boolean;
  timestamps: Float64Array;
  channels: Float32Array[];
  lastQuat: [number, number, number, number] | null;
}

export const MAX_WS_CHANNELS = 8;

/**
 * Decodes a binary WebSocket batch produced by Rust `pack_ws_batch`.
 * Header: [COUNT:u16][CH_COUNT:u8][HAS_QUAT:u8]
 * Record: [TS_US:f64][CH_0..N:f32][QUAT?:f32*4]
 */
export function decodeWsBatch(buffer: ArrayBuffer): TelemetryBatch | null {
  if (buffer.byteLength < 4) return null;
  const view = new DataView(buffer);
  const count = view.getUint16(0, true);
  const channelCount = view.getUint8(2);
  const quatFlag = view.getUint8(3);

  if (count === 0 || channelCount === 0 || channelCount > MAX_WS_CHANNELS) return null;
  if (quatFlag !== 0 && quatFlag !== 1) return null;
  const hasQuat = quatFlag === 1;

  const recordSize = 8 + channelCount * 4 + (hasQuat ? 16 : 0);
  const expectedBytes = 4 + count * recordSize;
  if (buffer.byteLength < expectedBytes) return null;

  const timestamps = new Float64Array(count);
  const channels: Float32Array[] = Array.from(
    { length: channelCount },
    () => new Float32Array(count)
  );

  let offset = 4;
  let lastQuat: [number, number, number, number] | null = null;

  for (let i = 0; i < count; i++) {
    timestamps[i] = view.getFloat64(offset, true);
    offset += 8;
    for (let c = 0; c < channelCount; c++) {
      channels[c][i] = view.getFloat32(offset, true);
      offset += 4;
    }
    if (hasQuat) {
      const qw = view.getFloat32(offset, true);
      const qx = view.getFloat32(offset + 4, true);
      const qy = view.getFloat32(offset + 8, true);
      const qz = view.getFloat32(offset + 12, true);
      offset += 16;
      if (
        i === count - 1 &&
        Number.isFinite(qw) &&
        Number.isFinite(qx) &&
        Number.isFinite(qy) &&
        Number.isFinite(qz)
      ) {
        lastQuat = [qw, qx, qy, qz];
      }
    }
  }

  return { count, channelCount, hasQuat, timestamps, channels, lastQuat };
}
