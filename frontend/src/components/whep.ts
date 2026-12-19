import { DEFAULT_FRESHNESS_THRESHOLDS, type VideoFreshnessState } from '@cockpit/protocol';

export type WhepState = Exclude<VideoFreshnessState, 'off'>;

export interface WhepTelemetry {
  state: WhepState;
  framesDecoded: number;
  lastFrameAt: number | null;
}

const RETRY_MS = 1500;
const MONITOR_INTERVAL_MS = 500;
const STARTUP_GRACE_MS = 4500;
const FREEZE_MS = Math.max(DEFAULT_FRESHNESS_THRESHOLDS.videoFreezeMs, 3000);

function waitForIceGathering(pc: RTCPeerConnection, signal: AbortSignal, timeoutMs = 600): Promise<void> {
  if (signal.aborted || pc.iceGatheringState === 'complete') return Promise.resolve();
  return new Promise((resolve) => {
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    const done = () => {
      pc.removeEventListener('icegatheringstatechange', check);
      pc.removeEventListener('icecandidate', onCand);
      signal.removeEventListener('abort', done);
      clearTimeout(timer);
      if (settleTimer) clearTimeout(settleTimer);
      resolve();
    };
    const check = () => {
      if (pc.iceGatheringState === 'complete') done();
    };
    const onCand = (e: RTCPeerConnectionIceEvent) => {
      if (e.candidate && e.candidate.candidate && !settleTimer) {
        // Resolve shortly after first local host candidate arrives so localhost WHEP is instant.
        settleTimer = setTimeout(done, 50);
      }
    };
    const timer = setTimeout(done, timeoutMs);
    pc.addEventListener('icegatheringstatechange', check);
    pc.addEventListener('icecandidate', onCand);
    signal.addEventListener('abort', done, { once: true });
  });
}

async function openSession(
  url: string,
  video: HTMLVideoElement,
  signal: AbortSignal,
  onTrack: () => void,
): Promise<RTCPeerConnection> {
  const pc = new RTCPeerConnection({ iceServers: [] });
  const abortThrow = () => {
    pc.close();
    throw new DOMException('Aborted', 'AbortError');
  };
  if (signal.aborted) abortThrow();

  pc.addTransceiver('video', { direction: 'recvonly' });
  pc.ontrack = (e) => {
    if (signal.aborted) return;
    video.srcObject = e.streams[0] ?? new MediaStream([e.track]);
    void video.play().catch(() => undefined);
    onTrack();
  };
  const offer = await pc.createOffer();
  if (signal.aborted) abortThrow();
  await pc.setLocalDescription(offer);
  await waitForIceGathering(pc, signal);
  if (signal.aborted) abortThrow();

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/sdp' },
    body: pc.localDescription?.sdp ?? offer.sdp,
    signal,
  });
  if (!res.ok) {
    pc.close();
    throw new Error(`WHEP ${res.status}`);
  }
  const answerSdp = await res.text();
  if (signal.aborted) abortThrow();
  await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });
  if (signal.aborted) abortThrow();
  return pc;
}

/**
 * Plays a WHEP stream with true frame-level freshness detection:
 * - Only reports 'live' after actual frame progression is observed.
 * - Reports 'frozen' immediately when frames stop advancing past FREEZE_MS.
 * - Reconnects automatically on stall or connection drop.
 */
