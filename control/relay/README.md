Run run_relay.bat, then serve.py in unity-build (port 8000).
Use run_camera_relay.bat: original run_camera.bat starts --with-mock and conflicts with relay port 8766.
After every Unity build overwrites index.html, restore:
1. window.unityInstance = unityInstance; as first statement in createUnityInstance .then.
2. <script src="core-link.js"></script> before </body>.
ACK ok means SendMessage was dispatched, not confirmed successful manipulation in Unity.
