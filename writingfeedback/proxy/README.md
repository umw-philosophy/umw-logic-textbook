# Relay for Argument Feedback and the Logic Tutor

A Cloudflare Worker that holds the nebulaONE key and forwards only the two apps' own requests to the gateway. See `docs/WRITING_FEEDBACK_APP_PLAN.md`, "The relay." It stores nothing and logs no request bodies.

## What it accepts

`POST /v1/feedback` with JSON `{classCode, task, ...}`. The tasks are `ping` (a one-word test call), `reconstruct`, `diagnose`, and `followup`. Any other task is refused.

`POST /v1/tutor` with JSON `{classCode, session, conversation}` for the Logic Tutor (`logictutor/`). `conversation` is `{chapter, mode, exerciseId, messages}`; the relay adds the instructions, the chapter's text, and the exercise's solution. `session` is a random ID for one conversation, used only for the rate limit.

`GET /` is a health check.

Limits: allowed browser origins only (`ALLOWED_ORIGINS`), a valid class code, 60 KB per request. `/v1/feedback` takes 10 requests per minute per IP. `/v1/tutor` takes 10 per minute per conversation and 150 per minute per IP, because a class on campus wifi can share one IP.

## Deploy (from your own Terminal)

Needs Node.js (`node -v`; if missing, install the LTS from nodejs.org) and a free Cloudflare account.

```
cd /Users/michaelreno/Projects/umw-logic-textbook/writingfeedback/proxy
npx wrangler login          # opens the browser to sign in to Cloudflare
npx wrangler deploy         # first time: asks you to choose a workers.dev subdomain; prints the Worker URL
npx wrangler secret put NEBULA_KEY     # paste the nebulaONE key (hidden)
npx wrangler secret put GATEWAY_URL    # paste the gateway's /anthropic/v1/messages URL
npx wrangler secret put CLASS_CODES    # e.g. a test code; later one per section, comma-separated
bash test-relay.sh https://umw-argument-feedback.<subdomain>.workers.dev
```

After a change to the relay, to `feedback-prompts.js`, or to `logictutor/tutor-core.js`, `tutor-prompts.js`, `tutor-index.js`, or `tutor-book.js`, run `npx wrangler deploy` again. The secrets stay in place.

Each `secret put` redeploys the Worker, so no second `deploy` is needed. Rotate class codes by running `secret put CLASS_CODES` again.

## Remove

`npx wrangler delete` removes the Worker and its secrets.
