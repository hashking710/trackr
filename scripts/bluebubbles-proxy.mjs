/**
 * Runs on the Windows host (NOT in Docker) and relays HTTP requests to the
 * real BlueBubbles server on the LAN. Only needed if Docker's container
 * networking can't reach your LAN directly (a known Docker Desktop/WSL2
 * limitation on some Windows setups — confirmed to fail in bridge mode,
 * host mode, and host mode + WSL2 mirrored networking alike) — but
 * `host.docker.internal` reliably reaches the Windows host from any
 * container regardless, since that's Docker Desktop's own NAT bridge,
 * unrelated to the broken LAN path. This process sits in between:
 * container -> host.docker.internal:<port> (this script, on the host,
 * which CAN reach the LAN) -> your BlueBubbles server.
 *
 * Usage: BLUEBUBBLES_PROXY_TARGET=http://<bluebubbles-mac-ip>:1234 node scripts/bluebubbles-proxy.mjs
 */
import http from "node:http";

const TARGET = process.env.BLUEBUBBLES_PROXY_TARGET;
if (!TARGET) {
  console.error("BLUEBUBBLES_PROXY_TARGET not set, e.g. http://192.168.1.x:1234");
  process.exit(1);
}
const PORT = Number(process.env.BLUEBUBBLES_PROXY_PORT || 8091);

const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;

  const headers = { ...req.headers };
  delete headers.host;
  delete headers.connection;
  delete headers["content-length"];

  try {
    const upstream = await fetch(`${TARGET}${req.url}`, {
      method: req.method,
      headers,
      body: body && req.method !== "GET" && req.method !== "HEAD" ? body : undefined,
    });
    const respHeaders = Object.fromEntries(upstream.headers);
    delete respHeaders["content-encoding"]; // we already have the decoded body from fetch
    res.writeHead(upstream.status, respHeaders);
    res.end(Buffer.from(await upstream.arrayBuffer()));
  } catch (err) {
    console.error(`[bluebubbles-proxy] relay failed for ${req.method} ${req.url}:`, err.message);
    res.writeHead(502, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "proxy relay failed", message: err.message }));
  }
});

server.listen(PORT, () => {
  console.log(`[bluebubbles-proxy] relaying :${PORT} -> ${TARGET}`);
});
