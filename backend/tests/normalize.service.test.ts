import { describe, expect, it } from "vitest";
import { applySkipRule, normalizeRecord } from "../src/services/normalize.service.js";
import { llmRecord } from "./helpers.js";

describe("normalizeRecord", () => {
  describe("crm_status", () => {
    it("accepts exact enum values", () => {
      const record = normalizeRecord(llmRecord(0, { crm_status: "SALE_DONE" }));
      expect(record.crm_status).toBe("SALE_DONE");
    });

    it("canonicalizes casing, spaces, dashes and punctuation", () => {
      expect(normalizeRecord(llmRecord(0, { crm_status: "good_lead_follow_up" })).crm_status).toBe(
        "GOOD_LEAD_FOLLOW_UP",
      );
      expect(normalizeRecord(llmRecord(0, { crm_status: "Sale Done!!" })).crm_status).toBe(
        "SALE_DONE",
      );
      expect(normalizeRecord(llmRecord(0, { crm_status: "did-not-connect" })).crm_status).toBe(
        "DID_NOT_CONNECT",
      );
    });

    it("blanks unknown statuses and preserves the raw value in crm_note", () => {
      const record = normalizeRecord(llmRecord(0, { crm_status: "Very Interested" }));
      expect(record.crm_status).toBe("");
      expect(record.crm_note).toContain("status: Very Interested");
    });
  });

  describe("data_source", () => {
    it("canonicalizes matching sources", () => {
      expect(normalizeRecord(llmRecord(0, { data_source: "Meridian Tower" })).data_source).toBe(
        "meridian_tower",
      );
      expect(normalizeRecord(llmRecord(0, { data_source: "EDEN_PARK" })).data_source).toBe(
        "eden_park",
      );
    });

    it("blanks anything not in the allowed list (spec rule)", () => {
      expect(normalizeRecord(llmRecord(0, { data_source: "Facebook Ads" })).data_source).toBe("");
    });
  });

  describe("created_at", () => {
    it("keeps values `new Date()` can parse", () => {
      const record = normalizeRecord(llmRecord(0, { created_at: "2026-05-13 14:20:48" }));
      expect(record.created_at).toBe("2026-05-13 14:20:48");
      expect(Number.isNaN(new Date(record.created_at).getTime())).toBe(false);
    });

    it("blanks unparseable dates and notes the original", () => {
      const record = normalizeRecord(llmRecord(0, { created_at: "13/05/2026 zz" }));
      expect(record.created_at).toBe("");
      expect(record.crm_note).toContain("original date: 13/05/2026 zz");
    });
  });

  describe("multiple emails and mobiles", () => {
    it("keeps the first email, moves the rest to crm_note", () => {
      const record = normalizeRecord(
        llmRecord(0, { email: "a@x.com; b@y.com, c@z.com" }),
      );
      expect(record.email).toBe("a@x.com");
      expect(record.crm_note).toContain("other emails: b@y.com, c@z.com");
    });

    it("keeps the first mobile, moves the rest to crm_note", () => {
      const record = normalizeRecord(
        llmRecord(0, { mobile_without_country_code: "9876543210 / 8877665544" }),
      );
      expect(record.mobile_without_country_code).toBe("9876543210");
      expect(record.crm_note).toContain("other mobiles: 8877665544");
    });

    it("appends note parts after an existing crm_note", () => {
      const record = normalizeRecord(
        llmRecord(0, { crm_note: "call after 6pm", email: "a@x.com b@y.com" }),
      );
      expect(record.crm_note).toBe("call after 6pm | other emails: b@y.com");
    });
  });

  describe("phone cleanup", () => {
    it("strips formatting characters", () => {
      const record = normalizeRecord(
        llmRecord(0, { mobile_without_country_code: "(987) 654-3210" }),
      );
      expect(record.mobile_without_country_code).toBe("9876543210");
    });

    it("peels a duplicated dialing prefix off the mobile", () => {
      const record = normalizeRecord(
        llmRecord(0, { country_code: "+91", mobile_without_country_code: "+91 98765 43210" }),
      );
      expect(record.country_code).toBe("+91");
      expect(record.mobile_without_country_code).toBe("9876543210");
    });

    it("peels a leading dialing code even without a '+' on the mobile", () => {
      const record = normalizeRecord(
        llmRecord(0, { country_code: "+91", mobile_without_country_code: "919876543210" }),
      );
      expect(record.country_code).toBe("+91");
      expect(record.mobile_without_country_code).toBe("9876543210");
    });

    it("does not over-peel when the number would become too short", () => {
      // "9198765" starts with "91" but is only 7 digits — peeling would leave 5.
      const record = normalizeRecord(
        llmRecord(0, { country_code: "+91", mobile_without_country_code: "9198765" }),
      );
      expect(record.mobile_without_country_code).toBe("9198765");
    });

    it("strips Facebook-style 'p:' prefixes and other leading junk", () => {
      const record = normalizeRecord(
        llmRecord(0, { mobile_without_country_code: "p:+919876543210" }),
      );
      expect(record.mobile_without_country_code).toBe("919876543210");
    });

    it("expands Excel scientific notation", () => {
      const record = normalizeRecord(
        llmRecord(0, { mobile_without_country_code: "9.19876543211E+11" }),
      );
      expect(record.mobile_without_country_code).toBe("919876543211");
    });

    it("canonicalizes bare digit country codes", () => {
      expect(normalizeRecord(llmRecord(0, { country_code: "91" })).country_code).toBe("+91");
      expect(normalizeRecord(llmRecord(0, { country_code: "+1" })).country_code).toBe("+1");
    });
  });

  describe("CSV row safety", () => {
    it("escapes raw line breaks in every field", () => {
      const record = normalizeRecord(
        llmRecord(0, { crm_note: "line one\nline two", description: "a\r\nb" }),
      );
      expect(record.crm_note).toBe("line one\\nline two");
      expect(record.description).toBe("a\\nb");
    });
  });
});

