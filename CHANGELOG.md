# Changelog

## 2.1.0

- Keep the existing route calling syntax and resolve grouped APIs by their actual paths. Exact duplicate definitions warn before being replaced; ambiguous short registry lookups list the full alternatives.
- Cancel a caller of a shared GET without cancelling callers that still need the response. GET requests with a supplied AbortSignal are executed separately.
- Opt into HTTP status-aware handling with `.withResponsePolicy("http")`. It supports no-content responses, excludes failed responses and writes from caching, and gives status-aware errors and retries without changing the historical default.
- Refresh the runtime and TypeScript checks for installed ESM and CommonJS consumers.
