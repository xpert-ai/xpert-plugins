import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import * as icons from "../dist/index.js";

const source = readFileSync(
  new URL("../src/icons.ts", import.meta.url),
  "utf8"
);
const names = [...source.matchAll(/export const (\w+) =/g)].map(
  (match) => match[1]
);

for (const name of names) {
  test(`React ${name} renders the shared rounded glyph`, () => {
    const Icon = icons[name];
    assert.ok(Icon, `${name} is missing from the built public entry`);
    const html = renderToStaticMarkup(createElement(Icon));
    assert.match(html, /data-icon-provider="hugeicons"/);
    assert.ok(html.includes(`data-icon-name="${name}"`));
    assert.match(html, /stroke-width="1\.5"/);
    assert.match(html, /stroke="currentColor"/);
    assert.match(html, /stroke-linecap="round"/);
    assert.match(html, /stroke-linejoin="round"/);
    assert.match(html, /aria-hidden="true"/);
    assert.match(html, /<(path|circle|rect|line|polyline|polygon|ellipse)\b/);
    assert.match(Icon.license, /Copyright \(c\) 2025 Hugeicons/);
    assert.match(Icon.license, /Permission is hereby granted/);
    assert.match(Icon.license, /THE SOFTWARE IS PROVIDED "AS IS"/);
  });
}

test("React SVG props, labels, children and explicit stroke overrides survive", () => {
  const html = renderToStaticMarkup(
    createElement(
      icons.Search,
      {
        size: 32,
        width: 40,
        height: 36,
        strokeWidth: 3,
        stroke: "red",
        className: "custom-icon",
        role: "img",
        "aria-label": "Search",
        ref: createRef(),
      },
      createElement("title", null, "Search")
    )
  );
  assert.match(html, /width="40"/);
  assert.match(html, /height="36"/);
  assert.match(html, /class="custom-icon"/);
  assert.match(html, /role="img"/);
  assert.match(html, /aria-label="Search"/);
  assert.doesNotMatch(html, /aria-hidden=/);
  assert.match(html, /<title>Search<\/title>/);
  assert.match(html, /<path[^>]+stroke="red"[^>]+stroke-width="3"/);
});

test("React absolute stroke width and explicit accessibility overrides survive", () => {
  const html = renderToStaticMarkup(
    createElement(icons.Check, {
      size: 12,
      strokeWidth: 2,
      absoluteStrokeWidth: true,
      "aria-hidden": false,
      "aria-labelledby": "label",
    })
  );
  assert.match(html, /stroke-width="4"/);
  assert.match(html, /aria-hidden="false"/);
  assert.match(html, /aria-labelledby="label"/);
});
