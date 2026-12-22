import test from "node:test";
import assert from "node:assert/strict";
import { isStrongPassword } from "../src/passwords.js";

test("strong passwords require length, mixed case, a number, and a symbol", () => {
  assert.equal(isStrongPassword("WasaFi#Strong2026"), true);
  assert.equal(isStrongPassword("short#A1"), false);
  assert.equal(isStrongPassword("alllowercase#2026"), false);
  assert.equal(isStrongPassword("Uppercase#Password"), false);
  assert.equal(isStrongPassword("StrongPassword2026"), false);
  assert.equal(isStrongPassword("Strong Password #2026"), true);
});
