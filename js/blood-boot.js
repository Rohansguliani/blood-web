// blood-boot.js — discovers `[data-bw-island]` roots and hydrates zero-import WASM islands.
import { loadWasmInstance, mountIsland, hexToBytes, preloadFeatures } from "./blood-core.js";

const registry = (window.__bwIslands = window.__bwIslands || []);
const rtCache = new Map();
let nextId = 1;

const failed = new Map(); // root whose download failed -> { taps, onTap }
const booting = new Set();

async function bootOne(root) {
  if (booting.has(root) || root.getAttribute("data-bw-hydrated") === "1") return;
  const name = root.getAttribute("data-bw-island");
  const src = root.getAttribute("data-bw-src");
  if (!src) {
    console.error(`blood-boot: missing data-bw-src on island "${name}"`);
    return;
  }
  const props = hexToBytes(root.getAttribute("data-bw-props") || "");
  const feat = root.getAttribute("data-bw-feat") || "";
  booting.add(root);
  let p = rtCache.get(src);
  try {
    if (!p) {
      p = loadWasmInstance(src, { noStore: root.hasAttribute("data-bw-dev") });
      rtCache.set(src, p);
    }
    let rt;
    try {
      [rt] = await Promise.all([p, preloadFeatures(feat)]);
    } catch (err) {
      // Forget only a download that failed itself, not one that waited for a failed feature chunk.
      p.catch(() => { if (rtCache.get(src) === p) rtCache.delete(src); });
      retryLater(root, err);
      throw err;
    }
    registry.push(mountIsland(root, rt, nextId++, name, props));
  } catch (err) {
    console.error(`blood-boot: failed to hydrate "${name}"`, err);
    return;
  } finally {
    booting.delete(root);
  }
  const wait = failed.get(root);
  if (!wait) return;
  failed.delete(root);
  root.removeEventListener("click", wait.onTap, true);
  for (const e of wait.taps) e.target.dispatchEvent(new MouseEvent("click", e));
}

// Tries again on the next tap in `root`, or when the connection is back. Taps on plain buttons, which do nothing
// without the app, wait for it. Links, form controls and submits keep working natively.
function retryLater(root, err) {
  if (!failed.has(root)) {
    const taps = [];
    const onTap = (e) => {
      const b = e.target.closest?.("button");
      if (b && (b.type !== "submit" || !b.form) && !b.hasAttribute("data-bw-tap")) {
        e.stopPropagation();
        taps.push(e);
      }
      bootOne(root);
    };
    failed.set(root, { taps, onTap });
    root.addEventListener("click", onTap, true);
  }
  root.dispatchEvent(new CustomEvent("bw-load-error", { bubbles: true, detail: err }));
}

window.addEventListener("online", () => { for (const root of [...failed.keys()]) bootOne(root); });

async function bootAll() {
  for (const root of document.querySelectorAll("[data-bw-island]")) await bootOne(root);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", bootAll, { once: true });
} else {
  bootAll();
}
