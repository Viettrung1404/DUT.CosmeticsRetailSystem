# P11 · N trên Windows và Android

Tách biên bản cho emulator và máy thật. Chỉ chạy trên thiết bị thử đã có Expo Go tương thích, không chứa tài khoản cá nhân trong ứng dụng thử. Dùng dữ liệu tổng hợp. Không bật LAN, tunnel, tải ứng dụng, đăng nhập dịch vụ ngoài hoặc mở backend mặc định. Máy còn Internet qua ADB Wi-Fi và chưa chặn riêng được thì dừng trước khi mở Expo Go.

## 1. Kiểm đích và cô lập

Tại gốc repo trong PowerShell, dùng đường dẫn SDK đã cài. Chỉ xem danh sách máy trên màn hình cục bộ, không chép serial, IP hoặc tên máy vào biên bản.

```powershell
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
$emu = Join-Path $env:ANDROID_HOME 'emulator\emulator.exe'
& $adb version
& $emu -list-avds
& $adb devices -l
```

- Máy thật cần cáp dữ liệu và xác nhận USB debugging trên máy. Dùng `$device = @('-d')`. Xác nhận `& $adb @device get-state` trả `device` **trước khi** tự bật chế độ máy bay và tắt Wi-Fi. Giữ cáp. Mạng ngoài phải bị chặn suốt lượt. Nếu chỉ có ADB Wi-Fi, cần mạng thử không có Internet hoặc bằng chứng đã cô lập riêng Expo Go. Không tắt kết nối ADB duy nhất khi chưa có đường thay thế.
- Với AVD thử đã có, khởi động bằng Device Manager, chọn `$device = @('-s','emulator-5554')` với đúng số trong danh sách. Kiểm mạng độc lập như trên. Không tự tạo AVD, tải image hay cài Expo Go.
- Kiểm các dòng sau. Nếu chưa chứng minh đã chặn mạng ngoài, không tiếp tục khởi chạy ứng dụng. Cờ máy bay riêng lẻ không đủ. Không đổi quyền, cài CA hoặc đọc kho dữ liệu ứng dụng khác.

```powershell
& $adb @device shell getprop ro.build.version.release
& $adb @device shell wm size
& $adb @device shell wm density
& $adb @device shell settings get system font_scale
& $adb @device shell settings get secure default_input_method
& $adb @device shell dumpsys package host.exp.exponent | Select-String 'versionName='
& $adb @device shell settings get global airplane_mode_on
& $adb @device shell settings get global wifi_on
@(& $adb @device shell dumpsys connectivity | Select-String 'NetworkAgentInfo.*INTERNET').Count
```

## 2. Tạo bản sao mới cho mỗi lượt

Chạy từ gốc bằng PowerShell 7, Node 22.14 đã kiểm, dependency đã có. Dùng cổng trống 8094 để giữ nguyên Metro 8081 đang dùng. Nếu 3118 đang có Next hay dịch vụ khác, dừng lượt HTTP và chọn thời điểm khác. Không nối nhầm dịch vụ.

```powershell
$root = (Get-Location).Path
node mobile/scripts/sync-agent.cjs --check
if ($LASTEXITCODE) { throw 'Đồng bộ chưa khớp' }
$dir = Join-Path $root ('.tmp\native-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $dir | Out-Null
robocopy "$root\mobile" $dir /E /XJ /XD .expo .git dist dist-* /XF .env* /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8 -or !(Test-Path "$dir\node_modules\expo\bin\cli")) { throw 'Bản sao thiếu dependency' }
Copy-Item "$root\frontend\tests\fixtures\agent-clients\samples.ts" "$dir\tests\manual\samples.ts"
$env:NODE_OPTIONS = '--require="' + "$root\backend\test\agent-offline.cjs" + '"'
$env:EXPO_NO_DOTENV = '1'
$env:EXPO_NO_TELEMETRY = '1'
$env:EXPO_OFFLINE = '1'
$env:CI = 'true'
$env:EXPO_PUBLIC_AGENT_LAB = $null
Set-Location $dir
$dir
```

