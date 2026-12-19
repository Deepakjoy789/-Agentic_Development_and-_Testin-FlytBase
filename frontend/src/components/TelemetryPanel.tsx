import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';
import { computeFreshness, extractExtraTelemetryFields } from '../utils/freshness';

const WIND_DIRS = ['N/A', 'calm', 'N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function fmt(v: number | undefined, unit: string, digits = 1): string {
  return v === undefined || Number.isNaN(v) ? '—' : `${v.toFixed(digits)} ${unit}`;
}

function windLabel(dir: number | undefined): string {
  if (dir === undefined) return '';
  return WIND_DIRS[dir + 1] ?? '';
}

export function TelemetryPanel() {
  const selected = useTelemetryStore((s) => s.selectedDeviceId);
  const devices = useTelemetryStore((s) => s.devices);
  const data = useTelemetryStore((s) => s.data);
  const lastReceivedAt = useTelemetryStore((s) => s.lastReceivedAt);

  const token = useIncidentStore((s) => s.token);
  const participant = useIncidentStore((s) => s.participant);
  const staleAsFresh = useIncidentStore((s) => s.appFlags.staleAsFresh);
  const setBanner = useIncidentStore((s) => s.setBanner);

  const [socketStatus, setSocketStatus] = useState<SocketStatus>(socketClient.status);
  const [now, setNow] = useState(() => Date.now());
  const [cmdBusy, setCmdBusy] = useState(false);

  useEffect(() => socketClient.onStatus(setSocketStatus), []);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const device = devices.find((d) => d.id === selected);
  const droneId = device?.type === 'drone' ? device.id : device?.droneId;
  const dockId = device?.type === 'dock' ? device.id : device?.dockId;
  const drone = droneId ? data[droneId] : undefined;
  const dock = dockId ? data[dockId]?.dock : undefined;
  const pos = drone?.global_position;
  const wind = dock?.weather?.wind;
  const status = drone?.flight_status?.flight_status ?? 'unknown';
  const latestAt = droneId ? lastReceivedAt[droneId]?._latest : undefined;

  const freshness = computeFreshness(
    latestAt,
    now,
    socketStatus,
    drone?.heartbeat?.connected,
    undefined,
    staleAsFresh,
  );

  const coordsText =
    pos?.position?.latitude !== undefined && pos?.position?.longitude !== undefined
      ? `${pos.position.latitude.toFixed(5)}, ${pos.position.longitude.toFixed(5)}`
      : '—';

  const lastUpdateText = latestAt
    ? `${new Date(latestAt).toLocaleTimeString()} (${Math.floor((now - latestAt) / 1000)}s ago)`
    : 'Never';

  const extras = extractExtraTelemetryFields(drone as Record<string, unknown> | undefined);

  const inAir = drone?.flight_status?.in_air === true;
  const canCommand = !!token && participant?.role !== 'observer' && !!droneId;

  const issueCommand = async (type: 'takeoff' | 'land') => {
    if (!token || !droneId) return;
    setCmdBusy(true);
    try {
      const ack = await api.sendDroneCommand(token, { deviceId: droneId, type });
      if (!ack.ok) {
        setBanner({ kind: 'error', text: ack.error || `Command ${type} rejected` });
      } else {
        setBanner({ kind: 'success', text: `${droneId}: ${type} command accepted` });
      }
    } catch (e) {
      setBanner({ kind: 'error', text: (e as Error).message });
    } finally {
      setCmdBusy(false);
    }
  };

  const rows: Array<{ label: string; value: string; testid: string }> = [
    { label: 'Drone ID', value: droneId ?? '—', testid: TESTIDS.telemetryDroneId },
    { label: 'Coordinates', value: coordsText, testid: TESTIDS.telemetryCoords },
    { label: 'Battery', value: fmt(drone?.battery?.percent, '%', 0), testid: TESTIDS.telemetryBattery },
    { label: 'Altitude RLT', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltRlt },
    { label: 'Altitude AGL', value: fmt(pos?.position?.height, 'm'), testid: TESTIDS.telemetryAltAgl },
    { label: 'Altitude ASL', value: fmt(pos?.position?.elevation, 'm'), testid: TESTIDS.telemetryAltAsl },
    { label: 'H-Speed', value: fmt(pos?.speed?.horizontal, 'm/s'), testid: TESTIDS.telemetryHSpeed },
    { label: 'V-Speed', value: fmt(pos?.speed?.vertical, 'm/s'), testid: TESTIDS.telemetryVSpeed },
    { label: 'Heading', value: fmt(drone?.attitude?.yaw, '°', 0), testid: TESTIDS.telemetryHeading },
    {
      label: 'Wind',
      value: wind ? `${windLabel(wind.direction)} ${wind.speed.toFixed(1)} m/s` : '—',
      testid: TESTIDS.telemetryWind,
    },
    { label: 'Dist. from home', value: fmt(pos?.home_position?.distance, 'm', 0), testid: TESTIDS.telemetryHomeDistance },
    { label: 'Voltage', value: fmt(drone?.battery?.voltage, 'V', 2), testid: 'telemetry-voltage' },
    { label: 'Battery temp', value: fmt(drone?.battery?.temperature, '°C', 0), testid: 'telemetry-battery-temp' },
    { label: 'Last update', value: lastUpdateText, testid: TESTIDS.telemetryLastUpdate },
  ];

  return (
    <section className="panel" data-testid="telemetry-panel">
      <h2 className="panel-title">
        <span>Telemetry{device ? ` · ${device.name}` : ''}</span>
        <span className="device-pills">
          <span
            data-testid={TESTIDS.telemetryFreshness}
            className={`pill pill-freshness-${freshness.state}`}
          >
            {freshness.state}
          </span>
          <span data-testid={TESTIDS.statusFlight} className={`pill pill-${status}`}>
            {status}
          </span>
        </span>
      </h2>

      {droneId && (
        <div className="drone-command-row">
          <button
            type="button"
            className="btn btn-small btn-primary"
            disabled={!canCommand || cmdBusy || inAir}
            onClick={() => void issueCommand('takeoff')}
            data-testid="drone-takeoff-btn"
          >
            Take off
          </button>
          <button
            type="button"
            className="btn btn-small"
            disabled={!canCommand || cmdBusy || !inAir}
            onClick={() => void issueCommand('land')}
            data-testid="drone-land-btn"
          >
            Land
          </button>
        </div>
      )}

      <dl className="telemetry">
        {rows.map((r) => (
          <div key={r.testid} className="telemetry-row">
            <dt>{r.label}</dt>
            <dd data-testid={r.testid}>{r.value}</dd>
          </div>
        ))}
      </dl>

      {extras.length > 0 && (
        <div className="telemetry-extras" data-testid={TESTIDS.telemetryExtras}>
          <div className="extras-title">Additional Telemetry Fields</div>
          <dl className="telemetry">
            {extras.map((e) => (
              <div key={e.key} className="telemetry-row">
                <dt>{e.key}</dt>
                <dd data-testid={`telemetry-extra-${e.key}`}>{e.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </section>
  );
}
