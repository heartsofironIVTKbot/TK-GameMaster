// Run from web\:  node --test tests/focusWindow.test.mjs
// The focus window's own logic (where things go, moving about, searching) and
// the files made by scripts/build-focus-trees.mjs (2026-12-24).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { besideFocus, DETAILS_WIDTH, roomBeside } from "../src/lib/focusTrees/beside.ts";
import { drawnPart, keepInside, lookAt, sameBox, viewOf, ZOOM, zoomAt } from "../src/lib/focusTrees/camera.ts";
import { Stage } from "../src/lib/focusTrees/stage.ts";
import { boundsOf, boxOf, linesOf, nextTo, rivalsOf, touches } from "../src/lib/focusTrees/layout.ts";
import { indexOf, search, withFilters } from "../src/lib/focusTrees/search.ts";
import { plainText, spokenIcon, textParts } from "../src/lib/focusTrees/text.ts";

const focus = (id, x, y, more = {}) => ({ id, name: id, description: "", icon: null, x, y, days: 70, needs: [], excludes: [], filters: [], available: [], bypass: [], effects: [], ...more });

test("lines go down, across just below, and down again", () => {
  const lines = linesOf([focus("a", 0, 0, { done: true }), focus("b", 0, 1, { needs: [["a"]] }), focus("c", 4, 2, { needs: [["a", "b"], ["gone"]] })]);
  assert.deepEqual(lines.map(({ from, to, path: way, either, met }) => [from, to, way, either, met]), [
    ["a", "b", "M86 64V140", false, true],
    ["a", "c", "M86 64V104H470V270", true, true],
    ["b", "c", "M86 194V234H470V270", true, false],
  ]);
  for (const line of lines) assert.ok(line.left < line.right && line.top < line.bottom, "has an area, so it can be found in view");
});

test("two focuses that rule each other out: one line, left to right", () => {
  const pairs = rivalsOf([focus("b", 2, 0, { excludes: ["a"] }), focus("a", 0, 0, { excludes: ["b", "gone"] }), focus("c", 6, 0, { excludes: ["a"] })]);
  assert.deepEqual(pairs.map(({ id }) => id).sort(), ["a b", "a c"]);
  const [far, close] = [pairs.find(({ id }) => id === "a c"), pairs.find(({ id }) => id === "a b")];
  assert.match(far.path, /^M\d+ 70H\d+M\d+ 70H\d+$/, "two pieces with room for the mark between them");
  assert.equal(close.path, "", "next to each other only the arrows fit");
  for (const { from, mark, to } of pairs) assert.ok(from.x < mark.x && mark.x < to.x && mark.y === 70);
  const [bent] = rivalsOf([focus("a", 0, 0, { excludes: ["b"] }), focus("b", 4, 1)]);
  assert.match(bent.path, /^M\d+ 70H\d+V200H\d+$/, "in two rows it goes from one to the other");
  assert.equal(rivalsOf([focus("a", 0, 0, { excludes: ["b"] }), focus("b", 1, 1)]).length, 0, "no line through the plates");
});

test("the arrow keys go to the closest focus that way", () => {
  const all = [focus("a", 0, 0), focus("b", 4, 0), focus("c", 2, 1), focus("d", 0, 3)];
  const go = (from, way) => nextTo(all, all.find(({ id }) => id === from), way)?.id ?? null;
  assert.deepEqual([go("a", "right"), go("a", "down"), go("a", "left"), go("a", "up")], ["b", "c", null, null]);
  assert.deepEqual([go("b", "left"), go("c", "up"), go("d", "up")], ["a", "a", "a"]);
});

test("zooming keeps what is under the pointer where it is", () => {
  const before = { x: -300, y: -50, zoom: 1 };
  const point = { x: 200, y: 120 };
  const after = zoomAt(before, 0.5, point);
  const under = (camera) => [(point.x - camera.x) / camera.zoom, (point.y - camera.y) / camera.zoom];
  assert.deepEqual(under(after), under(before));
  assert.equal(zoomAt(before, 90, point).zoom, ZOOM.max);
  assert.equal(zoomAt(before, 0.001, point).zoom, ZOOM.min);
});

