import { useEffect, useRef } from 'react';
import {
  incidentDmTopic,
  incidentTopic,
  type IncidentEvent,
  type IncidentMarker,
  type IncidentMember,
  type IncidentMessage,
  type IncidentSummary,
} from '@cockpit/protocol';
import { socketClient, type SocketStatus } from '../socket/socket-client';
import { useIncidentStore, type AppFlags } from '../store/incident.store';

export function useIncidentSubscriptions(incidentId: string | undefined, participantId: string | undefined): void {
  const prevStatusRef = useRef<SocketStatus>(socketClient.status);

  useEffect(() => {
    const unsubFlags = socketClient.subscribe('internal:app-flags', (payload) => {
      if (payload && typeof payload === 'object') {
        useIncidentStore.getState().setAppFlags(payload as AppFlags);
      }
    });

    const unsubStatus = socketClient.onStatus((next) => {
      const prev = prevStatusRef.current;
      prevStatusRef.current = next;
      if (next === 'connected' && prev !== 'connected') {
        void useIncidentStore.getState().catchUpAfterReconnect();
      }
    });

    return () => {
      unsubFlags();
      unsubStatus();
    };
  }, []);

  useEffect(() => {
    if (!incidentId) return;
    const store = useIncidentStore.getState();

    const unsubs = [
      socketClient.subscribe(incidentTopic(incidentId, 'state'), (p) => {
        store.applyIncidentState(p as IncidentSummary);
      }),
      socketClient.subscribe(incidentTopic(incidentId, 'members'), (p) => {
        if (Array.isArray(p)) store.applyMembers(p as IncidentMember[]);
      }),
      socketClient.subscribe(incidentTopic(incidentId, 'markers'), (p) => {
        store.applyMarkerEvent(p as { action: 'added' | 'removed'; marker?: IncidentMarker; markerId?: string });
      }),
      socketClient.subscribe(incidentTopic(incidentId, 'chat'), (p) => {
        store.applyMessage(p as IncidentMessage);
      }),
      socketClient.subscribe(incidentTopic(incidentId, 'events'), (p) => {
        store.applyEvent(p as IncidentEvent);
      }),
    ];

    if (participantId) {
      unsubs.push(
        socketClient.subscribe(incidentDmTopic(incidentId, participantId), (p) => {
          store.applyMessage(p as IncidentMessage);
        }),
      );
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [incidentId, participantId]);
}
