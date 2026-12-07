import { bindFullscreen } from "./fullscreen.js";
import { createPartsMouse, extendLeftReach } from "./synthetic-mouse.js";
import { createGestureCore } from "./gesture-core.js";
import { CameraHandController } from "./camera-hand.js";
import { UnityHostBridge } from "./unity-bridge.js";
const $ = id => document.getElementById(id);
const partsMouse = createPartsMouse($("unity-canvas"));
let source = "mouse", camera, bridge, ready = false;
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

function updatePartsDwell(pointer, canvasPointer = pointer) {
  const point = pointer && document.body.classList.contains("unity-expanded")
    ? partsMouse.pointAt(pointer)
    : null;
  const x = point?.x ?? pointer?.[0] * window.innerWidth;
  const y = point?.y ?? pointer?.[1] * window.innerHeight;
  const button = pointer && document.elementFromPoint(x, y)
    ?.closest("#parts-toggle:enabled, #parts-list button:enabled");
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
  const cursor = button ? {x, y} : partsMouse.pointAt(canvasPointer);
  dwellRing.style.left = cursor.x + "px";
  dwellRing.style.top = cursor.y + "px";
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
      partsMouse.close();
      $("unity-canvas").focus({preventScroll: true});
    };
    list.append(button);
  });
  toggle.disabled = false;
}

async function init() {
  bridge = new UnityHostBridge({onState: state => console.info("[Unity state]", state)});
  document.querySelectorAll("[data-source]").forEach(b => b.onclick = () => setSource(b.dataset.source));
  window.addEventListener("keydown", e => {
    if (ready && !e.repeat && e.isTrusted && e.code === "KeyP") partsMouse.toggle();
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
  const core = await createGestureCore();
  $("engine-status").textContent = core.backend;
  camera = new CameraHandController({
    videoEl:$("cam-video"), canvasEl:$("cam-preview"), gestureCore:core,
    onStatus: text => { $("cam-status").textContent=text; console.info("[camera]",text); },
    onResult: res => {
      $("cam-gesture").textContent = res.gesture + " (" + Math.round((res.confidence||0)*100) + "%)";
      if (source !== "camera") return;
      const pointer = res.raw === "NO_HAND" ? null : res.pointer;
      const trayPointer = extendLeftReach(pointer);
      const tray = partsMouse.update(res, trayPointer);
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
      const overParts = updatePartsDwell(pointer, trayPointer);
      if (trayPointer && !overParts) bridge.sendPointer(trayPointer[0], trayPointer[1]);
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
