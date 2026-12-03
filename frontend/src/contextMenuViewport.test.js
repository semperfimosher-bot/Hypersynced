import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("row action menus portal to the viewport and stay centered", () => {
  for (const path of [
    "./components/music/TrackActionMenu.jsx",
    "./components/music/CollectionActionMenu.jsx",
    "./components/music/ResultsSortMenu.jsx",
  ]) {
    const source = read(path);
    assert.match(source, /createPortal/);
    assert.match(source, /document\.body/);
  }

  const styles = read("./styles/base.css");
  const layer = styles.slice(
    styles.indexOf(".track-action-layer {"),
    styles.indexOf(".track-action-menu {"),
  );
  assert.match(layer, /align-items:\s*center/);
  assert.match(layer, /justify-content:\s*center/);
  assert.doesNotMatch(layer, /200px/);
  assert.match(layer, /safe-area-inset/);

  const sortMenu = read("./components/music/ResultsSortMenu.jsx");
  assert.doesNotMatch(sortMenu, /left:\s*Math\.min/);
  assert.doesNotMatch(sortMenu, /top:\s*Math\.min/);
});
