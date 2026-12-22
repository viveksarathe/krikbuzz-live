# Decision log

- Locked: React/Vite, JavaScript ESM, Node/Express, PostgreSQL via pg, native ws, Redis/BullMQ, Sarvam AI, Docker/AWS.
- Stage 0 defaults: Node 24, Express 5, Vite 7, React 19, Tailwind 4; local loopback only, Postgres 17 and Redis 7 images, readiness separate from exact health response. Version selections are implementation defaults, not organizer requirements.
- Stage 0 uses explicit JS ESM code, no ORM and no TypeScript.
- Pending: organizer exact payload schemas, first-over window, partial-over scoring, provider quota, deployment domain and actual infrastructure limits. See master spec.
