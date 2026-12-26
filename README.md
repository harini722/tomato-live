# Tomato Live
Order dispatch and live tracking backend.

## Setup
    npm install
    cp .env.example .env
    npm run dev

## Feature status
Working: M1 (tokens and roles), M2, M4, M5, M6, rate limit on support.
Partial: M3 (in-memory, not Redis GEO), M7 (rule-based, no LLM), /docs (paths only).
Not done: database, separate queue, race tests, simulator.

## Test logins
Created by POST /api/eval/actors. Admin: POST /api/auth/admin.

## AI usage log
- Claude (AI) wrote the initial backend code, smoke test and docs.
- I pushed the code to GitHub and deployed it on Render.