export function playWhep(url: string, video: HTMLVideoElement, onUpdate: (info: WhepTelemetry) => void): () => void {
  let pc: RTCPeerConnection | null = null;
  let attemptAbort: AbortController | null = null;
  let cancelled = false;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let stallTimer: ReturnType<typeof setInterval> | null = null;
  let vfcHandle: number | null = null;
  let lastTime = -1;
  let framesDecoded = 0;
  let lastStatsFrames = 0;
  let lastProgress = Date.now();
  let lastFrameAt: number | null = null;
  let first = true;
  let currentState: WhepState = 'connecting';

  const emit = (state: WhepState) => {
    currentState = state;
    onUpdate({ state, framesDecoded, lastFrameAt });
  };

  const cancelFrameWatch = () => {
    const vidAny = video as HTMLVideoElement & { cancelVideoFrameCallback?: (id: number) => void };
    if (vfcHandle !== null && typeof vidAny.cancelVideoFrameCallback === 'function') {
      vidAny.cancelVideoFrameCallback(vfcHandle);
    }
    vfcHandle = null;
  };

  const closePc = () => {
    attemptAbort?.abort();
    attemptAbort = null;
    cancelFrameWatch();
    if (stallTimer) clearInterval(stallTimer);
    stallTimer = null;
    pc?.close();
    pc = null;
  };

  const scheduleRetry = (nextState: WhepState = 'reconnecting') => {
    if (cancelled || retryTimer) return;
    closePc();
    emit(nextState);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      void connect();
    }, RETRY_MS);
  };

  const markFrameProgress = (increment = 1) => {
    framesDecoded += Math.max(1, increment);
    lastProgress = Date.now();
    lastFrameAt = lastProgress;
    if (framesDecoded >= 2 && video.videoWidth > 0 && currentState !== 'live') {
      emit('live');
    } else {
      onUpdate({ state: currentState, framesDecoded, lastFrameAt });
    }
  };

  const watchFrames = () => {
    lastTime = video.currentTime;
    lastProgress = Date.now();
    lastStatsFrames = 0;

    const vidAny = video as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: unknown) => void) => number;
    };
    if (typeof vidAny.requestVideoFrameCallback === 'function') {
      const onFrame = () => {
        if (cancelled) return;
        markFrameProgress(1);
        vfcHandle = vidAny.requestVideoFrameCallback!(onFrame);
      };
      vfcHandle = vidAny.requestVideoFrameCallback(onFrame);
    }

    stallTimer = setInterval(async () => {
      if (cancelled) return;
      let progressed = false;
      if (video.currentTime > lastTime + 0.01) {
        lastTime = video.currentTime;
        progressed = true;
        markFrameProgress(1);
      }
      if (pc) {
        try {
          const stats = await pc.getStats();
          stats.forEach((report) => {
            if (report.type === 'inbound-rtp' && report.kind === 'video') {
              const decoded = Number(report.framesDecoded ?? 0);
              if (decoded > lastStatsFrames) {
                const delta = decoded - lastStatsFrames;
                lastStatsFrames = decoded;
                if (!progressed) {
                  markFrameProgress(delta);
                }
              }
            }
          });
        } catch {
          // ignore stats errors on closing peer
        }
      }

      const threshold = currentState === 'live' ? FREEZE_MS : STARTUP_GRACE_MS;
      if (Date.now() - lastProgress > threshold) {
        emit('frozen');
        scheduleRetry('frozen');
      }
    }, MONITOR_INTERVAL_MS);
  };

  const connect = async () => {
    if (cancelled) return;
    const abort = new AbortController();
    attemptAbort = abort;
    emit(first ? 'connecting' : 'reconnecting');
    first = false;
    try {
      const next = await openSession(url, video, abort.signal, () => {
        if (!cancelled && !abort.signal.aborted) {
          watchFrames();
        }
      });
      if (cancelled || abort.signal.aborted) {
        next.close();
        return;
      }
      pc = next;
      pc.onconnectionstatechange = () => {
        if (!pc) return;
        if (['failed', 'disconnected'].includes(pc.connectionState)) {
          scheduleRetry('frozen');
        } else if (pc.connectionState === 'closed') {
          scheduleRetry('disconnected');
        }
      };
    } catch {
      if (cancelled || abort.signal.aborted) return;
      scheduleRetry('reconnecting');
    }
  };

  void connect();

  return () => {
    cancelled = true;
    if (retryTimer) clearTimeout(retryTimer);
    closePc();
    video.srcObject = null;
  };
}
