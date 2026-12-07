import { bindFullscreen } from "./fullscreen.js";
import { createPartsMouse } from "./synthetic-mouse.js";
import { createGestureCore } from "./gesture-core.js";
import { CameraHandController } from "./camera-hand.js";
import { UnityHostBridge } from "./unity-bridge.js";
import { createVoiceControl } from "./voice-control.js";
const $ = id => document.getElementById(id);
const controlsToggle = $("controls-toggle");
const controlsPopup = $("controls-popup");

function setControlsOpen(open) {
  controlsPopup.hidden = !open;
  controlsToggle.setAttribute("aria-expanded", String(open));
}

controlsToggle.addEventListener("click", () => setControlsOpen(controlsPopup.hidden));
document.addEventListener("pointerdown", event => {
  if (!controlsPopup.hidden && !controlsPopup.contains(event.target) &&
      !controlsToggle.contains(event.target)) {
    setControlsOpen(false);
  }
});
window.addEventListener("keydown", event => {
  if (event.key !== "Escape" || controlsPopup.hidden ||
      document.body.classList.contains("unity-expanded")) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  setControlsOpen(false);
  controlsToggle.focus();
}, true);

// Unity WebGL listens to the keyboard on window (capture phase) and cancels keypress,
// so text boxes on the page would get no characters. Registered before Unity boots,
// this stops key events aimed at a text field from reaching Unity at all.
for (const type of ["keydown", "keypress", "keyup"]) {
  window.addEventListener(type, e => {
    if (e.target instanceof Element && e.target.closest("input[type=text], textarea")) e.stopImmediatePropagation();
  }, true);
}
const partsMouse = createPartsMouse($("unity-canvas"));
let source = "mouse", camera, bridge, ready = false, voice = null;
function setSource(next) {
  if (next !== "mouse" && next !== "camera") return;
  if (source === "camera" && next === "mouse") {
    bridge.sendCommand({source:"camera", action:"RELEASE"});
    partsMouse.cancel();
    camera?.stop();
    updatePartsDwell(null);
    $("cam-status").textContent = "Đã tắt camera";
  }
  source = next;
  document.body.classList.toggle("unity-camera-mode", source === "camera");
  if (ready) bridge.setControlMode(source);
  document.querySelectorAll("[data-source]").forEach(b => b.classList.toggle("active", b.dataset.source === source));
  $("panel-camera").classList.toggle("hidden", source !== "camera");
  $("mode-status").textContent = source === "mouse" ? "Điều khiển: Chuột" : "Điều khiển: Camera";
  console.info("[demo] control mode:", source);
}
const dwellRing = document.createElement("div");
dwellRing.className = "parts-dwell-ring";
dwellRing.hidden = true;
dwellRing.setAttribute("aria-hidden", "true");
$("unity-frame").append(dwellRing);
bindFullscreen({
  frame: $("unity-frame"), canvas: $("unity-canvas"),
  button: $("unity-fullscreen"), preview: $("cam-preview"),
  onResize: () => { partsMouse.cancel(); updatePartsDwell(null); },
});
let dwellTarget = null;
let dwellStarted = 0;
let dwellFired = false;
let partsKeyPending = false;