test("the tree can't be lost off the screen", () => {
  const screen = { width: 1000, height: 600 };
  const long = { left: 0, top: -48, right: 9000, bottom: 2000 };
  for (const far of [{ x: 1e6, y: 1e6 }, { x: -1e6, y: -1e6 }]) {
    const view = viewOf(keepInside({ ...far, zoom: 1 }, long, screen), screen);
    assert.ok(touches(view, long), "still in view");
  }
  const small = { left: 0, top: 0, right: 400, bottom: 200 };
  const { x, y } = keepInside({ x: 5000, y: 5000, zoom: 1 }, small, screen);
  assert.deepEqual([x, y], [300, 48], "one that fits stands in the middle, at the top");
  const fixed = keepInside({ x: 0, y: 0, zoom: 1 }, long, screen);
  assert.deepEqual(keepInside(fixed, long, screen), fixed, "nothing left to correct");
});

test("what is drawn covers the screen and changes only now and then", () => {
  const screen = { width: 1200, height: 700 };
  let changes = 0;
  let last = null;
  for (let step = 0; step < 300; step++) {
    const camera = { x: -step * 4, y: -step, zoom: 0.8 };
    const [part, view] = [drawnPart(camera, screen), viewOf(camera, screen)];
    assert.ok(part.left <= view.left && part.top <= view.top && part.right >= view.right && part.bottom >= view.bottom);
    if (!sameBox(part, last)) changes += 1;
    last = part;
  }
  assert.ok(changes < 15, `${changes} changes`);
  let zoomed = 0;
  for (let step = 0; step <= 120; step++) {
    const camera = zoomAt({ x: -2000, y: -300, zoom: 1 }, 5 ** (-step / 120), { x: 600, y: 350 });
    const [part, view] = [drawnPart(camera, screen), viewOf(camera, screen)];
    assert.ok(part.left <= view.left && part.top <= view.top && part.right >= view.right && part.bottom >= view.bottom);
    if (!sameBox(part, last)) zoomed += 1;
    last = part;
  }
  assert.ok(zoomed < 25, `${zoomed} changes while zooming`);
  const { x, y } = lookAt({ x: 500, y: 300 }, 1, screen);
  assert.deepEqual([x, y], [100, 50]);
});

const nothing = () => ({ right: 0, bottom: 0 });
const beside = () => ({ right: 430, bottom: 0 });
/** A stage on a pretend page, whose pictures come when the test says so. */
function pretendStage(run) {
  const names = ["ResizeObserver", "requestAnimationFrame", "cancelAnimationFrame", "matchMedia"];
  const before = names.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  let waiting = null;
  let calm = false;
  let watched = () => {};
  Object.assign(globalThis, {
    ResizeObserver: class { constructor(changed) { watched = changed; } observe() {} disconnect() {} },
    requestAnimationFrame: (next) => { waiting = next; return 1; },
    cancelAnimationFrame: () => { waiting = null; },
    matchMedia: () => ({ matches: calm }),
  });
  const host = Object.assign(new EventTarget(), {
    clientWidth: 1200, clientHeight: 700, dataset: {}, getBoundingClientRect: () => ({ left: 0, top: 0 }), hasPointerCapture: () => true, setPointerCapture() {},
  });
  const world = { style: { setProperty() {} } };
  const tree = { left: 0, top: -48, right: 9000, bottom: 3000 };
  const stage = new Stage(host, world, tree, (size) => lookAt({ x: 4000, y: 1000 }, 1, size), () => {});
  const picture = (now) => { const next = waiting; waiting = null; next?.(now); };
  const send = (type, more) => host.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, pointerType: "mouse", button: 0, buttons: 1, deltaMode: 0, deltaY: 0, clientX: 600, clientY: 350, ...more }));
  try {
    const resize = (clientWidth, clientHeight) => { Object.assign(host, { clientWidth, clientHeight }); watched(); };
    run({ stage, picture, send, resize, calm: () => { calm = true; }, moving: () => waiting !== null });
  } finally {
    stage.destroy();
    for (const [name, was] of before) if (was) Object.defineProperty(globalThis, name, was); else delete globalThis[name];
  }
}

