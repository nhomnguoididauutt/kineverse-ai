import asyncio
import json
import websockets

PORT = 8766
core = None
web = None

async def send(ws, obj):
    if ws is None:
        return False
    try:
        await ws.send(json.dumps(obj))
        return True
    except Exception:
        return False

async def handle_core(ws):
    global core
    core = ws
    print("[relay] core connected", flush=True)
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if not isinstance(msg, dict):
                continue
            t = msg.get("type")
            if t == "connect":
                await send(ws, {"type": "connect_ack", "protocol": msg.get("protocol"), "server": "kineverse-relay"})
            elif t in ("interaction", "device_status"):
                ok = await send(web, msg)
                if t == "interaction" and not ok:
                    await send(ws, {"type": "interaction_ack", "message_id": msg.get("message_id"), "status": "error", "error_code": "browser_not_connected", "error": "browser_not_connected"})
    finally:
        if core is ws:
            core = None
        print("[relay] core disconnected", flush=True)

async def handle_web(ws):
    global web
    web = ws
    print("[relay] browser connected", flush=True)
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except ValueError:
                continue
            if isinstance(msg, dict) and msg.get("type") == "interaction_ack":
                print("[relay] ACK " + json.dumps(msg), flush=True)
                await send(core, msg)
    finally:
        if web is ws:
            web = None
        print("[relay] browser disconnected", flush=True)

async def handler(ws, path=None):
    path = path or getattr(ws, "path", "") or getattr(getattr(ws, "request", None), "path", "") or ""
    if path == "/interaction":
        await handle_core(ws)
    elif path == "/web":
        await handle_web(ws)
    else:
        await ws.close()

async def main():
    async with websockets.serve(handler, "127.0.0.1", PORT, ping_interval=None):
        print(f"[relay] listening on ws://127.0.0.1:{PORT} (/interaction, /web)", flush=True)
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
