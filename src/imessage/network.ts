import os from "node:os";
import { config } from "../config.js";

/** Lower = preferred. Ranks real home-LAN ranges above VPN/CGNAT virtual
 * adapters (Hamachi/Radmin use 25.0.0.0/8 and 26.0.0.0/8, Tailscale uses
 * 100.64.0.0/10) which often can't actually route back from another device
 * on the physical LAN. */
function rankIp(ip: string): number {
  if (ip.startsWith("192.168.")) return 0;
  if (ip.startsWith("10.")) return 1;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(ip)) return 2;
  return 3;
}

/** Best-guess LAN IPv4 address this machine can be reached at, for the
 * BlueBubbles server (usually a different machine) to send webhooks to.
 * Multiple network adapters (VPNs especially) make this a guess — override
 * with BLUEBUBBLES_CALLBACK_HOST if it picks the wrong one. */
function detectLanIp(): string | null {
  const candidates: string[] = [];
  for (const addrs of Object.values(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) candidates.push(addr.address);
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => rankIp(a) - rankIp(b));
  return candidates[0];
}

export function webhookCallbackUrl(): string {
  const host = config.bluebubbles.callbackHost ?? detectLanIp();
  if (!host) {
    throw new Error(
      "Couldn't auto-detect a LAN IP for the BlueBubbles webhook callback; set BLUEBUBBLES_CALLBACK_HOST explicitly",
    );
  }
  return `http://${host}:${config.bluebubbles.webhookPort}${config.bluebubbles.webhookPath}`;
}
