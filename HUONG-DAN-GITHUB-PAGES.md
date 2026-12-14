# Hướng dẫn đưa English Reader lên GitHub Pages (Miễn phí)

Toàn bộ dự án gồm 28 tệp nhỏ (tệp lớn nhất là từ điển `data/dict.tsv` khoảng 10,1 MB), hoàn toàn phù hợp để đưa lên **GitHub Pages** miễn phí và mở bằng đường link trên cả máy tính lẫn điện thoại.

> **Lưu ý về riêng tư:** Sách EPUB, từ vựng, highlight, sổ tay và API key của bạn **chỉ lưu trên trình duyệt của từng thiết bị**, không hề gửi lên GitHub.

---

## Cách 1: Không cần cài phần mềm nào (Upload thẳng trên web GitHub)

### Bước 1: Tạo tài khoản & kho chứa (Repository)
1. Truy cập https://github.com → đăng nhập (hoặc bấm **Sign up** để tạo tài khoản miễn phí).
2. Bấm dấu **+** ở góc trên bên phải → chọn **New repository**.
3. Điền:
   - **Repository name:** `english-reader` (hoặc tên tuỳ thích).
   - Chọn **Public** (GitHub Pages miễn phí yêu cầu kho Public).
   - Bấm **Create repository**.

### Bước 2: Tải thư mục dự án lên
1. Ở trang kho vừa tạo, bấm dòng chữ xanh **uploading an existing file** (hoặc **Add file → Upload files**).
2. Mở thư mục `C:\Users\VKS\OneDrive\Desktop\EnglishReader` trên máy tính.
3. Chọn **tất cả các tệp và thư mục con** bên trong (`index.html`, `manifest.webmanifest`, `sw.js`, `.nojekyll`, `css`, `data`, `icons`, `js`, `lib`) — có thể bỏ qua `chay-thu.bat` và `tools` — rồi **kéo thả cùng lúc** vào khung upload trên trình duyệt.
4. Chờ thanh tải lên chạy xong (tệp `dict.tsv` 10 MB mất khoảng 10–20 giây).
5. Bấm nút xanh **Commit changes**.

### Bước 3: Bật GitHub Pages
1. Vào tab **Settings** (bánh răng ở thanh trên cùng của kho).
2. Ở menu bên trái, chọn **Pages**.
3. Trong mục **Build and deployment**:
   - **Source:** chọn **Deploy from a branch**.
   - **Branch:** chọn `main` và thư mục `/ (root)` → bấm **Save**.
4. Chờ 1–2 phút rồi tải lại trang **Settings → Pages**: bạn sẽ thấy đường link dạng:
   `https://<tên-tài-khoản>.github.io/english-reader/`

---

## Cách 2: Dùng GitHub Desktop (dễ cập nhật sau này)
1. Tải và cài **GitHub Desktop** tại https://desktop.github.com rồi đăng nhập tài khoản GitHub.
2. Chọn **File → Add local repository…** → chọn thư mục `C:\Users\VKS\OneDrive\Desktop\EnglishReader` → nếu hỏi tạo repo mới thì bấm **Create a repository**.
3. Bấm **Publish repository** (bỏ tích *Keep this code private* để dùng GitHub Pages miễn phí).
4. Làm **Bước 3** ở trên để bật GitHub Pages.

---

## Cài như App thật & dùng Offline trên điện thoại / máy tính

Sau khi có link `https://<tên-tài-khoản>.github.io/english-reader/`:

- **Lần mở đầu tiên:** chờ khoảng 5–10 giây để ứng dụng tự tải và lưu đệm bộ từ điển 10 MB vào bộ nhớ trình duyệt. Từ lần sau mở lên sẽ **tức thì và chạy được ngay cả khi tắt Wi-Fi / 4G**.
- **Trên máy tính (Chrome / Edge):** bấm nút **📲 Cài như App** ngay trên màn hình chính của English Reader (hoặc biểu tượng cài đặt ở góc phải thanh địa chỉ).
- **Trên điện thoại Android (Chrome):** bấm **📲 Cài như App** hoặc menu **⋮ → Thêm vào màn hình chính / Cài đặt ứng dụng**.
- **Trên iPhone / iPad (Safari):** bấm nút **Chia sẻ (⬆)** ở cạnh dưới → chọn **Thêm vào MH chính (Add to Home Screen)** → **Thêm**.

### Chuyển dữ liệu giữa máy tính và điện thoại
- Trên máy cũ: bấm **💾 Sao lưu** → gửi file `.json` qua Zalo/Drive/Email.
- Trên máy mới: mở English Reader → bấm **📥 Khôi phục** → chọn file `.json` đó (toàn bộ từ vựng, lịch ôn SM-2, highlight, sổ tay và tiến độ đọc sẽ được khôi phục nguyên vẹn).
