import test from "node:test";
import assert from "node:assert/strict";
import { Csv } from "../src/modules/operations/reports.ts";
test("CSV escapes quotes, newlines and formula prefixes", () => {
  const csv = new Csv(
    "leads",
    ["name", "city"],
    [{ name: " =1+1", city: 'A,"B"\nC' }],
  );
  assert.equal(csv.content, '"name","city"\r\n"\' =1+1","A,""B""\nC"\r\n');
});
