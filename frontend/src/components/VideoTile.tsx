import { useEffect, useRef, useState } from 'react';
import type { VideoFreshnessState } from '@cockpit/protocol';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { playWhep, type WhepTelemetry } from './whep';

export function VideoTile() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const select = useTelemetryStore((s) => s.select);
  const devices = useTelemetryStore((s) => s.devices);
  const drones = devices.filter((d) => d.type === 'drone');

  const device = devices.find((d) => d.id === selected);
  const droneId = device?.type === 'drone' ? device.id : device?.droneId ?? drones[0]?.id ?? null;
  const droneDevice = drones.find((d) => d.id === droneId);
  const video = useTelemetryStore((s) => (droneId ? s.data[droneId]?.video : undefined));
  const staleVideoSwitch = useIncidentStore((s) => s.appFlags.staleVideoSwitch);

  // Remember the first connected stream URL when staleVideoSwitch bug is active
  const pinnedUrlRef = useRef<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [telemetry, setTelemetry] = useState<WhepTelemetry>({
    state: 'connecting',
    framesDecoded: 0,
    lastFrameAt: null,
  });

  const enabled = video?.enabled === true && !!video.url;
  let effectiveUrl = enabled ? video!.url! : null;

  if (staleVideoSwitch) {
    if (!pinnedUrlRef.current && effectiveUrl) {
      pinnedUrlRef.current = effectiveUrl;
    }
    if (pinnedUrlRef.current) {
      effectiveUrl = pinnedUrlRef.current;
    }
  } else {
    pinnedUrlRef.current = null;
  }

  useEffect(() => {
    const el = videoRef.current;
    if (!enabled || !el || !effectiveUrl) return;
    setTelemetry({ state: 'connecting', framesDecoded: 0, lastFrameAt: null });
    return playWhep(effectiveUrl, el, setTelemetry);
  }, [enabled, effectiveUrl]);

  const labelState: VideoFreshnessState = !enabled ? 'off' : telemetry.state;

  return (
    <div
      className="video-tile"
      data-drone-id={droneId ?? ''}
      data-stream-url={effectiveUrl ?? ''}
    >
      <div className="video-header">
        <div className="video-title-wrap">
          <span data-testid={TESTIDS.videoHeaderLabel}>
            FPV {droneDevice?.name ? `· ${droneDevice.name}` : ''}
          </span>
          {droneId && <span className="video-drone-id">{droneId}</span>}
        </div>
        <div className="video-controls">
          {drones.length > 0 && (
            <select
              aria-label="Select drone video feed"
              data-testid={TESTIDS.videoDroneSelect}
              className="video-select"
              value={droneId ?? ''}
              onChange={(e) => select(e.target.value)}
            >
              {drones.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          )}
          <span
            className={`muted video-state video-state-${labelState}`}
            data-testid={TESTIDS.videoState}
          >
            {labelState}
          </span>
        </div>
      </div>
      {enabled ? (
        <video
          data-testid={TESTIDS.videoPlayer}
          data-state={labelState}
          data-drone-id={droneId ?? ''}
          data-stream-url={effectiveUrl ?? ''}
          data-frames-decoded={telemetry.framesDecoded}
          data-last-frame-at={telemetry.lastFrameAt ?? ''}
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="video-player"
        />
      ) : (
        <div
          className="video-placeholder"
          data-testid={TESTIDS.videoPlayer}
          data-state="off"
          data-drone-id={droneId ?? ''}
          data-stream-url=""
        >
          Video off
        </div>
      )}
    </div>
  );
}
