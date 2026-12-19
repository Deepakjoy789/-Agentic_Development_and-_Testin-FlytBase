import { useRef, useState, type FormEvent } from 'react';
import { useIncidentStore } from '../store/incident.store';
import { incidentCardTestId, joinIncidentTestId, reviewIncidentTestId, TESTIDS } from '../testids';

export function IncidentLobby() {
  const participant = useIncidentStore((s) => s.participant)!;
  const incidents = useIncidentStore((s) => s.incidents);
  const createIncident = useIncidentStore((s) => s.createIncident);
  const joinIncident = useIncidentStore((s) => s.joinIncident);
  const openIncident = useIncidentStore((s) => s.openIncident);
  const fetchIncidents = useIncidentStore((s) => s.fetchIncidents);
  const duplicateJoinBug = useIncidentStore((s) => s.appFlags.duplicateJoin);
  const banner = useIncidentStore((s) => s.banner);
  const setBanner = useIncidentStore((s) => s.setBanner);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [creating, setCreating] = useState(false);
  const [joiningId, setJoiningId] = useState<string | null>(null);
  const joiningRef = useRef<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const activeIncidents = incidents.filter((i) => i.status === 'active');
  const endedIncidents = incidents.filter((i) => i.status === 'ended');

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (title.trim().length < 3) {
      setFormError('Incident title must be at least 3 characters.');
      return;
    }
    setCreating(true);
    try {
      await createIncident(title.trim(), description.trim());
      setTitle('');
      setDescription('');
    } catch (err) {
      setFormError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (id: string) => {
    if (!duplicateJoinBug && joiningRef.current === id) return;
    joiningRef.current = id;
    setJoiningId(id);
    try {
      await joinIncident(id);
    } catch (err) {
      setBanner({ kind: 'error', text: (err as Error).message });
    } finally {
      joiningRef.current = null;
      setJoiningId(null);
    }
  };

  const handleOpen = async (id: string) => {
    try {
      await openIncident(id);
    } catch (err) {
      setBanner({ kind: 'error', text: (err as Error).message });
    }
  };

  return (
    <div className="lobby-shell">
      {banner && (
        <div className={`action-banner banner-${banner.kind}`} data-testid={TESTIDS.actionBanner}>
          <span>{banner.text}</span>
          <button type="button" className="btn-ghost btn-small" onClick={() => setBanner(null)}>
            Dismiss
          </button>
        </div>
      )}

      <div className="lobby-grid">
        <section className="panel lobby-create">
          <h2>Create New Incident</h2>
          {participant.role === 'observer' ? (
            <p className="muted" data-testid="observer-create-notice">
              Observer role is read-only. Join an active incident or review past records below.
            </p>
          ) : (
            <form onSubmit={onCreate} data-testid={TESTIDS.incidentCreateForm} className="stack-form">
              <label className="field">
                <span>Incident Title</span>
                <input
                  type="text"
                  placeholder="e.g. Industrial Warehouse Fire - Zone B"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  data-testid={TESTIDS.incidentTitleInput}
                  required
                />
              </label>
              <label className="field">
                <span>Description</span>
                <textarea
                  rows={3}
                  placeholder="Location, hazards, initial response notes..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  data-testid={TESTIDS.incidentDescInput}
                />
              </label>
              {formError && (
                <div className="form-error" role="alert">
                  {formError}
                </div>
              )}
              <button
                type="submit"
                className="btn btn-primary"
                disabled={creating}
                data-testid={TESTIDS.incidentCreateBtn}
              >
                {creating ? 'Creating Incident…' : 'Start Live Incident'}
              </button>
            </form>
          )}
        </section>

        <section className="panel lobby-list">
          <div className="panel-title">
            <h2>Active Incidents ({activeIncidents.length})</h2>
            <button type="button" className="btn btn-small" onClick={() => void fetchIncidents()} data-testid="refresh-incidents-btn">
              Refresh
            </button>
          </div>
          <div className="incident-cards" data-testid={TESTIDS.incidentListActive}>
            {activeIncidents.length === 0 && (
              <div className="muted">No active incidents. Create one to launch a shared workspace.</div>
            )}
            {activeIncidents.map((inc) => {
              const isJoining = joiningId === inc.id;
              return (
                <article key={inc.id} className="incident-card" data-testid={incidentCardTestId(inc.id)}>
                  <div className="incident-card-head">
                    <div>
                      <h3>{inc.title}</h3>
                      <div className="muted small">
                        Created by {inc.createdByName} · {new Date(inc.createdAt).toLocaleTimeString()}
                      </div>
                    </div>
                    <span className="pill pill-in_flight" data-testid={`incident-status-${inc.id}`}>
                      {inc.status}
                    </span>
                  </div>
                  {inc.description && <p className="incident-desc">{inc.description}</p>}
                  <div className="incident-card-foot">
                    <span className="muted small" data-testid={`incident-count-${inc.id}`}>
                      {inc.activeMemberCount} active participant{inc.activeMemberCount === 1 ? '' : 's'}
                    </span>
                    <div className="row-actions">
                      {inc.isMember ? (
                        <button
                          type="button"
                          className="btn btn-small btn-primary"
                          onClick={() => void handleOpen(inc.id)}
                          data-testid={joinIncidentTestId(inc.id)}
                        >
                          Enter Workspace
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-small btn-primary"
                          disabled={!duplicateJoinBug && isJoining}
                          onClick={() => void handleJoin(inc.id)}
                          data-testid={joinIncidentTestId(inc.id)}
                        >
                          {isJoining && !duplicateJoinBug ? 'Joining…' : 'Join Incident'}
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          <h2 style={{ marginTop: 20 }}>Closed / Historical Incidents ({endedIncidents.length})</h2>
          <div className="incident-cards" data-testid={TESTIDS.incidentListEnded}>
            {endedIncidents.length === 0 && <div className="muted">No ended incidents recorded yet.</div>}
            {endedIncidents.map((inc) => (
              <article key={inc.id} className="incident-card ended" data-testid={incidentCardTestId(inc.id)}>
                <div className="incident-card-head">
                  <div>
                    <h3>{inc.title}</h3>
                    <div className="muted small">
                      Ended {inc.endedAt ? new Date(inc.endedAt).toLocaleTimeString() : ''} by {inc.endedByName ?? 'Commander'}
                    </div>
                  </div>
                  <span className="pill pill-standby" data-testid={`incident-status-${inc.id}`}>
                    {inc.status}
                  </span>
                </div>
                <div className="incident-card-foot">
                  <span className="muted small">{inc.totalMemberCount} total responders</span>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void handleOpen(inc.id)}
                    data-testid={reviewIncidentTestId(inc.id)}
                  >
                    Review Record
                  </button>
                </div>
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
