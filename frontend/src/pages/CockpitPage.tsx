import { Suspense, lazy, useEffect, useState } from 'react';
import { DEVICES_TOPIC } from '@cockpit/protocol';
import type { DeviceInfo } from '@cockpit/protocol';
import { apiFetch } from '../api/client';
import { AlertToasts } from '../components/AlertToasts';
import { CommsTimelinePanel } from '../components/CommsTimelinePanel';
import { DeviceList } from '../components/DeviceList';
import { IncidentLobby } from '../components/IncidentLobby';
import { SessionLogin } from '../components/SessionLogin';
import { SocketBadge } from '../components/SocketBadge';
import { TelemetryPanel } from '../components/TelemetryPanel';
import { VideoTile } from '../components/VideoTile';
import { config } from '../config';
import { useDeviceSubscriptions } from '../hooks/useDeviceSubscriptions';
import { useIncidentSubscriptions } from '../hooks/useIncidentSubscriptions';
import { socketClient } from '../socket/socket-client';
import { useIncidentStore } from '../store/incident.store';
import { useTelemetryStore } from '../store/telemetry.store';
import { TESTIDS } from '../testids';

const CesiumMap = lazy(() => import('../components/CesiumMap').then((m) => ({ default: m.CesiumMap })));

export function CockpitPage() {
  const devices = useTelemetryStore((s) => s.devices);
  const setDevices = useTelemetryStore((s) => s.setDevices);

  const participant = useIncidentStore((s) => s.participant);
  const activeIncident = useIncidentStore((s) => s.activeIncident);
  const members = useIncidentStore((s) => s.members);
  const banner = useIncidentStore((s) => s.banner);
  const setBanner = useIncidentStore((s) => s.setBanner);
  const restoreSession = useIncidentStore((s) => s.restoreSession);
  const signOut = useIncidentStore((s) => s.signOut);
  const closeWorkspace = useIncidentStore((s) => s.closeWorkspace);
  const leaveIncident = useIncidentStore((s) => s.leaveIncident);
  const endIncident = useIncidentStore((s) => s.endIncident);

  const [busyAction, setBusyAction] = useState<'leave' | 'end' | null>(null);

  useEffect(() => {
    void restoreSession();
    socketClient.connect(config.apiUrl, config.orgId);
    const unsubscribe = socketClient.subscribe(DEVICES_TOPIC, (payload) => {
      if (Array.isArray(payload)) setDevices(payload as DeviceInfo[]);
    });
    apiFetch<{ devices: DeviceInfo[] }>('/api/devices')
      .then((res) => {
        if (useTelemetryStore.getState().devices.length === 0) setDevices(res.devices);
      })
      .catch(() => undefined);
    return () => {
      unsubscribe();
      socketClient.disconnect();
    };
  }, [setDevices, restoreSession]);

  useDeviceSubscriptions(devices, config.orgId);
  useIncidentSubscriptions(activeIncident?.id, participant?.id);

  const activeMemberCount = members.filter((m) => m.isActive).length;
  const isActiveMember = members.some((m) => m.participantId === participant?.id && m.isActive);
  const canEnd =
    !!activeIncident &&
    activeIncident.status === 'active' &&
    (participant?.role === 'commander' || activeIncident.createdBy === participant?.id);

  const onLeave = async () => {
    if (!activeIncident) return;
    setBusyAction('leave');
    try {
      await leaveIncident(activeIncident.id);
    } catch (e) {
      setBanner({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusyAction(null);
    }
  };

  const onEnd = async () => {
    if (!activeIncident) return;
    setBusyAction('end');
    try {
      await endIncident(activeIncident.id);
    } catch (e) {
      setBanner({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className={`app-shell ${activeIncident ? 'in-workspace' : 'in-lobby'}`}>
      <header className="cockpit-top" data-testid={TESTIDS.workspaceHeader}>
        <div className="top-left">
          <div className="brand">FlytBase Live Incident Response</div>
          {activeIncident && (
            <div className="incident-pill-group">
              <span className="incident-title" data-testid={TESTIDS.workspaceIncidentTitle}>
                {activeIncident.title}
              </span>
              <span
                className={`pill ${activeIncident.status === 'active' ? 'pill-in_flight' : 'pill-standby'}`}
                data-testid={TESTIDS.workspaceIncidentStatus}
              >
                {activeIncident.status}
              </span>
              <span className="pill" data-testid={TESTIDS.workspaceMemberCount}>
                {activeMemberCount} active
              </span>
            </div>
          )}
        </div>

        <div className="top-right">
          {activeIncident && (
            <div className="row-actions">
              <button
                type="button"
                className="btn btn-small"
                onClick={closeWorkspace}
                data-testid={TESTIDS.backToLobbyBtn}
              >
                Lobby
              </button>
              {activeIncident.status === 'active' && isActiveMember && (
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={busyAction !== null}
                  onClick={() => void onLeave()}
                  data-testid={TESTIDS.leaveIncidentBtn}
                >
                  {busyAction === 'leave' ? 'Leaving…' : 'Leave'}
                </button>
              )}
              {activeIncident.status === 'active' && (
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  disabled={!canEnd || busyAction !== null}
                  title={canEnd ? 'End incident' : 'Only commander or creator can end incident'}
                  onClick={() => void onEnd()}
                  data-testid={TESTIDS.endIncidentBtn}
                >
                  {busyAction === 'end' ? 'Ending…' : 'End Incident'}
                </button>
              )}
            </div>
          )}

          {participant && (
            <div className="user-chip" data-testid={TESTIDS.currentUserBadge}>
              <span>{participant.displayName}</span>
              <span className="pill">{participant.role}</span>
              <button type="button" className="btn-ghost btn-small" onClick={signOut} data-testid={TESTIDS.signOutBtn}>
                Switch
              </button>
            </div>
          )}

          <SocketBadge />
          <a className="dashboard-link" href={`${config.apiUrl}/dashboard`} target="_blank" rel="noreferrer">
            Control panel →
          </a>
        </div>
      </header>

      {!participant ? (
        <SessionLogin />
      ) : !activeIncident ? (
        <IncidentLobby />
      ) : (
        <div className="cockpit">
          <aside className="cockpit-left">
            {banner && (
              <div className={`action-banner banner-${banner.kind}`} data-testid={TESTIDS.actionBanner}>
                <span>{banner.text}</span>
                <button type="button" className="btn-ghost btn-small" onClick={() => setBanner(null)}>
                  ×
                </button>
              </div>
            )}
            {activeIncident.status === 'ended' && (
              <div className="action-banner banner-info" data-testid="ended-readonly-banner">
                Incident ended — read-only historical review
              </div>
            )}
            <DeviceList />
            <TelemetryPanel />
          </aside>
          <main className="cockpit-map">
            <Suspense fallback={<div className="map-loading">Loading map…</div>}>
              <CesiumMap />
            </Suspense>
            <VideoTile />
          </main>
          <CommsTimelinePanel />
        </div>
      )}

      <AlertToasts />
    </div>
  );
}
