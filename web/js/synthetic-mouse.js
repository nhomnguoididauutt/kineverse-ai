export function createPartsMouse(canvas) {
  let open = false;
  let pending = null;
  let dragging = false;
  let pinching = false;
  let blocked = false;

  function pointAt(pointer) {
    const rect = canvas.getBoundingClientRect();
    let {width, height} = rect;
    if (getComputedStyle(canvas).objectFit === "contain" && canvas.height) {
      const aspect = canvas.width / canvas.height;
      width = Math.min(width, height * aspect);
      height = width / aspect;
    }
    const left = rect.left + (rect.width - width) / 2;
    const top = rect.top + (rect.height - height) / 2;
    return {x: left + pointer[0] * width, y: top + pointer[1] * height, left, top, width, height};
  }

  function slotAt(p, margin = 0) {
    // CanvasScaler in PartTray.cs: 1920x1080, match 0.5.
    const scale = Math.sqrt(p.width / 1920 * p.height / 1080);
    const x = (p.x - p.left) / scale;
    const y = (p.y - p.top) / scale - 82;
    if (x < 44 - margin || x > 202 + margin || y < -margin) return -1;
    const row = Math.min(7, Math.max(0, Math.floor((y + margin) / 124)));
    return y >= row * 124 - margin && y <= row * 124 + 118 + margin ? row : -1;
  }

  function emit(type, p, buttons) {
    const options = {
      clientX: p.x, clientY: p.y, button: 0, buttons, bubbles: true,
      pointerId: 1, pointerType: "mouse", isPrimary: true,
    };
    canvas.dispatchEvent(new PointerEvent(type.replace("mouse", "pointer"), options));
    canvas.dispatchEvent(new MouseEvent(type, options));
  }

  function cancel() {
    if (dragging) {
      const rect = canvas.getBoundingClientRect();
      const outside = {x: rect.left - 10, y: rect.top - 10};
      emit("mousemove", outside, 1);
      emit("mouseup", outside, 0);
    }
    dragging = pinching = blocked = false;
    pending = null;
  }

  return {
    cancel,
    pointAt,
    toggle() { open = !open; },
    close() { open = false; },
    update(result, pointer) {
      const held = result.gesture === "PINCH";
      const p = pointer ? pointAt(pointer) : null;
      const now = performance.now();
      if (!p) {
        const consumed = dragging || pending !== null || blocked;
        cancel();
        return {consumed};
      }
      if (held && !pinching && open) {
        const row = slotAt(p);
        if (row >= 0) pending = {row, started: now};
      }
      pinching = held;

      if (dragging) {
        emit("mousemove", p, held ? 1 : 0);
        if (!held) {
          emit("mouseup", p, 0);
          dragging = false;
        }
        return {consumed: true};
      }
      if (blocked) {
        if (!held) blocked = false;
        return {consumed: true};
      }
      if (!pending) return {consumed: false};
      if (!held || slotAt(p, 3) !== pending.row) {
        pending = null;
        blocked = held;
        return {consumed: true};
      }

      const progress = Math.min(1, (now - pending.started) / 250);
      if (progress === 1) {
        canvas.focus({preventScroll: true});
        emit("mousemove", p, 0);
        emit("mousedown", p, 1);
        dragging = true;
        open = false;
        pending = null;
      }
      return {consumed: true, progress, point: p};
    },
  };
}
