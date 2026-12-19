import { useEffect, useState } from 'react';
import type { DeviceInfo } from '@cockpit/protocol';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { deviceRowTestId } from '../testids';
import { computeFreshness } from '../utils/freshness';

/** One row per drone, with its dock and freshness folded in. */
export function DeviceList() {
  const devices = useTelemetryStore((s) => s.devices);
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const select = useTelemetryStore((s) => s.select);
  const panTo = useTelemetryStore((s) => s.panTo);
  const data = useTelemetryStore((s) => s.data);
  const lastReceivedAt = useTelemetryStore((s) => s.lastReceivedAt);
  const staleAsFresh = useIncidentStore((s) => s.appFlags.staleAsFresh);

  const [socketStatus, setSocketStatus] = useState<SocketStatus>(socketClient.status);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => socketClient.onStatus(setSocketStatus), []);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const docks = new Map<string, DeviceInfo>(devices.filter((d) => d.type === 'dock').map((d) => [d.id, d]));
  const drones = devices.filter((d) => d.type === 'drone');

  return (
    <section className="panel">
      <h2>Drones &amp; Docks ({drones.length})</h2>
      <ul className="device-list">
        {drones.map((drone) => {
          const dock = drone.dockId ? docks.get(drone.dockId) : undefined;
          const dd = data[drone.id];
          const dockData = dock ? data[dock.id] : undefined;
          const flight = dd?.flight_status?.flight_status;
          const dockStatus = dockData?.dock?.status;
          const latestAt = lastReceivedAt[drone.id]?._latest;
          const freshness = computeFreshness(
            latestAt,
            now,
            socketStatus,
            dd?.heartbeat?.connected,
            undefined,
            staleAsFresh,
          );
          const pos = dd?.global_position?.position;

          return (
            <li
              key={drone.id}
              data-testid={deviceRowTestId(drone.id)}
              data-freshness={freshness.state}
              data-lat={pos?.latitude ?? ''}
              data-lon={pos?.longitude ?? ''}
              className={`device-row ${selected === drone.id ? 'selected' : ''}`}
              onClick={() => {
                select(drone.id);
                panTo(drone.id);
              }}
            >
              <div className="device-main">
                <span className="device-name">{drone.name}</span>
                <span className="device-sub">
                  {drone.id}
                  {dock ? ` · ${dock.name}` : ''}
                </span>
              </div>
              <div className="device-pills">
                <span className={`pill pill-freshness-${freshness.state}`} data-testid={`device-freshness-${drone.id}`}>
                  {freshness.state}
                </span>
                <span className={`pill pill-${flight ?? 'unknown'}`}>{flight ?? '—'}</span>
                {dock && <span className={`pill pill-${dockStatus ?? 'unknown'}`}>dock {dockStatus ?? '—'}</span>}
              </div>
            </li>
          );
        })}
        {drones.length === 0 && <li className="muted">No drones yet — add one from the control dashboard</li>}
      </ul>
    </section>
  );
}
