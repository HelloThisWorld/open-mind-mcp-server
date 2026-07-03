import type { OpenMindArtifact } from "./artifact-types.js";

/**
 * Embedded copies of the demo artifacts shipped in
 * examples/sample-open-mind-artifacts/.
 *
 * They keep the server usable when no artifacts directory is available
 * (e.g. when installed as a dependency) and give tests a filesystem-free
 * fixture. A loader test asserts the two copies stay in sync.
 *
 * DEMO DATA: these artifacts describe "acme-orders", a fictional order
 * processing service, and were hand-written to look like real Open Mind
 * output. They are not generated from a real codebase.
 */
export const sampleArtifacts: OpenMindArtifact[] = [
  {
    id: "glossary-acme-orders",
    type: "glossary",
    title: "Domain glossary for acme-orders",
    sourceRepo: "github.com/acme/acme-orders",
    generatedAt: "2026-06-28T14:12:00Z",
    generator: "open-mind@0.4.2 (demo output)",
    entries: [
      {
        term: "IdempotencyKey",
        aliases: ["idempotency key", "Idempotency-Key header"],
        definition:
          "A client-supplied unique key sent on order creation requests. The API stores the key together with the first response and replays that response for repeated submissions, preventing duplicate orders.",
        evidence: [
          {
            filePath: "src/api/middleware/idempotency.ts",
            startLine: 12,
            endLine: 19,
            snippet:
              'const key = req.header("Idempotency-Key");\nif (key && (await keyStore.has(key))) {\n  return res.status(200).json(await keyStore.getResponse(key));\n}',
            confidence: 0.95,
          },
        ],
      },
      {
        term: "OrderLedger",
        aliases: ["ledger"],
        definition:
          "An append-only record of every order state transition. Ledger rows are inserted and never updated or deleted; corrections are written as new compensating entries.",
        evidence: [
          {
            filePath: "src/ledger/order-ledger.ts",
            startLine: 8,
            endLine: 14,
            snippet:
              "/** Append-only: rows are inserted, never mutated. */\nexport async function appendTransition(entry: LedgerEntry): Promise<void> {",
            confidence: 0.9,
          },
        ],
      },
      {
        term: "RetryPolicy",
        aliases: ["retry policy", "backoff policy"],
        definition:
          "The exponential backoff schedule used when webhook deliveries fail: five attempts with delays of 1s, 4s, 16s, 64s and 256s, after which the event is parked in the dead-letter queue.",
        evidence: [
          {
            filePath: "src/webhooks/retry-policy.ts",
            startLine: 6,
            endLine: 11,
            snippet:
              "export const RETRY_DELAYS_MS = [1_000, 4_000, 16_000, 64_000, 256_000];\nexport const MAX_ATTEMPTS = RETRY_DELAYS_MS.length;",
            confidence: 0.92,
          },
        ],
      },
      {
        term: "FulfillmentHold",
        aliases: ["hold state"],
        definition:
          "An order state entered when inventory reservation fails. Held orders are re-checked by a scheduled job every 10 minutes and either released to fulfillment or cancelled after 24 hours.",
        evidence: [
          {
            filePath: "src/orders/states.ts",
            startLine: 21,
            endLine: 27,
            snippet:
              'FULFILLMENT_HOLD = "fulfillment_hold", // inventory reservation failed; retried by cron',
            confidence: 0.85,
          },
          {
            filePath: "src/jobs/release-holds.ts",
            startLine: 14,
            endLine: 18,
            snippet: 'schedule.every("10 minutes").run(releaseExpiredHolds);',
            confidence: 0.8,
          },
        ],
      },
    ],
  },
  {
    id: "architecture-acme-orders",
    type: "architecture",
    title: "Architecture summary for acme-orders",
    sourceRepo: "github.com/acme/acme-orders",
    generatedAt: "2026-06-28T14:12:00Z",
    generator: "open-mind@0.4.2 (demo output)",
    components: [
      {
        name: "OrderApi",
        summary:
          "HTTP entry point for order operations. Validates request payloads, enforces idempotency via the Idempotency-Key header, and enqueues accepted orders onto the OrderQueue instead of processing them inline.",
        responsibilities: [
          "Validate order payloads against the OpenAPI schema",
          "Enforce idempotency via the Idempotency-Key header",
          "Enqueue accepted orders onto the OrderQueue",
        ],
        dependsOn: ["OrderQueue"],
        evidence: [
          {
            filePath: "src/api/order-api.ts",
            startLine: 31,
            endLine: 38,
            snippet:
              'router.post("/orders", idempotency, validate(orderSchema), enqueueOrder);',
            confidence: 0.93,
          },
        ],
      },
      {
        name: "OrderQueue",
        summary:
          "Durable queue built on Redis Streams that decouples order intake from processing. Consumers acknowledge a message only after the OrderLedger write for that order has committed.",
        responsibilities: [
          "Buffer accepted orders durably between intake and processing",
          "Guarantee at-least-once delivery to order consumers",
        ],
        dependsOn: [],
        evidence: [
          {
            filePath: "src/queue/order-queue.ts",
            startLine: 24,
            endLine: 27,
            snippet: 'await redis.xadd(STREAM_KEY, "*", "order", serialize(order));',
            confidence: 0.9,
          },
        ],
      },
      {
        name: "PaymentGateway",
        summary:
          "Adapter around the external payment provider. It forwards tokenized payment intents to the provider and never persists raw payment details; only opaque intent identifiers are handled by this service.",
        responsibilities: [
          "Capture tokenized payment intents through the provider SDK",
          "Translate provider errors into domain errors",
        ],
        dependsOn: [],
        evidence: [
          {
            filePath: "src/payments/payment-gateway.ts",
            startLine: 33,
            endLine: 36,
            snippet: "const capture = await provider.captureIntent(order.paymentIntentId);",
            confidence: 0.9,
          },
        ],
      },
      {
        name: "WebhookDispatcher",
        summary:
          "Delivers order lifecycle events to subscriber endpoints and retries failed deliveries with exponential backoff as defined by the RetryPolicy. Exhausted events are parked in the dead-letter queue.",
        responsibilities: [
          "Deliver order events to registered subscriber endpoints",
          "Apply the RetryPolicy backoff schedule to failed deliveries",
          "Park exhausted events in the dead-letter queue",
        ],
        dependsOn: ["OrderQueue"],
        evidence: [
          {
            filePath: "src/webhooks/webhook-dispatcher.ts",
            startLine: 18,
            endLine: 25,
            snippet:
              "const delay = RETRY_DELAYS_MS[attempt];\nif (delay === undefined) {\n  return deadLetter.park(event);\n}\nawait scheduler.enqueue(event, delay);",
            confidence: 0.94,
          },
        ],
      },
      {
        name: "InventoryService",
        summary:
          "Reserves stock when an order is accepted and releases reservations when an order is cancelled or parked in FulfillmentHold.",
        responsibilities: [
          "Reserve stock for accepted orders",
          "Release reservations on cancellation or hold expiry",
        ],
        dependsOn: [],
        evidence: [
          {
            filePath: "src/inventory/inventory-service.ts",
            startLine: 19,
            endLine: 23,
            snippet: "async reserve(items: OrderItem[]): Promise<Reservation> {",
            confidence: 0.88,
          },
        ],
      },
    ],
  },
  {
    id: "flow-maps-acme-orders",
    type: "flow_map",
    title: "Key flows in acme-orders",
    sourceRepo: "github.com/acme/acme-orders",
    generatedAt: "2026-06-28T14:12:00Z",
    generator: "open-mind@0.4.2 (demo output)",
    flows: [
      {
        name: "order_checkout_flow",
        summary: "Path of an order from HTTP submission to fulfillment handoff.",
        steps: [
          {
            order: 1,
            description:
              "OrderApi validates the payload and checks the Idempotency-Key before accepting the order.",
            evidence: [
              {
                filePath: "src/api/order-api.ts",
                startLine: 31,
                endLine: 38,
                snippet:
                  'router.post("/orders", idempotency, validate(orderSchema), enqueueOrder);',
                confidence: 0.93,
              },
            ],
          },
          {
            order: 2,
            description: "The accepted order is appended to the OrderQueue on Redis Streams.",
            evidence: [
              {
                filePath: "src/queue/order-queue.ts",
                startLine: 24,
                endLine: 27,
                snippet: 'await redis.xadd(STREAM_KEY, "*", "order", serialize(order));',
                confidence: 0.9,
              },
            ],
          },
          {
            order: 3,
            description: "A queue consumer reserves inventory through the InventoryService.",
            evidence: [
              {
                filePath: "src/workers/order-consumer.ts",
                startLine: 42,
                endLine: 47,
                snippet: "const reservation = await inventory.reserve(order.items);",
                confidence: 0.88,
              },
            ],
          },
          {
            order: 4,
            description: "PaymentGateway captures the tokenized payment intent for the order.",
            evidence: [
              {
                filePath: "src/payments/payment-gateway.ts",
                startLine: 33,
                endLine: 36,
                snippet: "const capture = await provider.captureIntent(order.paymentIntentId);",
                confidence: 0.9,
              },
            ],
          },
          {
            order: 5,
            description:
              "The state transition is appended to the OrderLedger and an order.confirmed event is handed to the WebhookDispatcher.",
            evidence: [
              {
                filePath: "src/ledger/order-ledger.ts",
                startLine: 22,
                endLine: 26,
                snippet: 'await appendTransition({ orderId, state: "confirmed" });',
                confidence: 0.87,
              },
              {
                filePath: "src/webhooks/webhook-dispatcher.ts",
                startLine: 41,
                endLine: 43,
                snippet: 'dispatcher.publish("order.confirmed", order);',
                confidence: 0.85,
              },
            ],
          },
        ],
      },
      {
        name: "webhook_delivery_flow",
        summary:
          "How order events reach subscriber endpoints, including retries with exponential backoff and dead-letter handling.",
        steps: [
          {
            order: 1,
            description: "WebhookDispatcher pops the next pending event from the delivery queue.",
            evidence: [
              {
                filePath: "src/webhooks/webhook-dispatcher.ts",
                startLine: 12,
                endLine: 15,
                snippet: "const event = await queue.nextPending();",
                confidence: 0.9,
              },
            ],
          },
          {
            order: 2,
            description:
              "The event is POSTed to every registered subscriber endpoint with an HMAC signature header.",
            evidence: [
              {
                filePath: "src/webhooks/delivery.ts",
                startLine: 27,
                endLine: 33,
                snippet:
                  'await fetch(subscriber.url, { method: "POST", headers: sign(payload), body: payload });',
                confidence: 0.86,
              },
            ],
          },
          {
            order: 3,
            description:
              "Failed deliveries are rescheduled using the RetryPolicy delays; after the final attempt the event is parked in the dead-letter queue.",
            evidence: [
              {
                filePath: "src/webhooks/webhook-dispatcher.ts",
                startLine: 18,
                endLine: 25,
                snippet:
                  "const delay = RETRY_DELAYS_MS[attempt];\nif (delay === undefined) {\n  return deadLetter.park(event);\n}\nawait scheduler.enqueue(event, delay);",
                confidence: 0.94,
              },
            ],
          },
        ],
      },
    ],
  },
];