test("a wheel turned steadily zooms steadily, and only one way", () => {
  pretendStage(({ stage, picture, send, calm, moving }) => {
    let last = stage.camera.zoom;
    for (let now = 1000; now < 1400; now += 16) {
      // Two small steps before every picture, which is dated a little back.
      send("wheel", { deltaY: 12 });
      send("wheel", { deltaY: 12 });
      picture(now - 9);
      assert.ok(stage.camera.zoom < last, `${stage.camera.zoom} after ${last}`);
      assert.ok(stage.camera.zoom > last * 0.9, "no jumps");
      last = stage.camera.zoom;
    }
    for (let now = 1400; moving() && now < 3000; now += 16) picture(now);
    assert.ok(Math.abs(stage.camera.zoom - Math.exp(-25 * 24 * 0.0016)) < 0.01, "all of the turns count");
    calm();
    const { zoom } = stage.camera;
    stage.zoomBy(2);
    assert.ok(!moving() && stage.camera.zoom === zoom * 2, "at once for those who asked for less motion");
  });
});

test("the tree lets go when the mouse button was let go of outside", () => {
  pretendStage(({ stage, send }) => {
    send("pointerdown", {});
    send("pointermove", { clientX: 500 });
    assert.equal(stage.dragging, true);
    const { x } = stage.camera;
    send("pointermove", { clientX: 300, buttons: 0 });
    send("pointermove", { clientX: 200, buttons: 0 });
    assert.deepEqual([stage.dragging, stage.camera.x], [false, x]);
  });
});

test("what the details lie over can be moved out from under them", () => {
  pretendStage(({ stage, calm }) => {
    calm();
    const edge = { x: 8950, y: 1000 };
    const onScreen = () => edge.x * stage.camera.zoom + stage.camera.x;
    stage.goTo(edge);
    assert.ok(onScreen() > 1100, "at the edge of the window");
    stage.setCover(beside);
    stage.goTo(edge);
    assert.ok(onScreen() < 1200 - 430, "left of the details");
    stage.setCover(nothing);
    assert.ok(onScreen() > 1100, "and back when they close");
  });
});

test("a description opens right next to its focus and goes along with it", () => {
  const box = { width: DETAILS_WIDTH, height: 500 };
  const plate = { left: 5, right: 169, top: -24, bottom: 90 };
  // The focus "0, 0" is drawn with the tree's corner at x, y.
  const at = (x, y, screen = { width: 1400, height: 800 }, zoom = 1, size = box) => besideFocus({ x: 0, y: 0 }, { x, y, zoom }, size, screen);
  assert.deepEqual(at(300, 200), { x: 300 + plate.right + 8, y: 200 + plate.top }, "on its right, as high as the focus");
  assert.deepEqual(at(1000, 200), { x: 1000 + plate.left - 8 - box.width, y: 176 }, "on its left when the right has no room");
  assert.equal(at(300, 600).y, 800 - 8 - box.height, "all of it on the screen");
  assert.equal(at(300, 10).y, 8);
  assert.equal(at(300, 100, { width: 1400, height: 300 }).y, 8, "higher than the screen: from its top");
  assert.ok(at(-900, 200).x + box.width < 0, "gone to the left with its focus");
  assert.ok(at(2300, 200).x > 1400, "gone to the right");
  assert.ok(at(300, -700).y + box.height < 0 && at(300, 1500).y > 800, "gone up and down");
  assert.deepEqual(at(300, 200, undefined, 0.5), { x: 300 + plate.right / 2 + 8, y: 200 + plate.top / 2 }, "also from further away");

  // Never over its own focus, wherever that is on the part kept free.
  for (const width of [640, 768, 1000, 1010, 1024, 1280, 1920]) {
    const screen = { width, height: 700 };
    const free = width - roomBeside(screen).right;
    for (let x = 0; x + plate.right <= free; x += 7) {
      const { x: left } = at(x, 200, screen);
      assert.ok(left >= x + plate.right || left + box.width <= x + plate.left, `${width} wide, focus at ${x}`);
      assert.ok(left >= 0 && left + box.width <= width, `${width} wide, focus at ${x}: on the screen`);
    }
  }
});

