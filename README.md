# SpaceMotion Happy Case

## Chạy
Nhấp đúp start_demo.bat (hoặc chạy lệnh start_demo.bat). Trang http://localhost:8000 là web/index.html.
Dừng bằng stop_demo.bat. Không chạy core Python hoặc relay cho demo này.
Yêu cầu: Python 3.10+ có trong PATH, Chrome/Edge có WebGL, webcam và quyền Camera.
Không cần npm, pip, cv2 hay kết nối Internet để chạy các tài nguyên demo đã đóng gói.

## Điều khiển
UI web là chủ control mode: khởi động ở mouse. Nút Camera gọi setControlMode("camera"); nút Chuột hoặc Ctrl+Alt+M gọi setControlMode("mouse"), thả vật và tắt webcam.
Không dùng phím 1/2 để đổi nguồn vì Unity dùng chúng cho kích thước.
Chuột: P mở Parts, click part để đặt vào sân; RMB chọn/bỏ chọn, giữ LMB kéo part đã chọn.
R + RMB xoay part; S + cuộn đổi kích thước; M bật/tắt Top View; F căn khung; F1 Controls.
Camera: chọn Camera, Bật Webcam và cho phép quyền. Xòe tay ACTIVATE; trỏ một ngón SELECT;
chụm cái-trỏ GRAB; giữ chụm và di chuyển MOVE; mở chụm RELEASE; hai ngón SWITCH_MODE (Move/Rotate/Scale); nắm tay CANCEL.
Overlay trên preview vẽ landmarks và con trỏ. Console có [demo SendMessage] cho lệnh cử chỉ.

## Tài nguyên
Chỉ một instance Unity do web/js/unity-bridge.js tạo. Demo không nạp core-link.js.
web/manifest.json trỏ tới Build/SpaceMotion-WebGL-temp.* trong happycase/unity-build.
serve_demo.py phục vụ web/, route /unity-build/ dùng thư mục build riêng; .br có Content-Encoding: br; Cache-Control: no-store.
MediaPipe tasks-vision 0.10.18 ở web/vendor/mediapipe, gồm bundle và WASM SIMD/non-SIMD.
Model ở web/models/hand_landmarker.task; Rust ở web/pkg/. Không tải Three.js/fallback scene trong demo.
Các file api/, scene-dragon.js, glove-serial.js được giữ từ bản copy nhưng không được app demo nạp.

## Sự cố
Camera: kiểm tra biểu tượng quyền Camera ở thanh địa chỉ, Windows camera privacy, đóng ứng dụng khác đang dùng webcam.
Nếu chờ quyền quá 15 giây, app báo timeout và trở về chuột; cấp quyền rồi thử lại.
Cổng 8000 bận: stop_demo.bat chỉ dừng đúng demo do launcher quản lý. Server khác phải dừng ở cửa sổ đã chạy nó.
Ctrl+F5 để tải lại. Xem Console và demo-server.log.
Không mở trực tiếp file HTML. Dùng localhost.
Nếu đang có trang unity-build/index.html cũ mở, đóng trang đó để tránh thêm instance độc lập.

## Cập nhật Unity build
Chép Build/ và TemplateData/ mới vào happycase/unity-build.
Sửa loaderUrl, dataUrl, frameworkUrl, codeUrl trong web/manifest.json theo đúng tên và đuôi nén thực.
Không cần sửa unity-build/index.html cho demo. Không thêm core-link.js vào web/index.html.

## Để sau
control/, control/relay/: relay + core Python + găng ESP32, được giữ trên đĩa và không chạy bởi launcher.

## Giới hạn kiểm thử
Đã chạy launcher, Unity hiện UI/khay Parts, Top View nền đen không tím, Rust WASM nạp được.
Đã đặt part từ khay. Thử kéo chưa xác nhận được thay đổi vị trí; cần kiểm thử chuột thủ công trên Chrome/Edge.
MediaPipe local khởi tạo được và tới getUserMedia; chưa xác minh webcam stream hoặc nhận dạng tay thật.
Chưa kiểm thử ngắt mạng thực tế; tài nguyên được app demo nạp đều dùng đường local.
Unity có cảnh báo FSR shader không hỗ trợ trong trình duyệt thử.
CONFIRM không có nhánh xử lý trong KineverseBridge.
Thư mục SpaceMotion-WebGL-temp còn lại vì thao tác xóa bị policy của môi trường chặn.