Chọn **một** entry cho bản sao. Bản gốc không đăng ký các entry này. Không đưa biến bí mật của máy vào shell. Trong bản cục bộ, thanh trên chọn mẫu cho các lần gửi tiếp theo tới khi chọn mẫu khác. Mỗi lượt trễ 600 ms. Bản HTTP chỉ có nút phiên, dùng danh sách phản hồi do PC chọn lúc khởi động.

```powershell
# Lượt A · bộ chọn fixture
Set-Content -Encoding utf8 App.js "export { default } from './tests/manual/NativeAgentLab';"
# Lượt B · chỉ thay dòng trên bằng dòng sau trong bản sao khác
# Set-Content -Encoding utf8 App.js "export { NativeHttpLab as default } from './tests/manual/NativeAgentLab';"
node_modules/.bin/expo.cmd export --dev --platform android --output-dir dist-native-fixture
node --require ./tests/manual/metro-local.cjs node_modules/expo/bin/cli start --localhost --port 8094 --go
```

Không ghép `--offline` với `--localhost`. Dùng biến EXPO_OFFLINE cùng preload giới hạn listen ở loopback. Nếu Expo báo không tải được schema tài nguyên, giữ chặn mạng và ghi nhận lỗi biểu tượng hoặc font thực tế nếu có.

Trong PowerShell thứ hai đặt lại `$adb`, `$device` như bước 1. Kiểm listener chỉ có 127.0.0.1, trạng thái packager và mapping trước khi mở. Nếu đã có mapping trùng, kiểm chủ sở hữu, không ghi đè.

```powershell
Get-NetTCPConnection -State Listen -LocalPort 8094 | Select-Object LocalAddress,LocalPort
curl.exe --noproxy '*' -fsS http://127.0.0.1:8094/status
& $adb @device reverse --list
& $adb @device reverse --no-rebind tcp:8094 tcp:8094
if ($LASTEXITCODE) { throw 'Không tạo được reverse' }
& $adb @device shell am start -a android.intent.action.VIEW -d exp://127.0.0.1:8094 -p host.exp.exponent
```

Bản A phải hiện nhãn **Fixture cục bộ**, bản B **Fixture loopback**. Chỉ thử các màn hình gốc với App.js nguyên bản và EXPO_PUBLIC_AGENT_LAB=1 trong development đã cô lập cả API ngoài luồng. Stack fixture chỉ chứa màn hình thử. Kiểm AppNavigator, trạng thái chưa khả dụng, màn tìm kiếm và Trợ giúp riêng. Không cấp token, không giả phiên BFF. Khi thiếu origin trang web tin cậy thì không mở URL lạ.

## 3. Lượt A · thao tác trên thiết bị

