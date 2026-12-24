
const http = require("node:http");
const crypto = require("node:crypto");

const PORT = process.env.PORT || 10000;
const BIN_ID = process.env.JSONBIN_BIN_ID;
const ACCESS_KEY = process.env.JSONBIN_ACCESS_KEY;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
const ALLOWED_ORIGIN =
  process.env.ALLOWED_ORIGIN || "https://poriyaa154-lgtm.github.io";

const json = (res, status, data) => {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Ticket-Token",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
  });
  res.end(JSON.stringify(data));
};

async function readTickets() {
  const r = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}`, {
    headers: { "X-Access-Key": ACCESS_KEY }
  });
  if (!r.ok) throw new Error("JSONBin read failed");
  const data = await r.json();
  return data.record || data;
}

async function saveTickets(data) {
  const r = await fetch(`https://api.jsonbin.io/v3/b/${BIN_ID}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Access-Key": ACCESS_KEY
    },
    body: JSON.stringify(data)
  });
  if (!r.ok) throw new Error("JSONBin update failed");
}

function getBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", chunk => {
      raw += chunk;
      if (raw.length > 20000) reject(new Error("Too large"));
    });
    req.on("end", () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error("Invalid JSON")); }
    });
    req.on("error", reject);
  });
}

function cleanTicket(t) {
  const { tokenHash, ...safe } = t;
  return safe;
}

const server = http.createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Ticket-Token",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS"
    });
    return res.end();
  }

  try {
    if (!BIN_ID || !ACCESS_KEY || !ADMIN_PASSWORD) {
      return json(res, 500, { error: "Server settings are incomplete" });
    }

    const url = new URL(req.url, "http://localhost");

    if (url.pathname === "/health" && req.method === "GET") {
      return json(res, 200, { ok: true, service: "SMG NETWORK Tickets" });
    }

    // Player creates a ticket
    if (url.pathname === "/api/tickets" && req.method === "POST") {
      const body = await getBody(req);
      const username = String(body.username || "").trim().slice(0, 40);
      const subject = String(body.subject || "").trim().slice(0, 100);
      const message = String(body.message || "").trim().slice(0, 3000);

      if (!username || !subject || !message) {
        return json(res, 400, { error: "Please fill in all fields" });
      }

      const data = await readTickets();
      data.tickets = Array.isArray(data.tickets) ? data.tickets : [];

      const ticketToken = crypto.randomBytes(32).toString("hex");
      const ticket = {
        id: crypto.randomUUID(),
        username,
        subject,
        message,
        replies: [],
        status: "open",
        createdAt: new Date().toISOString(),
        tokenHash: crypto.createHash("sha256").update(ticketToken).digest("hex")
      };

      data.tickets.push(ticket);
      await saveTickets(data);

      return json(res, 201, {
        ticketId: ticket.id,
        ticketToken,
        message: "Ticket created"
      });
    }

    // Player reads only their own ticket
    const playerMatch = url.pathname.match(/^\/api\/tickets\/([a-f0-9-]+)$/i);
    if (playerMatch && req.method === "GET") {
      const token = req.headers["x-ticket-token"] || "";
      const hash = crypto.createHash("sha256").update(token).digest("hex");
      const data = await readTickets();
      const ticket = (data.tickets || []).find(t => t.id === playerMatch[1]);

      if (!ticket || !token || ticket.tokenHash !== hash) {
        return json(res, 403, { error: "Access denied" });
      }
      return json(res, 200, cleanTicket(ticket));
    }

    // Admin reads all tickets
    if (url.pathname === "/api/admin/tickets" && req.method === "GET") {
      if (req.headers.authorization !== `Bearer ${ADMIN_PASSWORD}`) {
        return json(res, 401, { error: "Unauthorized" });
      }
      const data = await readTickets();
      return json(res, 200, (data.tickets || []).map(cleanTicket));
    }

    // Admin replies to a ticket
    const replyMatch = url.pathname.match(/^\/api\/admin\/tickets\/([a-f0-9-]+)\/reply$/i);
    if (replyMatch && req.method === "POST") {
      if (req.headers.authorization !== `Bearer ${ADMIN_PASSWORD}`) {
        return json(res, 401, { error: "Unauthorized" });
      }

      const body = await getBody(req);
      const message = String(body.message || "").trim().slice(0, 3000);
      if (!message) return json(res, 400, { error: "Reply is empty" });

      const data = await readTickets();
      const ticket = (data.tickets || []).find(t => t.id === replyMatch[1]);
      if (!ticket) return json(res, 404, { error: "Ticket not found" });

      ticket.replies = ticket.replies || [];
      ticket.replies.push({
        message,
        from: "SMG NETWORK Support",
        createdAt: new Date().toISOString()
      });
      ticket.status = "answered";

      await saveTickets(data);
      return json(res, 200, { ok: true });
    }

    return json(res, 404, { error: "Not found" });
  } catch (error) {
    return json(res, 500, { error: "Server error. Check server settings." });
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log("SMG NETWORK ticket server is running");
});
