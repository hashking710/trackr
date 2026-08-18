import type { Carrier, TrackingClient } from "../types.js";
import type { createTrackingMoreClient } from "./trackingmore.js";

type TrackingMoreClient = ReturnType<typeof createTrackingMoreClient>;

const clients = new Map<Carrier, TrackingClient>();
let trackingMoreClient: TrackingMoreClient | null = null;

export function registerCarrierClient(client: TrackingClient): void {
  clients.set(client.carrier, client);
}

export function getCarrierClient(carrier: Carrier): TrackingClient {
  const client = clients.get(carrier);
  if (!client) {
    throw new Error(`No client registered for carrier "${carrier}" (missing API credentials?)`);
  }
  return client;
}

export function registeredCarriers(): Carrier[] {
  return [...clients.keys()];
}

export function registerTrackingMoreClient(client: TrackingMoreClient): void {
  trackingMoreClient = client;
}

export function getTrackingMoreClient(): TrackingMoreClient {
  if (!trackingMoreClient) {
    throw new Error("TrackingMore client not registered (missing TRACKINGMORE_API_KEY?)");
  }
  return trackingMoreClient;
}
