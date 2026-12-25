// Matches windows-host/protocol.go (13-byte big-endian binary header).
export const PROTOCOL_VERSION = 0x01;
export const HEADER_SIZE = 13;

export const MSG_CONFIG = 0x01;
export const MSG_JPEG = 0x02;
export const MSG_H264_IDR = 0x03; // Reserved for future H.264 keyframe support
export const MSG_H264_P = 0x04;   // Reserved for future H.264 inter-frame support
export const MSG_REQUEST_KEYFRAME = 0x05;
export const MSG_PING = 0x06;
export const MSG_PONG = 0x07;

export interface StreamConfig {
  codec: string;
  width: number;
  height: number;
  srcWidth: number;
  srcHeight: number;
  targetFps: number;
  quality: number;
  version: number;
}

export interface DecodedPacket {
  version: number;
  msgType: number;
  flags: number;
  sequence: number;
  payload: Uint8Array;
}

export function decodePacket(buffer: ArrayBuffer): DecodedPacket | null {
  if (buffer.byteLength < HEADER_SIZE) {
    return null;
  }
  const view = new DataView(buffer);
  const version = view.getUint8(0);
  if (version !== PROTOCOL_VERSION) {
    return null;
  }
  const msgType = view.getUint8(1);
  const flags = view.getUint8(2);
  const sequence = view.getUint32(3, false);
  const payloadLength = view.getUint32(7, false);

  if (buffer.byteLength < HEADER_SIZE + payloadLength) {
    return null;
  }
  const payload = new Uint8Array(buffer, HEADER_SIZE, payloadLength);
  return { version, msgType, flags, sequence, payload };
}

export function encodeControlPacket(msgType: number, sequence = 0): Uint8Array {
  const pkt = new Uint8Array(HEADER_SIZE);
  const view = new DataView(pkt.buffer);
  view.setUint8(0, PROTOCOL_VERSION);
  view.setUint8(1, msgType);
  view.setUint8(2, 0);
  view.setUint32(3, sequence, false);
  view.setUint32(7, 0, false);
  view.setUint16(11, 0, false);
  return pkt;
}

export function decodeJsonPayload<T>(payload: Uint8Array): T | null {
  try {
    let str = '';
    for (let i = 0; i < payload.length; i++) {
      str += String.fromCharCode(payload[i]);
    }
    return JSON.parse(str) as T;
  } catch {
    return null;
  }
}

const BASE64_CHARS =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export function bytesToBase64(bytes: Uint8Array): string {
  const len = bytes.length;
  let result = '';
  let i = 0;
  while (i < len) {
    const a = bytes[i++];
    const hasB = i < len;
    const b = hasB ? bytes[i++] : 0;
    const hasC = i < len;
    const c = hasC ? bytes[i++] : 0;

    const triplet = (a << 16) | (b << 8) | c;
    result +=
      BASE64_CHARS[(triplet >> 18) & 63] +
      BASE64_CHARS[(triplet >> 12) & 63] +
      (hasB ? BASE64_CHARS[(triplet >> 6) & 63] : '=') +
      (hasC ? BASE64_CHARS[triplet & 63] : '=');
  }
  return result;
}