test("the details open and close without the tree jumping", () => {
  pretendStage(({ stage, picture, moving }) => {
    const glide = () => {
      let [last, most] = [stage.camera.x, 0];
      for (let now = 1000; moving() && now < 3000; now += 16) {
        picture(now);
        most = Math.max(most, Math.abs(stage.camera.x - last));
        last = stage.camera.x;
      }
      return most;
    };
    stage.setCover(beside);
    stage.goTo({ x: 8950, y: 1000 });
    glide();
    const { x } = stage.camera;
    stage.setCover(nothing);
    assert.equal(stage.camera.x, x, "not at once");
    assert.ok(glide() < 80, "a bit at a time");
    assert.equal(stage.camera.x, x + 430);
  });
});

test("turning the phone: what lies over the tree is worked out again", () => {
  pretendStage(({ stage, picture, resize, moving }) => {
    const settle = () => { for (let now = 1000; moving() && now < 3000; now += 16) picture(now); };
    const point = { x: 4000, y: 1000 };
    const onScreen = () => [point.x * stage.camera.zoom + stage.camera.x, point.y * stage.camera.zoom + stage.camera.y].map(Math.round);
    let told = 0;
    stage.resized = () => { told += 1; };
    stage.setCover(({ width, height }) => (width < 640 ? { right: 0, bottom: height / 2 } : { right: 430, bottom: 0 }));
    stage.goTo(point);
    settle();
    assert.deepEqual(onScreen(), [385, 350], "in the middle of the free part");
    resize(400, 800);
    assert.deepEqual([onScreen(), told], [[200, 200], 1], "and still, in the upper half");
    resize(400, 800);
    resize(0, 0);
    assert.deepEqual([onScreen(), told], [[200, 200], 1], "nothing changed, or hidden for a moment");
    stage.goTo({ x: 7000, y: 1000 });
    picture(1000);
    resize(1200, 700);
    settle();
    assert.equal(Math.round(7000 * stage.camera.zoom + stage.camera.x), 385, "a glide under way ends where it should");
  });
});

test("Ctrl with a mouse wheel zooms like the wheel alone, a pinch follows the fingers", () => {
  pretendStage(({ stage, picture, send, moving }) => {
    send("wheel", { deltaY: 100, ctrlKey: true });
    assert.equal(stage.camera.zoom, 1, "not at once");
    for (let now = 1000; moving() && now < 3000; now += 16) picture(now);
    assert.ok(Math.abs(stage.camera.zoom - Math.exp(-0.16)) < 0.01);
    const { zoom } = stage.camera;
    send("wheel", { deltaY: 5, ctrlKey: true });
    assert.ok(Math.abs(stage.camera.zoom - zoom * Math.exp(-0.05)) < 1e-9);
  });
});

test("the game's colours, one inside the other", () => {
  assert.deepEqual(textParts("Gain §G+5%§! now"), [{ text: "Gain " }, { text: "+5%", color: "#33c43a" }, { text: " now" }]);
  assert.deepEqual(textParts("§YA §Rred§! end§!."), [{ text: "A ", color: "#ffbd00" }, { text: "red", color: "#ff5a5a" }, { text: " end", color: "#ffbd00" }, { text: "." }]);
  assert.deepEqual(textParts("§!plain§"), [{ text: "plain§" }]);
  assert.deepEqual(textParts(""), []);
  assert.equal(plainText("§YThe§! Army"), "The Army");
});

test("the icons inside a text", () => {
  assert.deepEqual(textParts("£{stability} Stability: §G+5%§!"), [{ text: "", icon: "stability" }, { text: " Stability: " }, { text: "+5%", color: "#33c43a" }]);
  assert.deepEqual(textParts("§YCosts £{strip|3} 5§!"), [{ text: "Costs ", color: "#ffbd00" }, { text: "", icon: "strip|3" }, { text: " 5", color: "#ffbd00" }], "the colour goes on behind it");
  assert.deepEqual(textParts("£{a}£{b}"), [{ text: "", icon: "a" }, { text: "", icon: "b" }]);
  assert.deepEqual(textParts("5 £ and {a}"), [{ text: "5 £ and {a}" }]);
  assert.equal(plainText("§Y£{stability}§! Stability"), "Stability");
});

