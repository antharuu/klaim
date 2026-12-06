#!/usr/bin/env bash
set -euo pipefail
stage="$(cd "${1:?pass the staged JSR directory}" && pwd)"
(
    cd "$stage"
    deno publish --dry-run --sloppy-imports
)
consumer="$(mktemp "$stage/../klaim-consumer.XXXXXX.ts")"
trap 'rm -f -- "$consumer"' EXIT
cat > "$consumer" <<'TS'
import { Api, Klaim, Route } from "./jsr/mod.ts";
Api.create("smoke", "https://example.invalid", () => Route.get("list", "/items"));
globalThis.fetch = async (input) => {
    if (String(input) !== "https://example.invalid/items") throw new Error(String(input));
    return Response.json({ ok: true });
};
if (!(await Klaim.smoke.list()).ok) throw new Error("Klaim request failed");
TS
deno run --config "$stage/deno.json" --sloppy-imports --check "$consumer"
