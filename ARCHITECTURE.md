# Architecture

## Diagram
```mermaid
flowchart LR
  Client --> API --> Store[(In-memory store)]
  Worker[Dispatch loop, 500 ms] <--> Store
  API -->|SSE| Customer
```

## Data model
riders, restaurants, customers, orders, offers, idempotency keys, processed events.

## Trade-offs
- One process keeps assignment atomic, but state is lost on restart and it cannot scale out.
- Dispatch scans all orders and riders. Redis GEO and a real queue would replace this.
