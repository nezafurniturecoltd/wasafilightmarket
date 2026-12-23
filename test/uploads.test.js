import { test } from "node:test";
import assert from "node:assert/strict";
import { upload } from "../src/uploads.js";

test("upload errors can redirect to a request-specific page", () => {
  let redirectTo;
  const middleware = (_req, _res, callback) => callback({ code: "LIMIT_FILE_COUNT" });
  const handler = upload(
    middleware,
    (req) => `/dashboard/products/${encodeURIComponent(req.params.id)}/edit`,
    "upload_failed"
  );

  handler(
    { params: { id: "product id" } },
    { redirect: (url) => { redirectTo = url; } },
    () => assert.fail("next should not be called for an upload error")
  );

  assert.equal(redirectTo, "/dashboard/products/product%20id/edit?error=upload_failed");
});
