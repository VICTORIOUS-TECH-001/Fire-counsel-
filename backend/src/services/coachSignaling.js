// Lightweight WebSocket relay for the Study Coach / Tutor community:
// WebRTC call signalling, shared study-pad notes, typing indicators and
// online presence. Runs on the same Fire Counsel HTTP server at /ws and
// authenticates connections with a short-lived HMAC ticket issued by
// /api/v1/coach/signaling-ticket (the shared student Firebase session).
import crypto from "node:crypto";
import { WebSocketServer } from "ws";

const SECRET =
  String(process.env.PAYMENT_SIGNING_SECRET || "").trim() || "fire-counsel-coach-signaling";

export function createCoachTicket(uid, ttlMs = 60_000) {
  const payload = Buffer.from(JSON.stringify({ uid, exp: Date.now() + ttlMs })).toString("base64url");
  const sig = crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyCoachTicket(ticket) {
  try {
    const [payload, sig] = String(ticket || "").split(".");
    if (!payload || !sig) return null;
    const expected = crypto.createHmac("sha256", SECRET).update(payload).digest("base64url");
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.uid || Number(data.exp) < Date.now()) return null;
    return String(data.uid);
  } catch {
    return null;
  }
}

export function attachCoachSignaling(server, { path = "/ws" } = {}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  const rooms = new Map();
  const clients = new Set();

  const sendJson = (ws, payload) => {
    if (ws.readyState === 1) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore closed sockets
      }
    }
  };

  const broadcastPresence = () => {
    const tutors = [];
    for (const client of clients) {
      if (client.identity?.status && client.identity?.status !== "offline") {
        tutors.push({ tutorId: client.uid, status: client.identity.status });
      }
    }
    for (const client of clients) {
      sendJson(client, { type: "presence:snapshot", tutors });
    }
  };

  const leaveRooms = (ws) => {
    for (const roomId of ws.rooms || []) {
      const members = rooms.get(roomId);
      if (!members) continue;
      members.delete(ws);
      for (const peer of members) {
        sendJson(peer, {
          type: "call:leave",
          roomId,
          fromUserId: ws.uid,
          fromName: ws.identity?.displayName || "Member",
          fromRole: ws.identity?.role || "student"
        });
      }
      if (members.size === 0) rooms.delete(roomId);
    }
    ws.rooms?.clear();
  };

  server.on("upgrade", (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url || "/", "http://localhost");
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== path) return; // leave other upgrade handlers alone
    const uid = verifyCoachTicket(url.searchParams.get("ticket"));
    if (!uid) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.uid = uid;
      ws.identity = { userId: uid, displayName: "", role: "student", status: "offline" };
      ws.rooms = new Set();
      clients.add(ws);
      sendJson(ws, { type: "ws:connected" });
      broadcastPresence();

      ws.on("message", (raw) => {
        let msg;
        try {
          msg = JSON.parse(String(raw));
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object") return;
        const envelope = {
          ...msg,
          fromUserId: uid,
          fromName: ws.identity.displayName,
          fromRole: ws.identity.role
        };

        if (msg.type === "auth:identify") {
          ws.identity = {
            ...ws.identity,
            displayName: String(msg.displayName || "").slice(0, 80),
            role: msg.role === "tutor" ? "tutor" : "student"
          };
          broadcastPresence();
          return;
        }

        if (msg.type === "presence:update") {
          ws.identity.status = ["online", "in_call", "offline"].includes(msg.status)
            ? msg.status
            : "offline";
          broadcastPresence();
          return;
        }

        const roomId = typeof msg.roomId === "string" ? msg.roomId.slice(0, 128) : "";
        if (msg.type === "room:join" && roomId) {
          if (!ws.rooms.has(roomId)) {
            const members = rooms.get(roomId) || new Set();
            members.add(ws);
            rooms.set(roomId, members);
            ws.rooms.add(roomId);
            sendJson(ws, {
              type: "room:peers",
              roomId,
              peers: Array.from(members).map((m) => m.uid)
            });
            for (const peer of members) {
              if (peer !== ws) {
                sendJson(peer, { ...envelope, type: "call:join", roomId });
              }
            }
          }
          return;
        }

        if (msg.type === "room:leave" && roomId) {
          const members = rooms.get(roomId);
          if (members) {
            members.delete(ws);
            ws.rooms.delete(roomId);
            for (const peer of members) sendJson(peer, { ...envelope, type: "call:leave", roomId });
            if (members.size === 0) rooms.delete(roomId);
          }
          return;
        }

        if (roomId) {
          const members = rooms.get(roomId);
          if (!members || !members.has(ws)) return;
          for (const peer of members) {
            if (peer !== ws) sendJson(peer, envelope);
          }
        }
      });

      ws.on("close", () => {
        clients.delete(ws);
        leaveRooms(ws);
        broadcastPresence();
      });
    });
  });

  return wss;
}