| Ca | Cách thử và bằng chứng cần ghi |
|---|---|
| UI-01 | Chọn results, nhập và gửi, đối chiếu A 280.000 đ, B 15/30 ml 160.000/290.000 đ. Lần lượt chọn comparison, decline, policy rồi gửi từng tin. Chọn orders trước khi xem đơn, tracking trước Theo dõi O1, eligibility trước Điều kiện trả O1. Mở lại danh sách, chọn unverified rồi Theo dõi O1, phải báo chưa xác minh. |
| UI-02 | Tìm hai serum, chọn clarify rồi hỏi chai thứ hai tại Đà Nẵng. Chọn stock trước khi bấm 30 ml. Lặp với unknown, không báo hết hàng. Dùng W/I cho mã biến thể trùng dung tích, số lần tra và timeout thực của adapter kho. N chỉ kiểm hiển thị. |
| UI-03 | Bấm nhanh hai lần và Enter trước ACK. Thấy trạng thái chờ ngay, bộ đếm tăng 1. Chọn pending, gửi, chọn offline rồi Gửi lại, chọn results rồi Gửi lại. Bắt đầu lại khi đang chờ, gửi lượt mới, không nhận lại thẻ cũ. Xác minh nội dung retry ở B. |
| UI-04 | Bấm nguồn policy, cuộn tới thông báo không mở được khi thiếu origin, trình duyệt không bật. Thử outside, không còn nguồn bấm được. Xem link mở đúng trang trên P riêng. |
| UI-05 | Khi đang có đơn và nháp, nhập dở, bấm logout và login. Thử lại trong lúc chờ. Đưa app xuống nền, quay lại. Không còn thẻ, nháp, nội dung nhập, lựa chọn cũ, không tăng bộ đếm đến khi bấm mới. Đây là sự kiện phiên tổng hợp. |
| UI-06 | Sau results chọn ready, nhấn Lưu yêu thích. Chọn draft trước khi gửi riêng. Chọn saved trước Xác nhận lưu. Tạo lượt mới với cancelled và Hủy. Thử offline khi quyết định, không tự báo thành công. Chọn đúng mẫu biên nhận rồi chủ động Thử lại. Không bấm được quyết định ngược khi chưa rõ kết quả. |

Mở Gboard và gõ ở cả **Tin nhắn / Gửi** và **Tin nhắn yêu thích / Gửi riêng**. Cuộn qua thẻ dài, đóng mở bàn phím rồi thử gửi, retry và bấm nguồn. Dùng kích thước thực và thử 320, 390 đơn vị nếu có sẵn. Mỗi lần ghi chiều rộng, font, tọa độ pixel theo cùng ảnh. Cả hai cạnh dưới ô và nút phải ở trên hoặc sát mép trên bàn phím và bấm được. Kiểm nội dung còn nguyên khi chưa gửi. Dùng ảnh chụp thiết bị thử, cắt status bar, gợi ý cá nhân và che mọi định danh trước khi lưu. Không thu màn hình ứng dụng khác.

### Hồi quy Android khi bàn phím mở sau thẻ dài

Từ gốc repo, chạy các lệnh sau trong PowerShell riêng. Dùng đúng bản thử A trên USB và chờ hết hiệu ứng mở bàn phím trước khi đo. Script chỉ đọc cửa sổ Expo Go và cây giao diện trong bộ nhớ, xuất nhãn và tọa độ hai điều khiển.

1. Gõ nội dung thử ở ô đầu, giữ Gboard mở và chạy `node mobile/tests/manual/check-keyboard.cjs public`. Bấm Gửi hai lần nhanh cùng Enter, kiểm bộ đếm tăng 1.
2. Sau khi có hai thẻ results, cuộn xuống cuối, **đóng bàn phím trước khi chạm lại ô nhập**. Gõ tin tiếp theo. Không cuộn tay sau khi bàn phím mở. Chạy lại lệnh public. Trước sửa, ca đầu đạt nhưng ca sau có đỉnh ô ở 1443 px, dưới mép IME 1414 px.
3. Chọn ready, mở lưu và cuộn tới ô riêng. Đóng rồi mở Gboard ở ô riêng, gõ dữ liệu thử và chạy `node mobile/tests/manual/check-keyboard.cjs wish`. Thử lại sau khi có nháp. Xác minh gõ tiếp được, giữ nội dung, cuộn và bấm Gửi riêng được.
4. Yêu cầu ô đang có focus và nút bật. Chiều cao hiển thị tối thiểu 46 dp cho ô và 44 dp cho nút. Cả hai đáy không vượt quá mép trên IME. Lưu ảnh đã lọc cho từng ô cùng kết quả lệnh. Không tính trường hợp tự cuộn tay để làm lộ ô sau khi mở bàn phím.

## 4. Lượt B · lưu lượng HTTP thật, BFF giả

