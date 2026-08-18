import { registerCarrierClient, registerTrackingMoreClient } from "./registry.js";
import { createUspsClient } from "./usps.js";
import { createUpsClient } from "./ups.js";
import { createFedexClient } from "./fedex.js";
import { createTrackingMoreClient } from "./trackingmore.js";

/** Registers a client for each backend that has credentials configured; skips (and warns on) the rest. */
export function registerConfiguredCarriers(): void {
  for (const create of [createUspsClient, createUpsClient, createFedexClient]) {
    try {
      registerCarrierClient(create());
    } catch (err) {
      console.warn(`[carriers] skipping registration: ${(err as Error).message}`);
    }
  }

  try {
    registerTrackingMoreClient(createTrackingMoreClient());
  } catch (err) {
    console.warn(`[carriers] skipping trackingmore registration: ${(err as Error).message}`);
  }
}
