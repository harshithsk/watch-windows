import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Image,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  MSG_CONFIG,
  MSG_H264_IDR,
  MSG_H264_P,
  MSG_JPEG,
  MSG_REQUEST_KEYFRAME,
  StreamConfig,
  bytesToBase64,
  decodeJsonPayload,
  decodePacket,
  encodeControlPacket,
} from './src/protocol';

type ConnectionState = 'disconnected' | 'connecting' | 'streaming' | 'error';

export default function App() {
  const [host, setHost] = useState('192.168.1.100');
  const [port, setPort] = useState('8765');
  const [token, setToken] = useState('');
  const [connState, setConnState] = useState<ConnectionState>('disconnected');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [frameUri, setFrameUri] = useState<string | null>(null);
  const [config, setConfig] = useState<StreamConfig | null>(null);
  const [showHud, setShowHud] = useState(true);

  const [fps, setFps] = useState(0);
  const [avgKB, setAvgKB] = useState(0);
  const [lastSeq, setLastSeq] = useState(0);

  const wsRef = useRef<WebSocket | null>(null);
  const frameCountRef = useRef(0);
  const byteSumRef = useRef(0);
  const lastStatTickRef = useRef(Date.now());

  const disconnect = useCallback(() => {
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors.
      }
      wsRef.current = null;
    }
    setConnState('disconnected');
    setFps(0);
  }, []);

  const connect = useCallback(() => {
    const cleanHost = host.trim();
    const cleanPort = port.trim() || '8765';
    const cleanToken = token.trim();

    if (!cleanHost || !cleanToken) {
      setErrorMsg('Enter both the Windows PC IP address and the 6-digit pairing token.');
      setConnState('error');
      return;
    }

    disconnect();
    setErrorMsg(null);
    setConnState('connecting');
    frameCountRef.current = 0;
    byteSumRef.current = 0;
    lastStatTickRef.current = Date.now();

    const url = `ws://${cleanHost}:${cleanPort}/ws?token=${encodeURIComponent(cleanToken)}`;
    const ws = new WebSocket(url);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    ws.onopen = () => {
      setConnState('streaming');
      setShowHud(false);
      // Ask host for an immediate frame.
      ws.send(encodeControlPacket(MSG_REQUEST_KEYFRAME, 0).buffer);
    };

    ws.onmessage = (event) => {
      if (!(event.data instanceof ArrayBuffer)) {
        return;
      }
      const pkt = decodePacket(event.data);
      if (!pkt) {
        return;
      }

      if (pkt.msgType === MSG_CONFIG) {
        const cfg = decodeJsonPayload<StreamConfig>(pkt.payload);
        if (cfg) {
          setConfig(cfg);
        }
        return;
      }

      if (pkt.msgType === MSG_JPEG) {
        const b64 = bytesToBase64(pkt.payload);
        setFrameUri(`data:image/jpeg;base64,${b64}`);
        setLastSeq(pkt.sequence);

        frameCountRef.current += 1;
        byteSumRef.current += pkt.payload.length;
        const now = Date.now();
        const elapsed = now - lastStatTickRef.current;
        if (elapsed >= 1000) {
          const count = frameCountRef.current;
          setFps(Math.round((count * 1000) / elapsed));
          setAvgKB(count > 0 ? Math.round(byteSumRef.current / count / 1024) : 0);
          frameCountRef.current = 0;
          byteSumRef.current = 0;
          lastStatTickRef.current = now;
        }
        return;
      }

      if (pkt.msgType === MSG_H264_IDR || pkt.msgType === MSG_H264_P) {
        setErrorMsg('Host is sending H.264, which requires a native MediaCodec module.');
        setConnState('error');
      }
    };

    ws.onerror = (event) => {
      const detail =
        typeof (event as { message?: string })?.message === 'string' &&
        (event as { message?: string }).message
          ? ` (${(event as { message?: string }).message})`
          : '';
      setErrorMsg(
        `Connection failed${detail}. Verify the IP, port, token, same Wi-Fi network, and Windows Firewall rule.`
      );
      setConnState('error');
    };

    ws.onclose = (event) => {
      wsRef.current = null;
      setConnState((prev) => {
        if (prev === 'error') {
          return 'error';
        }
        if (event.code !== 1000 && event.code !== 1005) {
          setErrorMsg(
            `Disconnected (code ${event.code}${event.reason ? `: ${event.reason}` : ''}).`
          );
          return 'error';
        }
        return 'disconnected';
      });
    };
  }, [disconnect, host, port, token]);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  const isStreaming = connState === 'streaming';

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" hidden={isStreaming && !showHud} />

      {isStreaming ? (
        <Pressable style={styles.streamContainer} onPress={() => setShowHud((v) => !v)}>
          {frameUri ? (
            <Image
              source={{ uri: frameUri }}
              style={styles.video}
              resizeMode="contain"
              fadeDuration={0}
            />
          ) : (
            <Text style={styles.waitingText}>Waiting for first frame...</Text>
          )}

          {showHud && (
            <View style={styles.hud}>
              <View style={styles.hudInfo}>
                <Text style={styles.hudTitle}>
                  {config ? `${config.width}×${config.height} · ${config.codec.toUpperCase()}` : 'Connected'}
                </Text>
                <Text style={styles.hudMeta}>
                  {fps} FPS · {avgKB} KB/frame · seq #{lastSeq}
                </Text>
              </View>
              <TouchableOpacity style={styles.disconnectBtn} onPress={disconnect}>
                <Text style={styles.btnText}>Disconnect</Text>
              </TouchableOpacity>
            </View>
          )}
        </Pressable>
      ) : (
        <View style={styles.formContainer}>
          <Text style={styles.title}>LAN Screen Mirror</Text>
          <Text style={styles.subtitle}>
            Single-monitor, video-only viewer for the Windows Go host on the same Wi-Fi.
          </Text>

          <View style={styles.card}>
            <Text style={styles.label}>Windows PC IP Address</Text>
            <TextInput
              style={styles.input}
              value={host}
              onChangeText={setHost}
              placeholder="192.168.1.100"
              placeholderTextColor="#6b7280"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="numbers-and-punctuation"
            />

            <Text style={styles.label}>Port</Text>
            <TextInput
              style={styles.input}
              value={port}
              onChangeText={setPort}
              placeholder="8765"
              placeholderTextColor="#6b7280"
              keyboardType="number-pad"
            />

            <Text style={styles.label}>6-Digit Pairing Token</Text>
            <TextInput
              style={styles.input}
              value={token}
              onChangeText={setToken}
              placeholder="Shown in the Windows host console"
              placeholderTextColor="#6b7280"
              keyboardType="number-pad"
              maxLength={16}
            />

            {errorMsg && <Text style={styles.errorText}>{errorMsg}</Text>}

            <TouchableOpacity
              style={[styles.connectBtn, connState === 'connecting' && styles.btnDisabled]}
              onPress={connect}
              disabled={connState === 'connecting'}
            >
              <Text style={styles.btnText}>
                {connState === 'connecting' ? 'Connecting...' : 'Connect'}
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.hint}>
            Tip: Rotate your phone to landscape while mirroring for a larger view. Tap the video
            to show/hide stats and Disconnect.
          </Text>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#0b0d12',
  },
  formContainer: {
    flex: 1,
    justifyContent: 'center',
    padding: 24,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: '#f3f4f6',
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 14,
    color: '#9ca3af',
    marginBottom: 24,
    lineHeight: 20,
  },
  card: {
    backgroundColor: '#151922',
    borderRadius: 14,
    padding: 18,
    borderWidth: 1,
    borderColor: '#242a38',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: '#cbd5e1',
    marginBottom: 6,
    marginTop: 10,
  },
  input: {
    backgroundColor: '#0b0d12',
    borderWidth: 1,
    borderColor: '#2e3646',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#f3f4f6',
    fontSize: 15,
  },
  errorText: {
    marginTop: 12,
    color: '#f87171',
    fontSize: 13,
    lineHeight: 18,
  },
  connectBtn: {
    marginTop: 18,
    backgroundColor: '#3b82f6',
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  disconnectBtn: {
    backgroundColor: '#ef4444',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
  },
  btnDisabled: {
    opacity: 0.6,
  },
  btnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  hint: {
    marginTop: 16,
    fontSize: 12,
    color: '#6b7280',
    textAlign: 'center',
    lineHeight: 18,
  },
  streamContainer: {
    flex: 1,
    backgroundColor: '#000000',
    justifyContent: 'center',
    alignItems: 'center',
  },
  video: {
    width: '100%',
    height: '100%',
  },
  waitingText: {
    color: '#9ca3af',
    fontSize: 15,
  },
  hud: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    backgroundColor: 'rgba(15, 17, 21, 0.85)',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: '#2e3646',
  },
  hudInfo: {
    flex: 1,
    marginRight: 12,
  },
  hudTitle: {
    color: '#f3f4f6',
    fontSize: 14,
    fontWeight: '600',
  },
  hudMeta: {
    color: '#9ca3af',
    fontSize: 12,
    marginTop: 2,
  },
});