test("screen readers hear an icon when the words don't say it", () => {
  const heard = (text) => textParts(text).flatMap(({ icon }, index, parts) => (icon ? [spokenIcon(parts, index)] : []));
  assert.deepEqual(heard("£{stability_texticon} Stability: §G+5%§!"), [null]);
  assert.deepEqual(heard("£{buildings_strip|35} §YIndustrial Expansion§!"), [null], "colours in between");
  assert.deepEqual(heard("Set the rule: £{trigger_no} Can decline call to war"), ["No"]);
  assert.deepEqual(heard("§Y4§! £{resources_strip|1}, §Y5§!£{resources_strip|4} to §YAussa§!"), ["Oil", "Tungsten"]);
  assert.deepEqual(heard("Add 5 £{resources_strip|5} §YSteel§!"), [null]);
  assert.deepEqual(heard("It will cost §Y30§! £{pol_power}."), ["political power"]);
  assert.deepEqual(heard("The £{faction_bul_bs} §YBroad Socialists§! pay 5 £{some_coin_texticon}"), [null, "some coin"]);
  assert.deepEqual(heard("Costs 5 £{odd_strip|3}"), [null], "a number is no word");
});

test("searching names first, then the other words; filters", () => {
  const all = [
    focus("a", 0, 0, { name: "Industry", effects: [{ depth: 0, text: "Gets §YPanzer§! research" }] }),
    focus("b", 2, 0, { name: "Panzer Divisions", filters: ["ARMY"] }),
    focus("c", 4, 0, { name: "Köln Bridge", description: "Over the Rhine.", filters: ["NAVY", "ARMY"] }),
  ];
  const index = indexOf(all);
  assert.deepEqual(search(index, "panzer"), ["b", "a"]);
  assert.deepEqual(search(index, " KOLN rhine "), ["c"]);
  assert.deepEqual(search(index, "nothing like it"), []);
  assert.equal(search(index, "  "), null);
  assert.deepEqual([...withFilters(all, new Set(["ARMY"]))], ["b", "c"]);
  assert.equal(withFilters(all, new Set()), null);
});

const out = new URL("../public/maps/focus/", import.meta.url);
const read = (file) => fs.readFileSync(new URL(file, out));
const hashOf = (bytes) => createHash("sha256").update(bytes).digest("hex").slice(0, 12);
const indexes = fs.readdirSync(new URL("../src/data/focusTrees/", import.meta.url));

/** Trees that wait for an event, such as Black Monday or the death of an emperor. */
const HELD_BACK = {
  kaiserreich: ["AUS", "DOM", "EGY", "FOP", "ICE", "MON", "NIC", "PAP", "SIK", "SZC", "TUR"],
  modern_md: ["CHE"],
  modern_nv: ["CHI"],
  oak: ["IRQ", "POR", "VEN"],
  bffu: ["VIC"],
  // PYT: its party needs a popularity that the mod's files leave open.
  equestria: ["ABY", "BRF", "GRI", "HLQ", "MNC", "PYT"],
};