Trước lần gửi đầu, mở PowerShell thứ ba ở gốc. Đặt `$root = (Get-Location).Path` và `$dir` bằng thư mục bản B đã in. Dừng nếu cổng 3118 bị chiếm. Không gắn Next, Nest hay tài khoản thật. Không thêm header chọn fixture. Chọn thứ tự DTO qua đối số PC.

```powershell
$env:NODE_OPTIONS = '--require="' + "$root\backend\test\agent-offline.cjs" + '"'
Set-Location $dir
node --experimental-strip-types tests/manual/mock-bff.cjs pending results orders ready draft saved results ready draft cancelled unauthorized disabled results
```

1. Chờ `Mock BFF ready`. Tại cửa sổ thứ hai xác nhận `Get-NetTCPConnection -State Listen -LocalPort 3118` chỉ có 127.0.0.1 thuộc mock vừa mở rồi chạy `& $adb @device reverse --no-rebind tcp:3118 tcp:3118`. Chỉ tiếp tục nếu tạo thành công.
2. Gửi công khai rồi Gửi lại. Đọc 202, 200, `repeat=true` ở lần 2, không in body. Xem đơn, mở lưu, gửi riêng, xác nhận. Bắt đầu lại, tìm lại, mở lưu, gửi riêng, hủy. Thử lại xem đơn để nhận 401. Kiểm xóa dữ liệu, nhấn login và xác nhận không tự gửi. Chủ động gửi công khai để nhận 503, không tự retry. Bấm login để tạo lượt mới và gửi để nhận results, không khôi phục dữ liệu riêng. Đây là mô phỏng ở biên, không chứng minh ghi DB hay xác thực phiên thật.
3. Thử mất kết nối **riêng**, khởi động lại mock với `results ready draft saved` hoặc `results ready draft cancelled`. Khi có nháp, gỡ **chỉ** mapping 3118 vừa tạo bằng `& $adb @device reverse --remove tcp:3118`, bấm quyết định. Giữ máy bay, giữ Metro. Nối lại cùng lệnh reverse, đợi để xác nhận không tự gửi, sau đó bấm Thử lại. Chỉ có một quyết định tới mock, đúng đường và biên nhận. Phân biệt cắt đường này với lỗi JS mẫu offline, mất ACK sau ghi ở P và thao tác tắt mạng hệ điều hành.
4. Đối chiếu số lần bấm với năm đích POST và mã từ mock. 400 là lỗi hình dạng, thông tin cấm, sai đích hoặc hết mẫu, không tính PASS. Mock chỉ ghi path đã duyệt, status và cờ trùng nội dung liền trước. Quan sát độc lập mọi đích của tiến trình bằng công cụ mạng đã được phép trên máy thử, tính cả kết nối bị chặn, tách Metro và luồng nền của Expo Go. Không suy ra 0 lần thử gọi AWS/Worker từ log máy chủ. Nếu công cụ không thấy mọi đích, ghi BLOCKED.
5. Kiểm log theo PID của Expo Go trong khoảng thử, lỗi hiển thị và thao tác ghi storage bằng dấu tổng hợp riêng. Chỉ ghi số khớp, không lưu logcat, HAR, cookie, mã yêu cầu, nội dung riêng hoặc giá trị khóa. Không mở sandbox hay dữ liệu có sẵn. Nếu không quan sát được storage, ghi BLOCKED cho dòng đó. Không dùng proxy giải mã, không cài chứng chỉ. Thoát app thử trước khi khôi phục mạng.
6. Dừng tiến trình lab bằng Ctrl+C. Gỡ đúng mapping do lượt này tạo với `& $adb @device reverse --remove tcp:3118` và `& $adb @device reverse --remove tcp:8094`. Không dùng remove-all. Không đổi 8081. Ghi riêng phiên bản, số đo và giới hạn tại [3.3](../../../docs/3-planning/customer-agent/evidence/complete-customer-agent-clients/3.3.md) và [4.2](../../../docs/3-planning/customer-agent/evidence/complete-customer-agent-clients/4.2.md).