describe("applySkipRule", () => {
  it("keeps records with a valid email", () => {
    const record = normalizeRecord(llmRecord(0, { email: "lead@example.com" }));
    expect(applySkipRule(record).skip).toBe(false);
  });

  it("keeps records with a plausible mobile", () => {
    const record = normalizeRecord(llmRecord(0, { mobile_without_country_code: "9876543" }));
    expect(applySkipRule(record).skip).toBe(false);
  });

  it("skips records with neither email nor mobile", () => {
    const record = normalizeRecord(llmRecord(0, { name: "Ghost Lead", city: "Pune" }));
    const decision = applySkipRule(record);
    expect(decision.skip).toBe(true);
    expect(decision.reason).toMatch(/neither/i);
  });

  it("skips records whose mobile is too short to be real", () => {
    const record = normalizeRecord(llmRecord(0, { mobile_without_country_code: "12345" }));
    expect(applySkipRule(record).skip).toBe(true);
  });

  it("skips placeholder junk phones (all zeros / single repeated digit)", () => {
    for (const junk of ["0000000", "0000000000", "1111111111"]) {
      const record = normalizeRecord(llmRecord(0, { mobile_without_country_code: junk }));
      expect(record.mobile_without_country_code, junk).toBe("");
      expect(applySkipRule(record).skip, junk).toBe(true);
    }
  });
});

describe("normalizeRecord — multi-value phone splitting", () => {
  it("splits numbers separated by two+ spaces (keeps single-space grouping intact)", () => {
    const record = normalizeRecord(
      llmRecord(0, { mobile_without_country_code: "9876543210  9123456789" }),
    );
    expect(record.mobile_without_country_code).toBe("9876543210");
    expect(record.crm_note).toContain("other mobiles: 9123456789");
  });

  it("splits numbers separated by 'and' or '&'", () => {
    const a = normalizeRecord(
      llmRecord(0, { mobile_without_country_code: "9876543210 and 9123456789" }),
    );
    expect(a.mobile_without_country_code).toBe("9876543210");
    expect(a.crm_note).toContain("other mobiles: 9123456789");

    const b = normalizeRecord(
      llmRecord(0, { mobile_without_country_code: "9876543210 & 9123456789" }),
    );
    expect(b.mobile_without_country_code).toBe("9876543210");
  });

  it("does not keep a comma-joined pair of sub-7-digit fragments as a mobile", () => {
    const record = normalizeRecord(
      llmRecord(0, { mobile_without_country_code: "12345,67890" }),
    );
    expect(record.mobile_without_country_code).toBe("");
  });
});