// Camera reach: only the central part of the webcam frame is used, so the
// whole window (sidebar Parts buttons, Unity tray at the left edge) can be
// reached without the hand leaving the frame, where MediaPipe loses it.
const REACH = {x0: 0.15, x1: 0.85, y0: 0.12, y1: 0.80};
const clamp01 = v => Math.min(1, Math.max(0, v));
function reachMap(p) {
  if (!p) return null;
  return [clamp01((p[0] - REACH.x0) / (REACH.x1 - REACH.x0)),
          clamp01((p[1] - REACH.y0) / (REACH.y1 - REACH.y0)), p[2] ?? 0];
}
// One screen point drives everything: the dwell ring, sidebar buttons,
// Unity's pointer and the Unity tray hit-test, so they never disagree.
function toScreen(p) {
  if (document.body.classList.contains("unity-expanded")) return partsMouse.pointAt(p);
  return {x: p[0] * window.innerWidth, y: p[1] * window.innerHeight};
}
function toCanvasNorm(pt) {
  const r = $("unity-canvas").getBoundingClientRect();
  const nx = (pt.x - r.left) / r.width, ny = (pt.y - r.top) / r.height;
  return nx >= 0 && nx <= 1 && ny >= 0 && ny <= 1 ? [nx, ny] : null;
}
const PARTS_BUTTONS = "#parts-toggle:enabled, #parts-list button:enabled";
const DWELL_SLOP = 28; // px: hand jitter tolerance around small buttons
function partsButtonAt(x, y) {
  const hit = document.elementFromPoint(x, y)?.closest(PARTS_BUTTONS);
  if (hit) return hit;
  let best = null, bestD = DWELL_SLOP;
  for (const b of document.querySelectorAll(PARTS_BUTTONS)) {
    if (b.offsetParent === null) continue;
    const r = b.getBoundingClientRect();
    const d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < bestD) { best = b; bestD = d; }
  }
  return best;
}

function updatePartsDwell(screenPt) {
  const pointer = screenPt;
  const x = screenPt?.x, y = screenPt?.y;
  const button = screenPt && partsButtonAt(x, y);
  const now = performance.now();
  if (button !== dwellTarget) {
    dwellTarget = button;
    dwellStarted = now;
    dwellFired = false;
  }
  dwellRing.hidden = !pointer;
  if (!pointer) return false;
  dwellRing.classList.toggle("is-dwelling", Boolean(button));
  const progress = button ? Math.min(1, (now - dwellStarted) / 800) : 0;
  dwellRing.style.left = x + "px";
  dwellRing.style.top = y + "px";
  dwellRing.style.setProperty("--progress", progress * 360 + "deg");
  if (progress === 1 && !dwellFired) {
    dwellFired = true;
    button.click();
  }
  return Boolean(button);
}

async function toggleUnityParts() {
  if (partsKeyPending) return;
  partsKeyPending = true;
  partsMouse.toggle();
  $("unity-canvas").focus({preventScroll: true});
  const key = {key:"p", code:"KeyP", keyCode:80, which:80, bubbles:true};
  window.dispatchEvent(new KeyboardEvent("keydown", key));
  await new Promise(resolve => setTimeout(resolve, 80));
  window.dispatchEvent(new KeyboardEvent("keyup", key));
  partsKeyPending = false;
}

function bindParts() {
  const toggle = $("parts-toggle");
  const list = $("parts-list");
  toggle.onclick = () => {
    list.hidden = !list.hidden;
    toggle.setAttribute("aria-expanded", String(!list.hidden));
    void toggleUnityParts();
  };

  const labels = ["Mat cau 1", "Mat cau 2", "Mat cau 3", "Mat cau 4",
    "Tru cau", "Dau rong", "Than rong", "Duoi rong"];
  labels.forEach((label, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn";
    button.textContent = (index + 1) + ". " + label;
    button.onclick = () => {
      bridge.instance.SendMessage("Part Tray", "PlaceAtCentre", index);
      voice?.notePlaced(index);
      partsMouse.close();
      $("unity-canvas").focus({preventScroll: true});
    };
    list.append(button);
  });
  toggle.disabled = false;
}

function bindVoice() {
  const btn = $("btn-voice"), cont = $("btn-voice-cont"), panel = $("panel-voice");
  voice = createVoiceControl({
    bridge, canvas: $("unity-canvas"),
    getControlMode: () => source,
    onBusyChange: b => panel.classList.toggle("busy", b),
    ui: {
      setHeard: t => { $("voice-heard").textContent = t; },
      setReply: (t, engine) => { $("voice-reply").textContent = t + (engine === "AI" ? "  (AI)" : ""); },
      setEngine: t => { $("voice-engine").textContent = t; },
      setMicActive: active => { $("mic-indicator").hidden = !active; },
      setListening: (on, keepOn) => {
        btn.classList.toggle("listening", on);
        btn.textContent = on ? "■ Dừng nghe" : "🎤 Nói (F2)";
        cont.classList.toggle("active", Boolean(on && keepOn));
      },
      speakEnabled: () => $("voice-speak").checked,
    },
  });
  window.kineverseVoice = voice; // Console: kineverseVoice.handle("phóng to đầu rồng")
  btn.onclick = () => voice.startListening(false);
  cont.onclick = () => voice.startListening(true);
  btn.disabled = cont.disabled = false;
  $("voice-form").onsubmit = e => {
    e.preventDefault();
    const t = $("voice-text").value; $("voice-text").value = "";
    voice.handle(t);
  };
  window.addEventListener("keydown", e => {
    if (e.code === "F2" && e.isTrusted && !e.repeat) { e.preventDefault(); voice.startListening(false); }
  }, true);
}

