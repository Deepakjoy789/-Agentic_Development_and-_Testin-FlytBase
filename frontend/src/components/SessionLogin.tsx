import { useState, type FormEvent } from 'react';
import type { ParticipantRole } from '@cockpit/protocol';
import { useIncidentStore } from '../store/incident.store';
import { TESTIDS } from '../testids';

export function SessionLogin() {
  const signIn = useIncidentStore((s) => s.signIn);
  const [name, setName] = useState('');
  const [role, setRole] = useState<ParticipantRole>('responder');
  const [lat, setLat] = useState('18.5204');
  const [lon, setLon] = useState('73.8567');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim().length < 2) {
      setError('Enter your callsign / display name (at least 2 characters)');
      return;
    }
    setBusy(true);
    try {
      const parsedLat = Number.parseFloat(lat);
      const parsedLon = Number.parseFloat(lon);
      await signIn(
        name.trim(),
        role,
        Number.isFinite(parsedLat) ? parsedLat : undefined,
        Number.isFinite(parsedLon) ? parsedLon : undefined,
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-shell">
      <form className="login-card" onSubmit={onSubmit} data-testid={TESTIDS.loginForm}>
        <h1>Live Incident Response</h1>
        <p className="muted">
          Enter your responder identity to create or join an active emergency workspace.
        </p>

        <label className="field">
          <span>Responder Name / Callsign</span>
          <input
            type="text"
            placeholder="e.g. Commander Alice"
            value={name}
            onChange={(e) => setName(e.target.value)}
            data-testid={TESTIDS.loginNameInput}
            autoFocus
            required
          />
        </label>

        <label className="field">
          <span>Role</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as ParticipantRole)}
            data-testid={TESTIDS.loginRoleSelect}
          >
            <option value="commander">Commander (can create &amp; end incidents)</option>
            <option value="responder">Responder (collaborate, mark, chat &amp; fly)</option>
            <option value="observer">Observer (read-only monitoring)</option>
          </select>
        </label>

        <div className="field-row">
          <label className="field">
            <span>Latitude</span>
            <input type="text" value={lat} onChange={(e) => setLat(e.target.value)} />
          </label>
          <label className="field">
            <span>Longitude</span>
            <input type="text" value={lon} onChange={(e) => setLon(e.target.value)} />
          </label>
        </div>

        {error && (
          <div className="form-error" role="alert" data-testid="login-error">
            {error}
          </div>
        )}

        <button type="submit" className="btn btn-primary" disabled={busy} data-testid={TESTIDS.loginSubmit}>
          {busy ? 'Signing in…' : 'Enter Incident Lobby'}
        </button>
      </form>
    </div>
  );
}
