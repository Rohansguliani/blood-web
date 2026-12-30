// blood-boot.js — discovers `[data-bw-island]` roots and hydrates zero-import WASM islands.
import { fireNative, formFields, loadWasmInstance, mountIsland, hexToBytes, preloadFeatures } from "./blood-core.js";

const registry = (window.__bwIslands = window.__bwIslands || []);
const rtCache = new Map();
let nextId = 1;

// Records what is done to `root` until its app is there. Typing, ticks and choices work natively at once. Only the
// app can do what a button or a submit is for, so those wait. Returns a function that stops and gives the records.
function recordEarly(root) {
  const records = [];
  const on = (e) => {
    const t = e.target;
    if (t.closest("[data-bw-island]") !== root) return; // a nested island keeps its own
    if (e.type === "compositionstart" || e.isComposing) t._bwComposing = true;
    if (e.type.startsWith("composition")) { t._bwComposing = e.type === "compositionstart"; return; }
    if (e.type === "click" && t.closest("a[href],[data-bw-tap]")) return;
    const waits = e.type === "submit" || (e.type === "click"
      && !t.closest("label,select,textarea,input:not([type=button],[type=submit],[type=reset],[type=image])"));
    const r = { type: e.type, target: t, waits, event: e };
    if (waits) {
      e.preventDefault();
      e.stopPropagation();
      const b = e.type === "submit" ? e.submitter : t.closest("button,input");
      r.form = e.type === "submit" ? t : b?.form;
      if (r.form) r.fields = formFields(r.form, b?.type === "submit" ? b : undefined);
    } else if (e.type !== "click") {
      r.value = t.value;
      r.checked = t.checked;
      const last = records.at(-1);
      if (e.type === "input" && last?.type === "input" && last.target === t) records.pop();
    }
    records.push(r);
  };
  const types = ["click", "input", "change", "submit", "compositionstart", "compositionend"];
  for (const n of types) root.addEventListener(n, on, true);
  return () => {
    for (const n of types) root.removeEventListener(n, on, true);
    return records;
  };
}

async function bootAll() {
  const roots = document.querySelectorAll("[data-bw-island]");
  const early = new Map();
  for (const root of roots) {
    if (root.getAttribute("data-bw-hydrated") !== "1" && root.hasAttribute("data-bw-src")) early.set(root, recordEarly(root));
  }
  for (const root of roots) {
    if (root.getAttribute("data-bw-hydrated") === "1") continue;
    const name = root.getAttribute("data-bw-island");
    const src = root.getAttribute("data-bw-src");
    if (!src) {
      console.error(`blood-boot: missing data-bw-src on island "${name}"`);
      continue;
    }
    const props = hexToBytes(root.getAttribute("data-bw-props") || "");
    const feat = root.getAttribute("data-bw-feat") || "";
    try {
      let p = rtCache.get(src);
      if (!p) {
        p = loadWasmInstance(src, { noStore: root.hasAttribute("data-bw-dev") });
        rtCache.set(src, p);
      }
      const [rt] = await Promise.all([p, preloadFeatures(feat)]);
      const handle = mountIsland(root, rt, nextId++, name, props);
      registry.push(handle);
      const records = early.get(root)();
      early.delete(root);
      handle.replay(records);
    } catch (err) {
      console.error(`blood-boot: failed to hydrate "${name}"`, err);
      // Without the app, what waited gets its native action, such as sending a form to the server.
      for (const r of early.get(root)?.() || []) if (r.waits) fireNative(r);
    }
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootAll, { once: true });
} else {
  bootAll();
}
