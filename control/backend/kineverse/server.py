"""CoreApp: điều phối thiết bị -> Interaction Layer -> Unity."""
from __future__ import annotations

import asyncio
import logging
import time
from collections import deque

from .config import project_root
from .events import Command, InputEvent
from .inputs.camera import CameraInput
from .inputs.glove import GloveInput
from .inputs.mouse import MouseInput
from .interaction import InteractionLayer
from .recorder import Recorder
from .unity_client import UnityClient

log = logging.getLogger("core")


class CoreApp:
    def __init__(self, cfg: dict, with_mock=False, force_demo=False):
        self.cfg, self.with_mock = cfg, with_mock
        root = project_root()
        self.root = root
        self.layer = InteractionLayer(cfg)
        self.recorder = Recorder(root / cfg["data_dir"])
        self.unity = UnityClient(cfg, on_state=self._on_unity_state)
        self.mouse = MouseInput()
        self.camera = CameraInput(cfg, root, force_demo=force_demo)
        self.glove = GloveInput(cfg, root / cfg["data_dir"])
        self.devices = {"camera": self.camera, "glove": self.glove, "mouse": self.mouse}
        self.loop: asyncio.AbstractEventLoop | None = None
        self.e2e = deque(maxlen=200)
        self.in_flight = 0
        self.dropped_commands = 0
        self.unity_detail = "connecting"

    # ---- API cho thiết bị (sink) -------------------------------------------------
    def emit(self, ev: InputEvent):
        """Thread-safe."""
        if self.loop:
            self.loop.call_soon_threadsafe(self.emit_local, ev)

    def emit_local(self, ev: InputEvent):
        decision = self.layer.handle(ev)
        self.recorder.log_decision(decision)
        if decision.accepted:
            if self.in_flight >= self.cfg["interaction"]["max_in_flight"]:
                self.dropped_commands += 1
                return
            self.in_flight += 1
            asyncio.ensure_future(self._dispatch(decision.command))

    def set_device(self, source, connected, detail="", simulated=None):
        if self.loop:
            self.loop.call_soon_threadsafe(self.layer.set_device, source, connected, detail, simulated)

    def note(self, source, simulated, name):
        if self.loop:
            self.loop.call_soon_threadsafe(self.recorder.note, source, simulated, name)

    def publish_frame(self, frame: dict):
        """Compatibility sink method; preview frames are discarded without a UI."""
        del frame

    def log_info(self, text: str):
        log.info(text)

    # ---- gửi lệnh Unity --------------------------------------------------------------
    async def _dispatch(self, cmd: Command):
        try:
            result = await self.unity.send_command(cmd)
            elapsed_ms = (time.perf_counter() - cmd.t_capture) * 1000.0
            processing_ms = (elapsed_ms - result.rtt_ms) if result.rtt_ms else 0.0
            if result.status == "ACK":
                self.e2e.append(elapsed_ms)
            self.recorder.log_command(cmd, result.status, result.rtt_ms, elapsed_ms,
                                      max(processing_ms, 0.0))
        finally:
            self.in_flight -= 1

    def _on_unity_state(self, connected: bool, detail: str):
        self.unity_detail = detail

    async def _status_loop(self):
        while True:
            await asyncio.sleep(1.0)
            failover = self.layer.check_failover()
            if failover:
                self.log_info(f"Failover nguồn điều khiển: {failover[0]} -> {failover[1]}")
            if self.unity.connected:
                devices = {
                    source: {"connected": state["connected"], "detail": state["detail"],
                             "simulated": state["simulated"]}
                    for source, state in self.layer.devices.items()
                }
                await self.unity.send_json({"type": "device_status", "timestamp": time.time(),
                                            "active_source": self.layer.active, "devices": devices})

    # ---- khởi chạy -------------------------------------------------------------------
    async def run(self):
        self.loop = asyncio.get_running_loop()
        if self.with_mock:
            from .mock_unity import serve
            port = int(self.cfg["unity"]["url"].rsplit(":", 1)[1].split("/")[0])
            await serve(port, delay_ms=15, quiet=True)
            log.info("Unity Mock chạy trong cùng tiến trình")
        asyncio.ensure_future(self.unity.run())
        asyncio.ensure_future(self._status_loop())
        for device in self.devices.values():
            device.start(self)
        await asyncio.Future()
