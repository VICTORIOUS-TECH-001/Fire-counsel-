// Fire Counsel Study Coach realtime client.
// Uses Fire Counsel's single WebSocket relay at /ws (same origin, ticket from
// the shared student session) plus Neon presence polling as a fallback.
import type { OnlineStatus, UserRole } from '../types';
import { apiFetch } from '../../lib/api.ts';

export type RealtimePayload = {
  type: string;
  [key: string]: unknown;
};

type Listener = (payload: RealtimePayload) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: number | null = null;
  private presenceTimer: number | null = null;
  private shouldReconnect = true;
  private identity: { userId: string; displayName: string; role: UserRole } | null = null;
  private joinedRooms = new Set<string>();
  private pendingMessages: RealtimePayload[] = [];
  private connected = false;

  connect(): void {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    if (typeof window === 'undefined') return;
    if (this.presenceTimer === null) {
      this.presenceTimer = window.setInterval(() => {
        void this.pollPresence();
      }, 20_000);
      void this.pollPresence();
    }

    void apiFetch<{ ticket: string }>('/api/v1/coach/signaling-ticket')
      .then(({ ticket }) => {
        if (!this.shouldReconnect || !ticket) return;
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${protocol}//${window.location.host}/ws?ticket=${encodeURIComponent(ticket)}`;
        this.ws = new WebSocket(url);
        this.ws.onopen = () => {
          this.connected = true;
          if (this.identity) this.send({ type: 'auth:identify', ...this.identity });
          for (const roomId of this.joinedRooms) this.send({ type: 'room:join', roomId });
          for (const payload of this.pendingMessages.splice(0)) this.send(payload);
          this.emitLocal({ type: 'ws:connected' });
        };
        this.ws.onmessage = (event) => {
          try {
            this.emitLocal(JSON.parse(String(event.data)) as RealtimePayload);
          } catch {
            // ignore malformed packets
          }
        };
        this.ws.onclose = () => {
          this.connected = false;
          this.emitLocal({ type: 'ws:disconnected' });
          if (this.shouldReconnect) this.scheduleReconnect();
        };
        this.ws.onerror = () => {
          // handled by onclose reconnect
        };
      })
      .catch(() => {
        // No shared session (guest browsing) or backend unavailable: back off.
        if (this.shouldReconnect) this.scheduleReconnect(30_000);
      });
  }

  private async pollPresence(): Promise<void> {
    try {
      const data = await apiFetch<{ tutors: { tutorId: string; status: OnlineStatus }[] }>(
        '/api/v1/coach/presence'
      );
      if (Array.isArray(data?.tutors)) {
        this.emitLocal({ type: 'presence:snapshot', tutors: data.tutors });
      }
    } catch {
      // Offline or no backend; presence simply stays at its last known state.
    }
  }

  private scheduleReconnect(delayMs = 5000): void {
    if (this.reconnectTimer !== null || typeof window === 'undefined') return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  isConnected(): boolean {
    return this.connected;
  }

  identify(userId: string, displayName: string, role: UserRole): void {
    this.identity = { userId, displayName, role };
    if (this.connected) this.send({ type: 'auth:identify', ...this.identity });
    else this.connect();
  }

  updatePresence(tutorId: string, status: OnlineStatus): void {
    void apiFetch(`/api/v1/coach/tutors/${encodeURIComponent(tutorId)}/presence`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }).catch(() => undefined);
    this.send({ type: 'presence:update', tutorId, status });
  }

  joinRoom(roomId: string): void {
    this.joinedRooms.add(roomId);
    if (this.connected) this.send({ type: 'room:join', roomId });
    else this.connect();
  }

  leaveRoom(roomId: string): void {
    this.joinedRooms.delete(roomId);
    if (this.connected) this.send({ type: 'room:leave', roomId });
  }

  send(payload: RealtimePayload): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore send errors on closing socket
      }
    } else if (payload.type !== 'auth:identify' && !this.connected) {
      this.pendingMessages.push(payload);
      if (this.pendingMessages.length > 20) this.pendingMessages.shift();
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emitLocal(payload: RealtimePayload): void {
    for (const listener of this.listeners) listener(payload);
  }
}

export const realtime = new RealtimeClient();
