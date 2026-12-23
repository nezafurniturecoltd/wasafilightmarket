import test from "node:test";
import assert from "node:assert/strict";
import { findPhoneByTac } from "../src/phone-catalog.js";

test("phone catalog finds devices by eight-digit TAC and pads shorter TAC values", () => {
  assert.deepEqual(findPhoneByTac("86302407"), {
    brand: "XIAOMI",
    model_details: "XIAOMI REDMI NOTE 14S, Xiaomi 2502FRA65G, Global Model, 2025",
  });
  assert.deepEqual(findPhoneByTac("1620200"), {
    brand: "TCL",
    model_details: "TCL FLIP 2, TCL Comm 4058G2024",
  });
});

test("phone catalog rejects invalid TAC values and returns null for unknown devices", () => {
  assert.equal(findPhoneByTac("12345"), null);
  assert.equal(findPhoneByTac("abcdefgh"), null);
  assert.equal(findPhoneByTac("99999999"), null);
});
