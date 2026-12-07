"""Voice command understanding with Claude, used by serve_demo.py (POST /api/voice).

Optional: the web page already understands common Vietnamese commands on its own.
This module is only asked about sentences the page could not parse.

Enable:  pip install anthropic
         ant auth login        # or set ANTHROPIC_API_KEY
Disable: set KINEVERSE_VOICE_AI=0
"""
import json
import os
from pathlib import Path

MODEL = "claude-opus-5-5"

try:
    import anthropic
except ImportError:  # SDK not installed -> page uses its local parser only
    anthropic = None

ACTION_TYPES = ["place", "select", "deselect", "scale", "reset_size", "rotate", "move",
                "top_view", "frame", "parts", "none"]

SCHEMA = {
    "type": "object",
    "properties": {
        "reply": {"type": "string"},
        "actions": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "type": {"type": "string", "enum": ACTION_TYPES},
                    "part": {"type": "integer"},
                    "direction": {"type": "string", "enum": ["up", "down", "left", "right", "near", "far", "cw", "ccw", ""]},
                    "amount": {"type": "number"},
                    "back": {"type": "boolean"},
                },
                "required": ["type", "part", "direction", "amount", "back"],
                "additionalProperties": False,
            },
        },
    },
    "required": ["reply", "actions"],
    "additionalProperties": False,
}

SYSTEM = """You turn spoken Vietnamese commands into actions for a 3D assembly scene (Unity, "Cầu Rồng" / Dragon Bridge model) and write a short Vietnamese reply.

Actions (fields: type, part, direction, amount, back):
- place: put a part from the tray onto the field (it becomes selected).
- select / deselect: choose a part / clear the selection.
- scale: resize. direction "up" = bigger, "down" = smaller; amount = percent change (e.g. 25; "gấp đôi" = 100).
- reset_size: back to the original size.
- rotate: turn around the vertical axis. direction "cw" or "ccw"; amount = degrees (one full turn = 360).
- move: slide the part. direction left/right/up/down, or near/far (toward/away from the viewer); amount = percent of view width (small 5, normal 12, far 25); back=true to go there and come back ("qua lại").
- top_view: toggle the top view. frame: re-frame the camera. parts: open/close the parts tray.
- none: nothing to do (chit-chat, or the user named something not in the scene).

part = the part index from the list in the request, or -1 for "the currently selected part" (nó, cái này, or no part named).
Use direction "" and amount 0 when they do not apply, back=false unless asked.
Several commands in one sentence -> several actions in order.
If the user names an object that is not in the parts list (for example a train, "toa tàu", "đầu tàu"), return a single "none" action and say in the reply that the current scene does not have it, listing what it does have.
reply: one short, friendly Vietnamese sentence saying what you are doing (or why not). No markdown."""

_client = None


def _has_credentials():
    if os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"):
        return True
    return (Path.home() / ".config" / "anthropic").exists()  # `ant auth login` profile


def status():
    if os.environ.get("KINEVERSE_VOICE_AI") == "0":
        return {"ai": False, "reason": "disabled (KINEVERSE_VOICE_AI=0)"}
    if anthropic is None:
        return {"ai": False, "reason": "pip install anthropic"}
    if not _has_credentials():
        return {"ai": False, "reason": "ant auth login, or set ANTHROPIC_API_KEY"}
    return {"ai": True, "model": MODEL}


def understand(text, parts, selected):
    """Returns (http_status, body_dict)."""
    st = status()
    if not st["ai"]:
        return 503, {"error": "AI not available: " + st["reason"]}
    global _client
    if _client is None:
        _client = anthropic.Anthropic()

    parts_desc = "\n".join(
        f'- {p.get("index")}: {p.get("name")}{" (on the field)" if p.get("on_field") else " (still in the tray)"}'
        for p in parts if isinstance(p, dict)
    )
    user = (f"Parts in the scene:\n{parts_desc}\n"
            f"Currently selected: {selected or 'nothing'}\n\n"
            f"Spoken command: {text}")
    try:
        resp = _client.beta.messages.create(
            model=MODEL,
            max_tokens=4096,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": SCHEMA}},
            system=SYSTEM,
            messages=[{"role": "user", "content": user}],
        )
    except anthropic.AuthenticationError:
        return 502, {"error": "Claude API: sai hoặc thiếu thông tin đăng nhập (ant auth login / ANTHROPIC_API_KEY)"}
    except anthropic.RateLimitError:
        return 502, {"error": "Claude API: vượt giới hạn tốc độ, thử lại sau"}
    except anthropic.APIStatusError as e:
        return 502, {"error": f"Claude API lỗi {e.status_code}"}
    except anthropic.APIConnectionError:
        return 502, {"error": "Không kết nối được Claude API (kiểm tra Internet)"}

    if resp.stop_reason == "refusal":
        return 200, {"reply": "Mình không thể làm theo yêu cầu này.", "actions": []}
    text_block = next((b.text for b in resp.content if b.type == "text"), None)
    if not text_block:
        return 502, {"error": f"Claude API: không có nội dung (stop_reason={resp.stop_reason})"}
    try:
        data = json.loads(text_block)
    except json.JSONDecodeError:
        return 502, {"error": "Claude API: JSON không hợp lệ"}
    return 200, {"reply": data.get("reply", ""), "actions": data.get("actions", []), "model": resp.model}
