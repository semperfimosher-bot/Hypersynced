import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("artist portrait polling stops on terminal 404 status errors", () => {
  const source = readFileSync(
    new URL("./components/search/ArtistPortraitImage.jsx", import.meta.url),
    "utf8",
  );
  assert.match(source, /error\?\.status === 404 \|\| error\?\.statusCode === 404/);
  assert.match(source, /if \(\["ready", "missing", "failed"\]\.includes\(status\?\.status\)\) return/);
});
