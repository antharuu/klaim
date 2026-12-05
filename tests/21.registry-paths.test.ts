import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {Api, Group, Klaim, Registry, Route} from "../src";

beforeEach(() => Registry.i.reset());
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    Registry.i.reset();
});

describe("API paths", () => {
    it("resolves exact paths and explains ambiguous short names", async () => {
        const fetch = vi.fn(async (url: string) => Response.json(url));
        vi.stubGlobal("fetch", fetch);
        for (const [group, host] of [["one", "one.example.invalid"], ["two", "two.example.invalid"]]) {
            Group.create(group, () => {
                Api.create("service", `https://${host}`, () => Route.get("info", "info"));
            });
        }
        expect(Registry.i.getApi("two.service")?.url).toBe("https://two.example.invalid");
        expect(() => Registry.i.getApi("service")).toThrow("one.service, two.service");
        await expect(Klaim.one.service.info()).resolves.toBe("https://one.example.invalid/info");
        await expect(Klaim.two.service.info()).resolves.toBe("https://two.example.invalid/info");
    });

    it("warns before replacing an exact duplicate without breaking existing registration behavior", () => {
        const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
        Api.create("service", "https://one.example.invalid", () => {});
        const latest = Api.create("service", "https://two.example.invalid", () => {});
        expect(warning).toHaveBeenCalledWith(expect.stringContaining('"service" is already registered'));
        expect(Registry.i.getApi("service")).toBe(latest);
    });
});

describe("shared GET cancellation", () => {
    it.each(["first", "second"])("cancels the %s caller without rejecting the other", async which => {
        let resolve!: (value: Response) => void;
        const fetch = vi.fn(() => new Promise<Response>(accept => { resolve = accept; }));
        vi.stubGlobal("fetch", fetch);
        Api.create("demo", "https://example.invalid", () => Route.get("items", "/items"));
        const first = Klaim.demo.items();
        const second = Klaim.demo.items();
        const [cancelled, active] = which === "first" ? [first, second] : [second, first];
        cancelled.cancel();
        await expect(cancelled).rejects.toMatchObject({name: "CancelledError"});
        resolve(Response.json({ok: true}));
        await expect(active).resolves.toEqual({ok: true});
        expect(fetch).toHaveBeenCalledTimes(1);
    });
});
