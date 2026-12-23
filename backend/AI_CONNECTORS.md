# Student AI and Admin Studio provider separation

Student chat and the Examiner use **one writer only: Victorious Tech AI**. This is intentionally an allowlist, not a priority order. Old `AI_WRITER_PROVIDER_ORDER`, `GEMINI_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY`, and `OPENROUTER_API_KEY` values cannot add a student writer or be used as fallback credentials.

## Student engine configuration

Set these privately on the API service that serves the website. Never put provider credentials in browser code, chat, Git, Neon rows, or public deployment files.

| Setting | Use |
| --- | --- |
| `AI_API_KEY` | Victorious Tech AI secret; `VICTORIOUS_API_KEY` is an explicit alias. The literal `$VICTORIOUS_API_KEY`/`${VICTORIOUS_API_KEY}` form is resolved by the backend if a deployment platform stores references literally. |
| `AI_BASE_URL` | Defaults to `https://new-engine.victorioustechaistudio.workers.dev/v1`. Must be a public HTTPS OpenAI-compatible base URL. |
| `AI_DEFAULT_MODEL` | Defaults to `auto`. |

The backend sends the model and the existing Fire Counsel Ai prompts, evidence, and conversation messages to `/chat/completions`; the key is sent in an authorization header. A Victorious error is returned as an error; the student request never routes around it to another AI provider. A deployment missing the Victorious key does not become usable by adding Gemini/Groq/DeepSeek/OpenRouter credentials.

## Student web retrieval

Optional external retrieval is separate from writing. Supported retrieval sources are Tavily, Brave Search, and SerpAPI. Gemini grounding is not a student retrieval option. Search results are untrusted evidence; failed search is not silently represented as a completed, sourced search. Configure only the retrieval credentials actually intended for student use:

- `TAVILY_API_KEY`, optional `TAVILY_SEARCH_DEPTH` / `TAVILY_MAX_RESULTS`
- `BRAVE_SEARCH_API_KEY`, optional `BRAVE_MAX_RESULTS`
- `SERPAPI_API_KEY`, optional `SERPAPI_MAX_RESULTS`

Search providers may fail over to one another; none can write the final student answer. Search access, provider limits, and billing are independent of Victorious Tech AI.

## Admin Studio providers

Admin Studio uses its own provider configuration, separate from the student engine:

- `ADMIN_GEMINI_API_KEY` and `ADMIN_GEMINI_MODELS` for admin document processing and scan OCR.
- `ADMIN_CLOUDFLARE_ACCOUNT_ID`, `ADMIN_CLOUDFLARE_API_TOKEN`, and optional `ADMIN_CLOUDFLARE_MODEL` for admin text processing.
- Optional distinct `ADMIN_GROQ_API_KEY`, `ADMIN_GROQ_MODELS`, and `ADMIN_GROQ_TOKENS_PER_MINUTE` for admin text processing.
- `OCR_SPACE_API_KEY` for the existing eligible OCR fallback and Examiner answer-scan OCR.

Admin credentials must not be reused as student credentials or vice versa. Admin Gemini remains available; removing student Gemini does not remove the Admin Studio Gemini integration. Admin-only processing details and deployment steps are in [WORKSTATION.md](./WORKSTATION.md).

## Reliability and privacy

- Student chat and Examiner share the same Victorious key/base/model configuration. The student key remains server-side and provider status responses do not expose its value.
- The backend retains its existing request deadlines, response validation, source checks, quotas, and failure accounting. An upstream failure does not produce a fabricated answer or successful exam state.
- Original Examiner scans and review safeguards are unchanged. OCR uncertainty remains evidence for human review, not proof that a transcription is correct.
- Automated tests use synthetic credentials and provider replies; they do not test live provider availability, quota, deployment configuration, or billing.
