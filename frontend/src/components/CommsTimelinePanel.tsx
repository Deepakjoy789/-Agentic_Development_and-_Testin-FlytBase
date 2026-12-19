import { useEffect, useState, type FormEvent } from 'react';
import type { MarkerCategory } from '@cockpit/protocol';
import { useIncidentStore } from '../store/incident.store';
import { markerRowTestId, TESTIDS } from '../testids';

type RightTab = 'comms' | 'markers' | 'members' | 'timeline';

export function CommsTimelinePanel() {
  const participant = useIncidentStore((s) => s.participant);
  const activeIncident = useIncidentStore((s) => s.activeIncident)!;
  const members = useIncidentStore((s) => s.members);
  const markers = useIncidentStore((s) => s.markers);
  const messages = useIncidentStore((s) => s.messages);
  const events = useIncidentStore((s) => s.events);
  const placeMarkerMode = useIncidentStore((s) => s.placeMarkerMode);
  const pendingCoords = useIncidentStore((s) => s.pendingMarkerCoords);
  const selectedMarkerId = useIncidentStore((s) => s.selectedMarkerId);
  const setPlaceMarkerMode = useIncidentStore((s) => s.setPlaceMarkerMode);
  const setPendingMarkerCoords = useIncidentStore((s) => s.setPendingMarkerCoords);
  const addMarker = useIncidentStore((s) => s.addMarker);
  const removeMarker = useIncidentStore((s) => s.removeMarker);
  const sendMessage = useIncidentStore((s) => s.sendMessage);
  const selectMarker = useIncidentStore((s) => s.selectMarker);
  const setBanner = useIncidentStore((s) => s.setBanner);

  const [tab, setTab] = useState<RightTab>('comms');
  const [recipientId, setRecipientId] = useState<string>('');
  const [chatText, setChatText] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  const [markerTitle, setMarkerTitle] = useState('');
  const [markerCategory, setMarkerCategory] = useState<MarkerCategory>('hazard');
  const [markerLat, setMarkerLat] = useState('18.5204');
  const [markerLon, setMarkerLon] = useState('73.8567');
  const [markerDesc, setMarkerDesc] = useState('');
  const [savingMarker, setSavingMarker] = useState(false);

  useEffect(() => {
    if (pendingCoords) {
      setMarkerLat(String(pendingCoords.latitude));
      setMarkerLon(String(pendingCoords.longitude));
      setTab('markers');
    }
  }, [pendingCoords]);

  const isEnded = activeIncident.status === 'ended';
  const isActiveMember = members.some((m) => m.participantId === participant?.id && m.isActive);
  const canCollaborate = !isEnded && isActiveMember && participant?.role !== 'observer';

  const activeMembers = members.filter((m) => m.isActive);
  const otherActiveMembers = activeMembers.filter((m) => m.participantId !== participant?.id);

  const onSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!chatText.trim()) return;
    setSendingChat(true);
    try {
      await sendMessage(chatText.trim(), recipientId || null);
      setChatText('');
    } catch (err) {
      setBanner({ kind: 'error', text: (err as Error).message });
    } finally {
      setSendingChat(false);
    }
  };

  const onCreateMarker = async (e: FormEvent) => {
    e.preventDefault();
    const lat = Number.parseFloat(markerLat);
    const lon = Number.parseFloat(markerLon);
    if (!markerTitle.trim() || !Number.isFinite(lat) || !Number.isFinite(lon)) {
      setBanner({ kind: 'error', text: 'Marker title and valid coordinates are required.' });
      return;
    }
    setSavingMarker(true);
    try {
      await addMarker({
        title: markerTitle.trim(),
        category: markerCategory,
        description: markerDesc.trim(),
        latitude: lat,
        longitude: lon,
      });
      setMarkerTitle('');
      setMarkerDesc('');
    } catch (err) {
      setBanner({ kind: 'error', text: (err as Error).message });
    } finally {
      setSavingMarker(false);
    }
  };

  return (
    <aside className="cockpit-right" aria-label="Collaboration and Timeline">
      <div className="tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'comms'}
          className={tab === 'comms' ? 'active' : ''}
          data-testid={TESTIDS.tabComms}
          onClick={() => setTab('comms')}
        >
          Comms ({messages.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'markers'}
          className={tab === 'markers' ? 'active' : ''}
          data-testid={TESTIDS.tabMarkers}
          onClick={() => setTab('markers')}
        >
          Markers ({markers.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'members'}
          className={tab === 'members' ? 'active' : ''}
          data-testid={TESTIDS.tabMembers}
          onClick={() => setTab('members')}
        >
          Team ({activeMembers.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'timeline'}
          className={tab === 'timeline' ? 'active' : ''}
          data-testid={TESTIDS.tabTimeline}
          onClick={() => setTab('timeline')}
        >
          History ({events.length})
        </button>
      </div>

      {tab === 'comms' && (
        <div className="tab-body">
          <div className="chat-list" data-testid={TESTIDS.chatMessages}>
            {messages.length === 0 && <div className="muted small">No messages yet.</div>}
            {messages.map((m, idx) => {
              const isDm = !!m.recipientId;
              const mine = m.senderId === participant?.id;
              return (
                <div
                  key={`${m.id}-${idx}`}
                  className={`chat-msg ${mine ? 'mine' : ''} ${isDm ? 'dm' : ''}`}
                  data-testid={`chat-msg-${m.id}`}
                >
                  <div className="chat-meta">
                    <strong>{m.senderName}</strong>
                    {isDm && (
                      <span className="pill pill-opening">
                        DM → {m.recipientName ?? m.recipientId}
                      </span>
                    )}
                    <span className="muted small">{new Date(m.createdAt).toLocaleTimeString()}</span>
                  </div>
                  <div className="chat-text">{m.body}</div>
                </div>
              );
            })}
          </div>

          <form className="chat-composer" onSubmit={onSendChat}>
            <select
              aria-label="Message recipient"
              value={recipientId}
              onChange={(e) => setRecipientId(e.target.value)}
              data-testid={TESTIDS.chatRecipientSelect}
              disabled={!canCollaborate}
            >
              <option value="">All participants (Group)</option>
              {otherActiveMembers.map((m) => (
                <option key={m.participantId} value={m.participantId}>
                  DM: {m.displayName} ({m.role})
                </option>
              ))}
            </select>
            <div className="chat-input-row">
              <input
                type="text"
                placeholder={canCollaborate ? 'Send update or direct message…' : 'Read-only mode'}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                disabled={!canCollaborate || sendingChat}
                data-testid={TESTIDS.chatInput}
              />
              <button
                type="submit"
                className="btn btn-small btn-primary"
                disabled={!canCollaborate || sendingChat || !chatText.trim()}
                data-testid={TESTIDS.chatSendBtn}
              >
                Send
              </button>
            </div>
          </form>
        </div>
      )}

      {tab === 'markers' && (
        <div className="tab-body">
          {canCollaborate && (
            <form className="marker-form" onSubmit={onCreateMarker} data-testid={TESTIDS.markerForm}>
              <div className="panel-title">
                <h2>Add Shared Marker</h2>
                <button
                  type="button"
                  className={`btn btn-small ${placeMarkerMode ? 'btn-primary' : ''}`}
                  data-testid={TESTIDS.placeMarkerToggle}
                  onClick={() => {
                    setPlaceMarkerMode(!placeMarkerMode);
                    if (placeMarkerMode) setPendingMarkerCoords(null);
                  }}
                >
                  {placeMarkerMode ? 'Cancel Map Pick' : 'Pick on Map'}
                </button>
              </div>
              <input
                type="text"
                placeholder="Marker title (e.g. Chemical Leak)"
                value={markerTitle}
                onChange={(e) => setMarkerTitle(e.target.value)}
                data-testid={TESTIDS.markerTitleInput}
                required
              />
              <div className="field-row">
                <select
                  value={markerCategory}
                  onChange={(e) => setMarkerCategory(e.target.value as MarkerCategory)}
                  data-testid={TESTIDS.markerCategorySelect}
                >
                  <option value="hazard">Hazard</option>
                  <option value="fire">Fire</option>
                  <option value="medical">Medical</option>
                  <option value="staging">Staging</option>
                  <option value="evacuation">Evacuation</option>
                  <option value="waypoint">Waypoint</option>
                  <option value="note">Note</option>
                </select>
                <input
                  type="text"
                  placeholder="Lat"
                  value={markerLat}
                  onChange={(e) => setMarkerLat(e.target.value)}
                  data-testid={TESTIDS.markerLatInput}
                />
                <input
                  type="text"
                  placeholder="Lon"
                  value={markerLon}
                  onChange={(e) => setMarkerLon(e.target.value)}
                  data-testid={TESTIDS.markerLonInput}
                />
              </div>
              <input
                type="text"
                placeholder="Notes (optional)"
                value={markerDesc}
                onChange={(e) => setMarkerDesc(e.target.value)}
                data-testid={TESTIDS.markerDescInput}
              />
              <button
                type="submit"
                className="btn btn-small btn-primary"
                disabled={savingMarker}
                data-testid={TESTIDS.markerSubmitBtn}
              >
                {savingMarker ? 'Placing…' : 'Place Shared Marker'}
              </button>
            </form>
          )}

          <ul className="collab-list" data-testid={TESTIDS.markerList}>
            {markers.length === 0 && <li className="muted small">No shared markers placed yet.</li>}
            {markers.map((mrk) => (
              <li
                key={mrk.id}
                data-testid={markerRowTestId(mrk.id)}
                className={`collab-item ${selectedMarkerId === mrk.id ? 'selected' : ''}`}
                onClick={() => selectMarker(mrk.id)}
              >
                <div className="collab-head">
                  <strong>{mrk.title}</strong>
                  <span className="pill">{mrk.category}</span>
                </div>
                <div className="muted small">
                  By {mrk.authorName} · {mrk.latitude.toFixed(5)}, {mrk.longitude.toFixed(5)}
                </div>
                {mrk.description && <div className="small">{mrk.description}</div>}
                {canCollaborate && (mrk.authorId === participant?.id || participant?.role === 'commander') && (
                  <button
                    type="button"
                    className="btn btn-small btn-ghost"
                    onClick={(e) => {
                      e.stopPropagation();
                      void removeMarker(mrk.id);
                    }}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'members' && (
        <div className="tab-body">
          <ul className="collab-list" data-testid={TESTIDS.participantList}>
            {members.map((m, idx) => (
              <li
                key={`${m.participantId}-${idx}`}
                className="collab-item"
                data-testid={`participant-row-${m.participantId}`}
                data-active={m.isActive ? 'true' : 'false'}
              >
                <div className="collab-head">
                  <strong>{m.displayName}</strong>
                  <span className={`pill ${m.isActive ? 'pill-in_flight' : 'pill-standby'}`}>
                    {m.isActive ? `${m.role} · ${m.presence}` : 'left'}
                  </span>
                </div>
                <div className="muted small">
                  Loc: {m.latitude.toFixed(4)}, {m.longitude.toFixed(4)} · Joined {new Date(m.joinedAt).toLocaleTimeString()}
                </div>
                {canCollaborate && m.isActive && m.participantId !== participant?.id && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      setRecipientId(m.participantId);
                      setTab('comms');
                    }}
                  >
                    Direct Message
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {tab === 'timeline' && (
        <div className="tab-body">
          <ul className="collab-list" data-testid={TESTIDS.timelineList}>
            {events.map((evt) => (
              <li
                key={evt.id}
                className="collab-item timeline-item"
                data-testid={`timeline-evt-${evt.eventType}`}
                data-actor={evt.actorName}
                data-seq={evt.seq}
              >
                <div className="collab-head">
                  <span className="pill">{evt.eventType}</span>
                  <span className="muted small">
                    #{evt.seq} · {new Date(evt.createdAt).toLocaleTimeString()}
                  </span>
                </div>
                <div className="small">
                  Actor: <strong>{evt.actorName}</strong>
                </div>
                {Object.keys(evt.payload).length > 0 && (
                  <div className="muted small">{JSON.stringify(evt.payload)}</div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </aside>
  );
}
