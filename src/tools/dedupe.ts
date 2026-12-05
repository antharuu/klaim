import { CancelToken, createCancelToken } from "./cancelToken";

type InFlight = {
    promise: Promise<unknown>;
    token: CancelToken;
    subscribers: number;
    settled: boolean;
};

const inFlightRequests = new Map<string, InFlight>();

/**
 * Shares an in-flight request without sharing the cancellation of its callers.
 *
 * @param key - Identity of the effective GET request
 * @param caller - Cancellation token of this subscriber
 * @param run - Starts the shared operation with its own cancellation token
 * @returns The result for this caller
 */
export function dedupe<T> (
    key: string,
    caller: CancelToken | undefined,
    run: (token: CancelToken) => Promise<T>
): Promise<T> {
    caller?.assertActive();
    let entry = inFlightRequests.get(key);

    if (!entry) {
        const token = createCancelToken(() => new Error("All callers cancelled"));
        const shared: InFlight = {
            token,
            subscribers: 0,
            settled: false,
            promise: run(token).finally(() => {
                shared.settled = true;
                if (inFlightRequests.get(key) === shared) inFlightRequests.delete(key);
            })
        };
        inFlightRequests.set(key, shared);
        entry = shared;
    }

    const shared = entry;
    shared.subscribers++;
    caller?.bindAbort(reason => {
        if (shared.settled) return;
        if (--shared.subscribers === 0) {
            if (inFlightRequests.get(key) === shared) inFlightRequests.delete(key);
            shared.token.cancel(reason);
        }
    });
    const data = shared.promise as Promise<T>;
    return (caller ? Promise.race([ data, caller.whenCancelled() ]) : data)
        .finally(() => caller?.bindAbort(undefined));
}

/** Clears the in-flight registry between test runs. */
export function clearInFlightRequests (): void {
    inFlightRequests.clear();
}