for (const file of indexes) {
  const map = path.basename(file, ".json");
  test(`${map}: every nation's file is there, whole and makes sense`, () => {
    const index = JSON.parse(fs.readFileSync(new URL(`../src/data/focusTrees/${file}`, import.meta.url), "utf8"));
    const icons = new Set(fs.readdirSync(new URL("icons/", out)).map((name) => path.basename(name, ".webp")));
    const wanted = new Set();
    const files = new Set(fs.readdirSync(new URL(`${map}/`, out)));
    const waiting = [];
    for (const [tag, name] of Object.entries(index)) {
      const bytes = read(`${map}/${name}.json`);
      assert.equal(name, `${tag}-${hashOf(bytes)}`, "the name says what is in it: browsers keep it for good");
      const tree = JSON.parse(bytes);
      assert.ok(tree.focuses.length > 0, tag);
      const ids = new Set(tree.focuses.map(({ id }) => id));
      assert.equal(ids.size, tree.focuses.length, `${tag}: no focus twice`);
      if (!tree.focuses.some(({ open }) => open)) waiting.push(tag);
      for (const { to, name: text } of tree.shortcuts) assert.ok(ids.has(to) && text, `${tag}: button to ${to}`);
      for (const entry of tree.focuses) {
        assert.ok(entry.name && !entry.name.includes("_"), `${tag} ${entry.id}: ${entry.name}`);
        assert.equal(new Set(entry.filters).size, entry.filters.length, `${tag} ${entry.id}: a filter twice`);
        assert.ok(!entry.open || entry.available.every(({ met }) => met !== false), `${tag} ${entry.id}: open with something missing`);
        assert.ok([...entry.available, ...entry.effects].every(({ spaced }) => spaced === undefined));
        assert.ok(!entry.plate || tree.plates[entry.plate], `${tag} ${entry.id}: plate`);
        for (const picture of [entry.icon, entry.alternate, entry.overlay]) if (picture) wanted.add(picture);
      }
      for (const set of Object.values(tree.plates)) for (const picture of Object.values(set)) if (picture) wanted.add(picture);
      for (const { icon, name: text } of tree.filterList) {
        if (icon) wanted.add(icon);
        assert.ok(text && !text.includes("_"), `${tag}: filter ${text}`);
      }
      assert.equal(Boolean(tree.alternates), tree.focuses.some(({ alternate }) => alternate), `${tag}: a switch when there is something to switch`);
      if (tree.alternates?.icon) wanted.add(tree.alternates.icon);
      const { sheet, size, places } = tree.textIcons;
      wanted.add(sheet);
      const used = new Set(JSON.stringify(tree.focuses).match(/(?<=£\{)[^}]*(?=\})/g));
      assert.deepEqual(Object.keys(places).sort(), [...used].sort(), `${tag}: a place for each icon in the texts, and no more`);
      for (const [id, [x, y, width, height, shown]] of Object.entries(places)) {
        assert.ok(x >= 0 && y >= 0 && width > 0 && height > 0 && x + width <= size[0] && y + height <= size[1], `${tag}: ${id} is on the sheet`);
        assert.ok(shown > 0 && shown <= 20 && (width * shown) / height <= 60, `${tag}: ${id} fits into a line`);
      }
      for (const { id, name: title, description } of tree.focuses) assert.doesNotMatch(title + description, /£/, `${tag} ${id}: plain words`);
      const box = boundsOf(tree.focuses);
      for (const entry of tree.focuses) assert.ok(touches(boxOf(entry), box));

      const sums = read(`${map}/${tree.gains}.json`);
      assert.equal(tree.gains, `${tag}-gains-${hashOf(sums)}`);
      const gains = JSON.parse(sums);
      wanted.add(gains.textIcons.sheet);
      for (const [, id] of sums.toString("utf8").matchAll(/£\{([^}]*)\}/g)) assert.ok(gains.textIcons.places[id], `${tag}: ${id} in the comparison`);
      for (const part of [gains.focuses, gains.dates, gains.dangers, gains.order.before]) for (const id of Object.keys(part)) assert.ok(ids.has(id) || (part === gains.focuses && gains.things[/^after: (.+)$/.exec(id)?.[1]]), `${tag}: ${id} is a focus, or what follows a spirit`);
      for (const { name: text } of gains.stats) assert.ok(text && !/_|\$[A-Za-z]/.test(text.replace(/£\{[^}]*\}/g, "")), `${tag}: "${text}" is said in words`);
      for (const file of [name, tree.gains]) assert.ok(files.delete(`${file}.json`), file);
    }
    assert.deepEqual(waiting.sort(), HELD_BACK[map] ?? [], "everybody else can start something");
    assert.deepEqual([...files], [], "no file that nobody asks for");
    for (const picture of wanted) assert.ok(icons.has(picture), `picture ${picture}`);
  });
}
