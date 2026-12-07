import "server-only";

/**
 * The one hook Session A calls. In logEvent (src/lib/workflows/engine.ts), after the insert:
 *
 *   void emitIntegrationEvent(lead, type, data);
 *
 * Never throws and never blocks on delivery; it only queues webhook deliveries when the business
 * has an endpoint subscribed to the matching event.
 */
export { emitIntegrationEvent } from "./webhooks";
