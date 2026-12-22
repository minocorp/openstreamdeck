import { describe, expect, test } from "vitest";
import { MERGE_WINDOW, shouldMergeEdit } from "@/lib/document";

describe("document", () => {
  test("merges rapid edits with the same key inside the merge window", () => {
    const last = { key: "title:b1", at: 1000 };
    expect(shouldMergeEdit(last, "title:b1", 1000 + MERGE_WINDOW)).toBe(true);
    expect(shouldMergeEdit(last, "title:b1", 1000 + MERGE_WINDOW + 1)).toBe(false);
    expect(shouldMergeEdit(last, "title:b2", 1200)).toBe(false);
    expect(shouldMergeEdit(last, undefined, 1200)).toBe(false);
    expect(shouldMergeEdit(null, "title:b1", 1200)).toBe(false);
  });
});
