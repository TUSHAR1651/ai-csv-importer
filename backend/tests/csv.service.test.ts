import { describe, expect, it } from "vitest";
import {
  CsvParseError,
  isEmptyRow,
  normalizeHeaders,
  parseCsvBuffer,
  sniffDelimiter,
} from "../src/services/csv.service.js";

const buf = (text: string) => Buffer.from(text, "utf8");

describe("sniffDelimiter", () => {
  it("picks the most frequent candidate", () => {
    expect(sniffDelimiter("a,b,c")).toBe(",");
    expect(sniffDelimiter("a;b;c")).toBe(";");
    expect(sniffDelimiter("a\tb\tc")).toBe("\t");
    expect(sniffDelimiter("a|b|c")).toBe("|");
  });

  it("ignores delimiters inside quoted fields", () => {
    expect(sniffDelimiter('"a,b,c,d";x;y')).toBe(";");
  });

  it("defaults to comma on ties and single columns", () => {
    expect(sniffDelimiter("justoneheader")).toBe(",");
  });
});

describe("normalizeHeaders", () => {
  it("dedupes repeated headers", () => {
    expect(normalizeHeaders(["phone", "phone", "phone"])).toEqual([
      "phone",
      "phone_2",
      "phone_3",
    ]);
  });

  it("names empty headers by position", () => {
    expect(normalizeHeaders(["name", "", "  "])).toEqual(["name", "column_2", "column_3"]);
  });

  it("does not let a generated suffix collide with a later literal header", () => {
    // Without tracking emitted keys, idx1 -> 'phone_2' and the literal
    // 'phone_2' at idx2 would both become 'phone_2' and drop a column. The
    // colliding literal is bumped again to a guaranteed-unique key instead.
    const headers = normalizeHeaders(["phone", "phone", "phone_2"]);
    expect(headers).toEqual(["phone", "phone_2", "phone_2_2"]);
    expect(new Set(headers).size).toBe(3); // the invariant that matters: all unique
  });
});

describe("parseCsvBuffer", () => {
  it("parses a plain CSV into header-keyed records", () => {
    const { headers, rows } = parseCsvBuffer(buf("name,email\nJohn,j@x.com\nJane,ja@y.com\n"));
    expect(headers).toEqual(["name", "email"]);
    expect(rows).toEqual([
      { name: "John", email: "j@x.com" },
      { name: "Jane", email: "ja@y.com" },
    ]);
  });

  it("strips a UTF-8 BOM", () => {
    const { headers } = parseCsvBuffer(buf("﻿name,email\nJohn,j@x.com\n"));
    expect(headers[0]).toBe("name");
  });

  it("handles semicolon-delimited files", () => {
    const { rows } = parseCsvBuffer(buf("Name;User Email\nJohn;j@x.com\n"));
    expect(rows[0]).toEqual({ Name: "John", "User Email": "j@x.com" });
  });

  it("preserves quoted fields with commas and embedded newlines", () => {
    const { rows } = parseCsvBuffer(
      buf('name,notes\nJohn,"busy, call later\nprefers evening"\n'),
    );
    expect(rows[0]?.notes).toBe("busy, call later\nprefers evening");
  });

  it("pads and truncates ragged rows to the header width", () => {
    const { rows } = parseCsvBuffer(buf("a,b,c\n1,2\n1,2,3,4\n"));
    expect(rows[0]).toEqual({ a: "1", b: "2", c: "" });
    expect(rows[1]).toEqual({ a: "1", b: "2", c: "3" });
  });

  it("keeps cells from duplicate columns via deduped headers", () => {
    const { rows } = parseCsvBuffer(buf("phone,phone\n111,222\n"));
    expect(rows[0]).toEqual({ phone: "111", phone_2: "222" });
  });

  it("keeps every cell when a dedupe suffix collides with a literal header", () => {
    const { headers, rows } = parseCsvBuffer(buf("phone,phone,phone_2\n1,2,3\n"));
    expect(headers).toEqual(["phone", "phone_2", "phone_2_2"]);
    expect(rows[0]).toEqual({ phone: "1", phone_2: "2", phone_2_2: "3" });
    expect(Object.keys(rows[0]!)).toHaveLength(3); // no cell dropped
  });

  it("returns no rows for a header-only file", () => {
    const { headers, rows } = parseCsvBuffer(buf("name,email\n"));
    expect(headers).toEqual(["name", "email"]);
    expect(rows).toEqual([]);
  });

  it("throws CsvParseError for empty input", () => {
    expect(() => parseCsvBuffer(buf(""))).toThrow(CsvParseError);
    expect(() => parseCsvBuffer(buf("   \n  "))).toThrow(CsvParseError);
  });
});

describe("isEmptyRow", () => {
  it("detects rows whose cells are all blank", () => {
    expect(isEmptyRow({ a: "", b: "" })).toBe(true);
    expect(isEmptyRow({ a: "", b: "x" })).toBe(false);
  });
});
