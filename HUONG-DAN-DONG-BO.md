# Hướng dẫn bật Đồng bộ đám mây giữa các thiết bị (Miễn phí)

English Reader hỗ trợ đồng bộ **tự động** giữa máy tính, điện thoại và máy tính bảng bằng một **kho GitHub riêng tư (Private Repository)** — hoàn toàn miễn phí và bảo mật.

* **Được đồng bộ:** File sách `.epub`, văn bản dán, tiến độ đọc, từ vựng & lịch ôn SM-2, highlight 4 màu, sổ tay sách/chương, cài đặt giao diện và thời gian đọc.
* **KHÔNG đồng bộ (chỉ lưu cục bộ từng máy):** `Gemini API key`, `Google Translation API key` và `GitHub Token`.
* **Chế độ tải sách thông minh:** Khi mở trên thiết bị mới, toàn bộ danh sách sách sẽ hiện ra ngay. File `.epub` chỉ tải về khi bạn bấm mở sách (hoặc bấm nút **⬇ Tải đọc offline**) — tải 1 lần là đọc offline vĩnh viễn.

---

## Bước 1: Tạo 1 kho GitHub riêng tư để chứa dữ liệu (30 giây)
1. Đăng nhập GitHub → bấm dấu **+** góc trên bên phải → **New repository**.
2. Điền:
   * **Repository name:** `english-reader-data`
   * **Visibility:** chọn **Private** (rất quan trọng để dữ liệu & sách của bạn luôn riêng tư).
   * Tích chọn **Add a README file** (để kho được khởi tạo sẵn nhánh `main`).
3. Bấm **Create repository**.

---

## Bước 2: Tạo Fine-grained Personal Access Token (30 giây)
1. Mở trang tạo token: https://github.com/settings/personal-access-tokens/new
2. Điền:
   * **Token name:** `English Reader Sync`
   * **Expiration:** chọn thời hạn (ví dụ `1 year` hoặc `No expiration` nếu không muốn tạo lại).
   * **Repository access:** chọn **Only select repositories** → chọn đúng kho `english-reader-data`.
   * Mở mục **Permissions → Repository permissions → Contents** → đổi sang **Read and write**.
3. Kéo xuống dưới cùng bấm **Generate token** → **Copy** đoạn mã `github_pat_…` vừa tạo (lưu tạm vào nơi an toàn để nhập cho điện thoại).

---

## Bước 3: Nhập vào English Reader trên từng thiết bị
1. Mở English Reader → bấm biểu tượng **⚙ Cài đặt** (hoặc **☁️** ở góc trên bên phải).
2. Kéo xuống mục **☁️ Đồng bộ đám mây (Kho GitHub riêng tư)**:
   * **Tên kho:** nhập dạng `nduccanh6-a11y/english-reader-data` (thay bằng tên tài khoản & tên kho của bạn).
   * **GitHub Personal Access Token:** dán mã `github_pat_…`.
3. Bấm **🔌 Kiểm tra kết nối** → thấy báo `✓ Kết nối thành công ... Private (riêng tư ✓)`.
4. Bấm **🔄 Đồng bộ ngay** để đẩy toàn bộ dữ liệu hiện tại lên kho riêng tư.
5. Lặp lại bước 3 trên điện thoại / máy tính khác — từ đó trở đi mọi thay đổi sẽ tự động đồng bộ ngầm mỗi khi có mạng!