async function init() {
  bridge = new UnityHostBridge({onState: state => console.info("[Unity state]", state)});
  document.querySelectorAll("[data-source]").forEach(b => b.onclick = () => setSource(b.dataset.source));
  window.addEventListener("keydown", e => {
    if (ready && !e.repeat && e.isTrusted && e.code === "KeyP" && !e.target.closest?.("input, textarea")) partsMouse.toggle();
    if (e.ctrlKey && e.altKey && e.code === "KeyM") { e.preventDefault(); setSource("mouse"); }
  }, true);
  $("btn-cam-start").onclick = async () => {
    if (!ready || !camera) return;
    setSource("camera");
    $("btn-cam-start").disabled = true;
    try { await camera.startWebcam(); if (source !== "camera") camera.stop(); }
    catch (err) { setSource("mouse"); $("cam-status").textContent = "Lỗi camera: " + err.message; console.error("[camera]", err); }
    finally { $("btn-cam-start").disabled = false; }
  };
  $("btn-cam-stop").onclick = () => setSource("mouse");
  ready = await bridge.tryBoot($("unity-canvas"), p => $("load-status").textContent = "Unity: " + Math.round(p*100) + "%");
  if (!ready) { $("load-status").textContent = "Không tải được Unity. Kiểm tra manifest.json và Console."; return; }
  $("load-status").textContent = "Unity sẵn sàng";
  setSource("mouse");
  bindParts();
  bindVoice();
  const core = await createGestureCore();
  $("engine-status").textContent = core.backend;
  camera = new CameraHandController({
    videoEl:$("cam-video"), canvasEl:$("cam-preview"), gestureCore:core,
    onStatus: text => { $("cam-status").textContent=text; console.info("[camera]",text); },
    onResult: res => {
      $("cam-gesture").textContent = res.gesture + " (" + Math.round((res.confidence||0)*100) + "%)";
      if (source !== "camera") return;
      const mapped = reachMap(res.pointer);
      const screenPt = mapped ? toScreen(mapped) : null;
      const canvasPtr = screenPt ? toCanvasNorm(screenPt) : null;
      // The Unity tray is inside the canvas; outside it there is nothing to grab.
      const tray = partsMouse.update(res, res.raw === "NO_HAND" ? null : canvasPtr);
      if (tray.consumed) {
        updatePartsDwell(null);
        if (tray.point) {
          dwellRing.hidden = false;
          dwellRing.classList.add("is-dwelling");
          dwellRing.style.left = tray.point.x + "px";
          dwellRing.style.top = tray.point.y + "px";
          dwellRing.style.setProperty("--progress", tray.progress * 360 + "deg");
        }
        return;
      }
      const overParts = updatePartsDwell(res.raw === "NO_HAND" ? null : screenPt);
      if (canvasPtr && !overParts) bridge.sendPointer(canvasPtr[0], canvasPtr[1]);
      for (const ev of res.events || []) {
        if (overParts && ev.action !== "RELEASE" && ev.action !== "CANCEL") continue;
        console.info("[demo SendMessage]", ev.action);
        bridge.sendCommand({source:"camera",...ev});
      }
    }
  });
  $("btn-cam-start").disabled = false;
}
init().catch(err => { console.error("[demo]",err); $("load-status").textContent = err.message; });
