import { ResponsePolicy } from "../core/Element";
import { HttpError } from "../core/errors";

/**
 * Decodes the response consistently for cached and uncached requests.
 *
 * @param response - Response returned by fetch
 * @param policy - Opt-in HTTP semantics or historical JSON behavior
 * @returns The decoded body, or undefined for a successful empty response
 */
export async function readResponse (response: Response, policy: ResponsePolicy = "legacy"): Promise<unknown> {
    if (policy === "legacy") return response.json();
    if (!response.ok) throw new HttpError(response.status, response.statusText);
    if (response.status === 204 || response.status === 205) return undefined;
    return response.json();
}
