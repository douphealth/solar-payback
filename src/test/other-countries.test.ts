import { describe, expect, it } from "vitest";
import { COUNTRY_GUIDES, otherCountries } from "@/lib/cities";

describe("other countries", () => {
  it("links every country guide from six others and never from itself", () => {
    const n = new Map(COUNTRY_GUIDES.map((c) => [c.slug, 0]));
    for (const c of COUNTRY_GUIDES) for (const o of otherCountries(c.slug)) { expect(o.slug).not.toBe(c.slug); n.set(o.slug, n.get(o.slug)! + 1); }
    expect([...n.values()].every((v) => v === 6)).toBe(true);
  });
});
