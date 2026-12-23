"""Minimal Python UDP telemetry sender for ASTRO (COBS + CRC16-CCITT).

Run ASTRO first:
    astro --udp 0.0.0.0:9000 --open

Then run this script:
    python examples/python_udp_sender.py
"""

import math
import socket
import struct
import time

HOST = "127.0.0.1"
PORT = 9000
FRAME_MAGIC = 0xA5
MSG_TELEMETRY = 0x01


def crc16_ccitt(data: bytes) -> int:
    crc = 0xFFFF
    for b in data:
        crc ^= b << 8
        for _ in range(8):
            crc = ((crc << 1) ^ 0x1021) & 0xFFFF if (crc & 0x8000) else (crc << 1) & 0xFFFF
    return crc


def cobs_encode(data: bytes) -> bytes:
    out = bytearray([0])
    code_idx = 0
    code = 1
    for b in data:
        if b == 0:
            out[code_idx] = code
            code_idx = len(out)
            out.append(0)
            code = 1
        else:
            out.append(b)
            code += 1
            if code == 0xFF:
                out[code_idx] = code
                code_idx = len(out)
                out.append(0)
                code = 1
    out[code_idx] = code
    return bytes(out) + b"\x00"


def main() -> None:
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    t0 = time.perf_counter()
    print(f"Streaming 500Hz COBS telemetry to {HOST}:{PORT} (Ctrl+C to stop)")

    while True:
        t = time.perf_counter() - t0
        ts_us = int(t * 1_000_000)

        setpoint = 30.0 if int(t / 2.0) % 2 == 0 else -30.0
        measured = setpoint + 2.5 * math.sin(2 * math.pi * 45.0 * t)
        control = (setpoint - measured) * 1.5
        vel = 12.0 * math.cos(2 * math.pi * 1.2 * t)
        curr = abs(control) * 0.15 + 0.4

        roll = math.radians(measured) * 0.5
        quat = (math.cos(roll), math.sin(roll), 0.0, 0.0)

        body = struct.pack(
            "<BBBBQ5f4f",
            FRAME_MAGIC,
            MSG_TELEMETRY,
            0x01,  # has quaternion
            5,
            ts_us,
            setpoint,
            measured,
            control,
            vel,
            curr,
            *quat,
        )
        crc = crc16_ccitt(body)
        pkt = cobs_encode(body + struct.pack("<H", crc))
        sock.sendto(pkt, (HOST, PORT))
        time.sleep(0.002)


if __name__ == "__main__":
    main()
