# CV tailor

A personal Next.js app that tailors an existing CV to a job description using Vercel AI Gateway. Upload a PDF or DOCX, review the tailored text and identified gaps, edit, and download a Word document or print to PDF.

## Run locally

Requires Node.js 24+.

```bash
npm install
```

Create `.env.local` yourself in the project root:

```dotenv
AI_GATEWAY_API_KEY=your-vercel-ai-gateway-key
AI_GATEWAY_MODEL=google/gemini-2.5-flash
```

Keep the key server-side; never prefix it with `NEXT_PUBLIC_`. Optionally change `AI_GATEWAY_MODEL` to an available Gateway model supporting structured output.

```bash
npm run dev
```

Open http://localhost:3000. No Gemini-specific API key is needed. Ensure the Gateway account has model access and credits.

## Connection troubleshooting

The app reports specific authentication, billing, model-access, and rate-limit errors without exposing provider payloads or your key.

- **Not configured:** set `AI_GATEWAY_API_KEY` in the project root's `.env.local` (not inside `src`) and restart `npm run dev`. A variable exported in another terminal is not inherited by an already-running server.
- **Free-credit / credit-card restriction (HTTP 403):** the key is loaded and Gateway is reachable, but Vercel is blocking free-credit eligibility. Check billing and eligibility for the team that owns the key, or purchase Gateway credits. Replacing the environment variable does not fix an account restriction.
- **Authentication (HTTP 401):** use a Vercel AI Gateway key, not a Gemini API key.
- **Other access errors (HTTP 403):** check the key's model permissions and Gateway access policies.
- **Credits (HTTP 402) or rate limits (HTTP 429):** check the team's credits, spending limits, and usage.
- **Model not found (HTTP 404):** check `AI_GATEWAY_MODEL` uses an available `provider/model` ID with structured-output support.

See [Vercel's Gateway pricing and credit guidance](https://vercel.com/docs/ai-gateway/pricing). Account billing changes must be made in Vercel; the app cannot resolve them.

## Behaviour and limits

- Accepts PDF and modern Word `.docx`, up to 3 MB; not legacy `.doc`.
- PDFs must contain selectable text, be unencrypted, and have at most 20 pages. OCR is not included.
- CV and job description are each limited to 30,000 characters; the job description needs at least 50.
- The model can strengthen wording, reorganise content, and make reasonable interpretations of documented responsibilities. Interpretations must be flagged as "Assumption to review:" under "What changed". Concrete employment facts, qualifications, and skills must not be invented. Review and correct every assumption before applying.
- The **Preview / Edit** switch changes between the formatted CV and its source editor. Markdown formatting (headings, bold, italic, lists, and links) is automatic, with no separate format setting. Switching views preserves edits.
- Raw HTML is ignored, embedded images are shown as alt text only, and links are limited to HTTP(S), email, and telephone URLs.
- **Save Word** downloads a formatted DOCX. **Save PDF** opens the browser's print dialogue: choose Save as PDF and disable browser headers and footers. Both use the formatted draft and include your latest edits, even when saving from Edit view. Original uploaded layouts are not preserved.
- No database, file persistence, analytics, or browser storage. Reloading clears the current session. Uploads and extracted text are processed in server memory.
- Submitting a CV sends its extracted text and the job description through Vercel AI Gateway to the configured model provider; there is no separate consent checkbox. Their own retention policies apply; review those policies before sending personal data. Only upload documents you have permission to process.
- Application errors do not log document contents or full provider error payloads.

## Deployment

This MVP is intended for personal, trusted use. Production uses a shared password, not individual accounts or durable rate limiting. Use a strong random password, configure Vercel Firewall rate limits for `/api/auth/login` and `/api/tailor` where available, and set AI Gateway spending limits. Do not offer this as a public upload service without isolated document parsing and resource limits.

For Vercel, use a Node.js 24+ runtime and set these server-side environment variables in **Project Settings → Environment Variables** for both **Production** and **Preview**:

- `APP_PASSWORD`: a strong random password for signing in. Generate one with a password manager.
- `SESSION_SECRET`: a separate 32-byte random secret in hex. Generate it with `openssl rand -hex 32`.
- `AI_GATEWAY_API_KEY` and, optionally, `AI_GATEWAY_MODEL`: the same Gateway settings used locally.

Do not use a `NEXT_PUBLIC_` prefix. Redeploy after adding or changing the variables. Missing authentication configuration blocks access in production; ordinary local `npm run dev` remains open. Production sessions expire after eight hours. Signing out clears the current browser's cookie; to invalidate all sessions, rotate the password or session secret and redeploy. Protect or remove any older public deployments created before the password gate was added.

The generation endpoint has a 90-second maximum duration and a 75-second AI timeout. Hosting-plan request-size and duration limits still apply.

## Validation

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Tests use a mocked AI provider; they do not send CVs to external services or spend credits. A live generation requires your own Gateway key.
