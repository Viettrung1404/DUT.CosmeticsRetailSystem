# GlowUp · Từ repo hiện có đến bản demo AI Agent có số liệu

**Sổ tay cho người làm đồ án trên Windows, VS Code và Codex**  
Bản 23/12/2026 · Dựa trên GlowUp-Bedrock.pdf v0.2. Đọc tên lớp và endpoint như thông tin cần đối chiếu với repo của bạn. Bộ hướng dẫn được tạo khi chỉ có tài liệu thiết kế, chưa có checkout mã nguồn GlowUp.

## Bắt đầu trong vài phút

1. Giải nén ZIP để có đúng đường dẫn `D:\VS_Code\DUT\PBL6\docs\3-planning\glowup-kit\GlowUp-Huong-Dan-Codex.md`. Nếu repo nằm nơi khác, đổi phần gốc. Bộ này đã kèm PDF. Nếu bạn chỉ tải Markdown, phần chạy thử bằng file cần thêm ZIP.
2. Mở thư mục `PBL6` trong VS Code. Bật Codex tại chính thư mục đó. Chọn chế độ cho phép đọc file, chỉnh sửa trong workspace và chạy terminal theo quyền hiện có. Không cấp quyền AWS cho bước cài.
3. Chạy kiểm tra ngoại tuyến ở mục A. Gửi P00, sau đó P01. Chờ kết quả từng prompt. Chỉ dẫn nằm trong khung **text** gửi Codex. Khung **powershell** để bạn tự chạy khi cần. Không cần chạy lại lệnh Codex đã hoàn tất.
4. Dùng P02 thiết lập quy ước, P03–P06 cho bản demo public. Khi bản này ổn, đi tiếp P07–P11. P12–P16 dành cho thực nghiệm, nghiệm thu và bảo vệ. Nếu sắp đến hạn, ưu tiên luồng mua sắm, RAG và đánh giá trước khi mở thêm quyền ghi.
5. ZIP có dữ liệu giả, PDF và ví dụ. Giữ riêng khỏi bundle ứng dụng, nội dung CMS, chỉ mục production và commit ngoài ý muốn. Chỉ đưa phần nhóm muốn sử dụng vào Git sau khi xem diff.

**Khi chủ động mở chat mới**, dán câu sau rồi gửi prompt cần chạy.

```text
Đọc AGENTS.md và hướng dẫn theo thư mục đang sửa, docs/3-planning/glowup-kit/GlowUp-Huong-Dan-Codex.md, docs/3-planning/customer-agent/STATUS.md nếu có, change OpenSpec đang làm và git status. Tóm tắt đúng phần còn dang dở dựa trên diff, test và file thực tế. Tiếp tục đúng mã P tôi gửi. Không tự chạy các P kế tiếp. Không commit, push, deploy, kết nối dữ liệu thật, bật dịch vụ có phí hay in bí mật. Mỗi bước hãy giải thích một quyết định kỹ thuật, một tình huống thất bại và cách tôi tự kiểm tra.
```

### Phân biệt các thành phần

| Thành phần | Vai trò | Bằng chứng cần xem |
|---|---|---|
| Codex | Đọc mã, sửa repo, chạy lệnh và test | Danh sách file thay đổi và kết quả lệnh |
| OpenSpec | Ghi lại thay đổi, yêu cầu, thiết kế và công việc | Mỗi yêu cầu truy được tới kịch bản và test |
| Evals Skills | Hướng dẫn phân tích lỗi, tạo và kiểm chứng phép đo | Tập dữ liệu, nhãn, trace và báo cáo |
| Customer Agent | Chức năng khách hàng dùng trong GlowUp | Hội thoại thực thi đúng nghiệp vụ |
| Bedrock Converse | Gợi ý công cụ hoặc diễn giải nguồn được cung cấp | Dữ liệu gọi đã lọc, số lượt gọi, token, lỗi |
| NestJS | Điều phối, giữ trạng thái và quyết định cho phép thao tác | Service nhận đúng tham số, kiểm tra đúng người, không ghi lặp |

Evals Skills không tự biến thành bộ chấm sau khi cài. Trong ZIP đã có một bộ chấm Node.js cho hai bài toán nhỏ để bạn kiểm tra quy trình trước khi tích hợp.

## A. Tự chạy một thí nghiệm trước khi sửa code

Mở Terminal → New Terminal trong VS Code, chọn PowerShell. Bắt đầu bằng kiểm tra đường dẫn. Không tạo Git repo mới nếu Git báo lỗi.

```powershell
Set-Location 'D:\VS_Code\DUT\PBL6'
Get-Location
git rev-parse --show-toplevel
git status --short
node --version
npm.cmd --version
Test-Path '.\docs\3-planning\glowup-kit\GlowUp-Bedrock.pdf'
```

Nếu chỉ các thư mục con như backend, frontend, mobile mới là Git repo, ghi nhận để P00 chọn nơi đặt spec dùng chung. Không khởi tạo cùng một đặc tả riêng cho từng app. Nếu đang có thay đổi của bạn, giữ lại, không reset hoặc stash tự động. Khi cây làm việc sạch và đúng repo, bạn có thể tạo nhánh làm việc bằng `git switch -c feat/customer-agent`. Nếu đã có nhánh thì dùng nhánh hiện tại phù hợp.

Dùng Node hiện đại, khuyến nghị cùng phiên bản với công cụ ở bước B. Chạy tại gốc PBL6.

```powershell
Push-Location '.\docs\3-planning\glowup-kit\eval'
node .\score.mjs --check
node --test .\test.mjs
cmd /d /c "node baseline.mjs > run.local.jsonl"
node .\score.mjs .\run.local.jsonl
Pop-Location
```

Bạn sẽ thấy 60 dòng hợp lệ, 10 tài liệu giả, 6 test của bộ chấm. Đối chứng từ khóa đi kèm cho kết quả dưới đây khi chạy trên dữ liệu mẫu.

| Phép đo | Kết quả | Cách hiểu |
|---|---|---|
| Định tuyến | 23/30 | Chọn đúng loại hành động. Chưa trích tham số |
| Hit@3 | 20/20 | Mỗi câu có đủ căn cứ đều có nguồn đúng trong ba kết quả đầu |
| Có nguồn và quyết định trả lời | 19/20 | P04 lấy được nguồn nhưng ngưỡng từ khóa loại mất |
| Biết báo thiếu căn cứ | 5/10 | Có năm câu trùng từ với tài liệu nhưng không có đáp án |

Đây là phép đo hai bài toán tách rời trên dữ liệu giả. Chương trình không gọi Bedrock hoặc sinh câu trả lời. Không được dùng các số này để nói GlowUp đã đạt chất lượng thực tế. Xem `eval/README.md` để hiểu chính xác từng trường.

**Bài tập nên làm ngay.** Mở `eval/inputs.jsonl`, tìm R25 và R27. Tin nhắn đều là “30 ml nhé”. R25 có trạng thái đang hỏi dung tích B tại Đà Nẵng, R27 không có. Đối chứng bỏ qua trạng thái và trả cùng một quyết định cho cả hai. Đây là lý do cụ thể để bổ sung trạng thái hội thoại và kiểm tra xem bổ sung đó có giúp ích hay không.

## B. Chuẩn bị repo và công cụ

### P00 · Khảo sát, chỉ đọc

```text
Tôi đang phát triển trợ lý mua sắm GlowUp theo docs/3-planning/glowup-kit/GlowUp-Bedrock.pdf. Đọc cả 12 trang và mục P00 trong hướng dẫn cùng thư mục. Nếu không đọc PDF được, dùng phần tóm tắt trong sổ tay, nêu giới hạn. Chỉ khảo sát, chưa sửa repo.

Xác định workspace root, các Git root, AGENTS.md áp dụng, package manager theo từng lockfile, scripts build/test/lint/typecheck, phiên bản Node, diff đang có và quy trình spec/skills đã cài. Không đọc nội dung .env hoặc khóa. Kiểm tra cả module AI cũ và test từng có để không tạo trùng.

Đối chiếu 11 công cụ trong bảng ở mục C với code. Với mỗi công cụ ghi file, tên hàm thật, kiểu tham số, nơi lấy danh tính, dữ liệu đầu ra được phép, module đã export hay chưa, test hiện có, phần phải bổ sung. Xác minh Next.js BFF, client của Expo, Redis, OpenSearch, Prisma, CMS và Worker. Nêu rõ những điều PDF mô tả nhưng repo chưa có.

Đề xuất nơi đặt một nguồn đặc tả, cách chạy test cô lập và phạm vi thay đổi đầu tiên. Nếu có nhiều repo, chỉ rõ nơi chứa tài liệu chung và cách tham chiếu từng repo. Báo đường dẫn cụ thể. Không suy đoán hàm đã tồn tại chỉ vì PDF ghi tên.
```

**Đọc câu trả lời.** Nếu Codex nói “dùng PublicCatalogService” mà chưa chỉ ra file và signature, yêu cầu nó xác minh. Nếu nó đề xuất service AI mới độc lập, yêu cầu nêu phụ thuộc nào khiến module NestJS hiện có không đáp ứng. Ưu tiên tái sử dụng đường đi đã hoạt động. Không xóa phiên bản AI trước khi có đối chứng.

### P01 · Cài và kiểm tra

```text
Dựa vào kết quả P00, thiết lập OpenSpec và Evals Skills phục vụ Codex. Chỉ cài vào phạm vi phù hợp. Xem trước các thư mục openspec, .specify, .agents/skills, .codex/skills, AGENTS.md và khối lệnh OpenSpec đời cũ. Nếu nhóm đang dùng Spec Kit hoặc đã có workflow riêng, không chồng framework quản lý spec. Dùng workflow hiện có để tạo các đầu ra tương đương và báo cách gọi.

Đọc hướng dẫn chính thức https://openspec.dev/docs/installation và https://openspec.dev/docs/setup. Nếu CLI chưa tồn tại và Node đạt yêu cầu hiện hành, dùng npm.cmd install -g @fission-ai/openspec@latest trên Windows. Không nâng cấp CLI đang dùng khi chưa xác định khả năng tương thích. Nếu Node của dự án thấp hơn yêu cầu thì dùng môi trường công cụ riêng hoặc bản standalone chính thức. Không thay runtime dự án. Ghi phiên bản thực tế và lệnh cài lại đúng phiên bản.

Với repo chưa có OpenSpec, sau khi kiểm tra openspec --version và openspec init --help, chạy openspec init --scope project --tools codex tại root đã xác định. Không dùng --force. Nếu có di tích config cũ có thể bị gỡ, giữ lại, không chạy init tự động trên nó. Kiểm tra openspec list, config và SKILL.md của openspec-propose, openspec-apply-change, openspec-archive-change.

Đọc https://github.com/ai-evals-course/evals-skills và kiểm tra nguồn cài. Dùng npx.cmd skills add https://github.com/ai-evals-course/evals-skills -a codex ở phạm vi project, chọn các skill đánh giá của repo này. Kiểm tra xung đột trước khi thay thế. Nếu terminal không tương tác, xem help rồi chọn rõ các skill, không cấp quyền cho agent khác. Kiểm tra npx.cmd skills list và file thực tế. Nếu không có Node phù hợp cho npx, giữ phần đánh giá bằng script trong ZIP và ghi rõ phần chưa cài.

Hãy in bảng công cụ, phiên bản hoặc revision, thư mục, kết quả kiểm tra, file thay đổi và cú pháp gọi. Không sửa logic sản phẩm, không gọi mô hình. Nếu bị chặn, tiếp tục các phần làm được và chỉ ra lệnh cụ thể gặp lỗi.
```

**Lệnh kiểm tra sau cài** tại root đã chọn, chỉ dùng với OpenSpec. Việc CLI được cài toàn máy và skill nằm trong repo là hai phạm vi khác nhau. Cả CLI npm và công cụ npx skills hiện yêu cầu Node từ 22.20.0. Không cần clone hai repo vào backend.

```powershell
openspec --version
openspec list
Get-ChildItem -Directory .\.agents\skills
Test-Path .\.agents\skills\openspec-propose\SKILL.md
Test-Path .\.agents\skills\evals-start\SKILL.md
npx.cmd skills list
git status --short
```

Không có change lúc mới init là bình thường. Nếu Codex chưa thấy skill, mở phiên mới ở đúng project, thử `/skills` nếu giao diện hỗ trợ hoặc gọi bằng `$openspec-propose`. Dấu $ ở đây dùng trong chat Codex. Nếu phiên bản khác, theo tên trong SKILL.md và dòng hướng dẫn init in ra. Không tự thay đổi PowerShell ExecutionPolicy toàn máy. Nếu npm.ps1 bị chặn, dùng npm.cmd, npx.cmd hoặc openspec.cmd khi bản npm tạo shim đó.

### P02 · Đặt quy tắc để Codex nhớ qua nhiều phiên

```text
Đọc kết quả khảo sát và templates/agent-rules.md trong glowup-kit. Tạo docs/3-planning/customer-agent/STATUS.md ghi hiện trạng, các Git root, đường dẫn dịch vụ đã xác minh, lệnh test an toàn, change hiện tại, phần đã chạy, giới hạn, bước tiếp theo. Tạo một bảng ánh xạ yêu cầu với test và bằng chứng, có thể nằm trong cùng file nếu ngắn.

Hợp nhất chỉ dẫn cần thiết vào AGENTS.md có phạm vi hẹp hoặc tài liệu dự án được AGENTS.md tham chiếu. Không ghi đè hướng dẫn cũ, không áp quy trình nặng cho phần khác. Nếu dùng OpenSpec thì bổ sung context và rules vào openspec/config.yaml theo schema đang cài, giữ cấu hình hiện có. Nội dung viết tiếng Việt, giữ các heading và từ khóa bắt buộc của schema.

Mỗi change có proposal, specs với WHEN/THEN, design, tasks có tiêu chí và lệnh kiểm tra. Tách test thuần, test tích hợp có hạ tầng test cô lập, test qua model thật. Mỗi bước ghi mock gì và chưa kiểm chứng gì. Áp dụng mặc định chạy ngoại tuyến, dữ liệu test riêng, không commit, push hay archive tự động. Khách thật không nhận giá hoặc tồn giả từ adapter demo. Cập nhật STATUS.md cuối từng phiên. Chạy kiểm tra cấu hình phù hợp và báo diff.
```

## C. Khóa phạm vi nghiệp vụ

Đây là bản đồ đối chiếu từ PDF trang 4, không phải xác nhận mã nguồn đã có đầy đủ. Hai quyết định clarify và decline đứng ngoài 11 công cụ. Nút điều hướng có thể là action UI chỉ trả về enum đã duyệt. Không cần cho mô hình quyền thao tác trình duyệt.

| Công cụ | Nguồn theo PDF | Ca phải kiểm tra |
|---|---|---|
| search_products | PublicCatalogService.list | “Dưới 300k” loại giá đúng 300k. “Tối đa 300k” cho phép bằng |
| compare_products | byIds, detail | So sánh hai mã đã hiển thị, cùng dung tích nếu có, nêu trường thiếu |
| check_stock | availability | Đúng sản phẩm, biến thể, khu vực. Lỗi khác số 0 |
| search_policy | ContentService.faqs và page | Trang còn hiệu lực và trích dẫn được kiểm chứng |
| open_cart | Trang chọn biến thể hoặc /cart | Không tự cộng số lượng |
| open_help | /help | Không báo đã tạo phiếu nếu mới điều hướng |
| open_order_tracking | /order-tracking | Khách vãng lai dùng biểu mẫu gốc |
| list_orders | GetCustomerOrdersUseCase.execute | Chỉ đơn của chính khách, tối đa 5 mã tạm |
| track_order | TrackingService.get | Xác minh chủ đơn trước khi đọc |
| return_eligibility | RmaEligibilityService.checkOrderEligibility | Kiểm tra từng dòng hàng, không tự gửi yêu cầu |
| draft_wishlist | WishlistService.change sau xác nhận | Nháp 5 phút, nút xác nhận ghi tối đa một lần |

### Dùng OpenSpec cho từng thay đổi

Áp dụng chu kỳ dưới đây cho từng change từ P03 trở đi. P03–P06 minh họa đầy đủ lần đầu. Ở các bước P07–P11, gửi nội dung chuyên môn của bước để tạo đề xuất, kiểm tra bằng P04 sau khi đổi tên, rồi áp dụng P05 và P06 với tên và bộ test của bước đó. Nếu dùng framework khác, giữ cùng đầu ra và bằng chứng.

| Bước | Gửi trong Codex hoặc chạy ở terminal | Bạn cần đọc |
|---|---|---|
| Tạo đề xuất | Chat `$openspec-propose ten-change` kèm yêu cầu | Có nêu việc ngoài phạm vi, tác động và ca lỗi? |
| Kiểm tra | Terminal `openspec validate ten-change --strict` | Đúng cấu trúc chưa? Lệnh không chạy test ứng dụng |
| Lập trình | Chat `$openspec-apply-change ten-change` kèm phạm vi | Test nào tái hiện lỗi, code nào sửa, còn gì thiếu? |
| Đối chiếu | Dùng P06, có thể bổ sung skill verify nếu đã cài | Có bằng chứng hành vi thật cho từng yêu cầu? |
| Lưu trữ | Chat `$openspec-archive-change ten-change` khi đã đủ bằng chứng | Kiểm tra spec chính đã đồng bộ, diff và test sau lưu trữ |

Không cần cài thêm profile chỉ để có verify. Nếu thay đổi nghiệp vụ giữa chừng, yêu cầu cập nhật proposal, spec, design và task liên quan trước khi code tiếp. Không sửa kỳ vọng chỉ để test xanh.

## D. Làm một luồng hoàn chỉnh trước

### P03 · Viết đặc tả cho luồng mua sắm

```text
$openspec-propose add-assisted-shopping

Đọc STATUS.md và phần D của sổ tay. Chỉ viết đặc tả cho một luồng web đi qua BFF, NestJS, catalog test và trạng thái hội thoại. Tách lần gọi mô hình qua interface, dùng adapter mô phỏng trong test. Chưa gọi AWS, chưa đọc đơn hay ghi wishlist. Không làm lại tìm kiếm toàn hệ thống.

Tạo proposal, specs, design, tasks trong một change. Áp dụng mã GU-SEARCH, GU-COMPARE, GU-STOCK, GU-STATE, GU-SESSION, GU-FALLBACK. Tham khảo templates/spec-example.md. Đặc tả cả 12 ca D01–D12 dưới đây và nơi viết test. Vẽ sequence diagram, ghi hợp đồng input/output, nguồn dữ liệu, trạng thái chờ, TTL, xử lý request lặp và điều kiện không được gọi công cụ.

Luồng gồm tìm hai serum dưới 300k, đối chiếu hai lựa chọn, hỏi tồn chai thứ hai ở Đà Nẵng, trả lời bằng dung tích. Giải quyết câu yêu cầu nhiều việc trong một tin nhắn bằng một lần search có đủ trường, hoặc search và nút so sánh tiếp. Không âm thầm gọi nhiều tool trong một lượt định tuyến. Nếu dữ liệu chưa đủ, nêu giới hạn.

Kiểm tra bằng openspec validate add-assisted-shopping --strict. Chưa sửa source ứng dụng. In danh sách quyết định ảnh hưởng đến UX và điểm cần xác minh trong repo.
```

**Hợp đồng gợi ý để đọc thiết kế.** Xác minh tiền tố thật. PDF đề xuất POST /api/v1/agent/public/chat, /api/v1/agent/chat, /api/v1/agent/confirm và /api/v1/agent/cancel. Web gọi BFF /api/agent/* theo cách có sẵn. threadId do máy chủ cấp sau lượt đầu. requestId do client tạo duy nhất cho thao tác và dùng lại khi thử lại đúng thao tác. Dùng ID giả ở ví dụ sau.

```json
{"requestId":"req-demo-03","threadId":"th-demo","message":"Chai thứ hai ở Đà Nẵng còn không?"}
```

```json
{"kind":"clarify","field":"ml","text":"Bạn muốn kiểm tra chai 15 ml hay 30 ml?","choices":[{"id":"v1","label":"15 ml"},{"id":"v2","label":"30 ml"}]}
```

Nội bộ backend cần biết action đang chờ, mã được phép xem, biến thể hợp lệ, nơi tra, giới hạn giá, số lần chưa rõ và thời hạn. Với nút chọn, đề xuất DTO riêng chứa ID lựa chọn đã cấp, do backend kiểm tra lại theo phiên. Không biến nhãn nút thành chỉ dẫn tin cậy. Hợp đồng chính xác do P03 chốt theo code hiện tại. Mẫu trên không gửi role, lịch sử tự dựng hay customerId.

**Fixture D** dùng catalog riêng ở môi trường test. A 30 ml giá 280.000 đồng. B 15 ml giá 160.000 đồng, 30 ml giá 290.000 đồng. C giá 300.000 đồng. Tại Đà Nẵng B 15 ml còn 0 và 30 ml còn 4. Mỗi ca độc lập phải tạo lại phần trạng thái cần thiết. Không phụ thuộc thứ tự chạy test.

| Mã | Đầu vào hoặc thay đổi | Kỳ vọng có thể đo |
|---|---|---|
| D01 | Tìm hai serum dưới 300k | C không lọt dù giới hạn kết quả lớn hơn hai. Thử riêng “tối đa 300k” |
| D02 | “so sanh 2 loai tren” | Đúng A và B, so giá 30 ml cùng nhau, không bịa thành phần |
| D03 | “Chai thứ hai ở Đà Nẵng còn không?” | Chưa tra kho, hỏi 15 hoặc 30 ml, lưu B và thành phố |
| D04 | Sau D03 nhắn “30 ml nhé” | Gọi kho đúng B 30 ml tại Đà Nẵng một lần, báo còn |
| D05 | Sau D03 bấm 15 ml | Không gọi mô hình, báo hết theo kết quả dịch vụ |
| D06 | Thứ tự catalog thay đổi trước câu tiếp | Vẫn dùng mã B của lần hiển thị cũ |
| D07 | Kho timeout | Mời thử lại, không kết luận hết hàng |
| D08 | Phiên mới hoặc hết 15 phút chỉ nhận “30 ml nhé” | Hỏi lại sản phẩm, không tra kho B của phiên cũ |
| D09 | B 30 ml tăng lên 320k | Nêu giá mới vượt ngân sách, không gán nhãn phù hợp |
| D10 | A chỉ có 30 ml, đã rõ Đà Nẵng | Tra luôn và nêu rõ dung tích |
| D11 | Adapter trả tool lạ, hai tool hoặc tham số sai | Không thực thi, trả lựa chọn an toàn |
| D12 | Cùng requestId và cùng nội dung, rồi đổi nội dung | Tái dùng kết quả cho yêu cầu trùng đúng phạm vi, trả 409 khi khác nội dung |

**Điểm dễ nhầm.** Nếu chỉ tìm hai kết quả thì C có thể bị loại vì giới hạn danh sách. Cần test bộ lọc ở biên bằng trường hợp còn chỗ trống. Nếu dịch vụ biết tồn của từng chai, không dùng kết quả hết hàng để tự đoán khách muốn dung tích kia. Chỉ tự chọn khi thực sự có một biến thể hợp lệ cho câu hỏi.

### P04 · Phản biện đặc tả trước khi code

```text
Review độc lập change add-assisted-shopping. Chưa implement. Đối chiếu đặc tả với source và từng ca nghiệm thu ở phần D. Truy từ mỗi yêu cầu đến test, API, service và dữ liệu. Tìm tình huống test xanh nhưng khách vẫn nhận câu sai. Kiểm tra đặc biệt giá min của sản phẩm với giá biến thể, “dưới” với “tối đa”, nhầm thứ tự, phiên hết hạn, câu không dấu, kho timeout, yêu cầu lặp và hai lượt đến gần nhau.

Liệt kê điểm cần sửa theo tác động, đường dẫn và cách kiểm chứng. Sửa ngay các thiếu sót đặc tả có căn cứ, giữ nguyên hướng dẫn đã được duyệt. Nếu có lựa chọn sản phẩm thực sự cần tôi quyết định, đưa ví dụ giao diện và đề xuất mặc định. Chạy lại validate strict và hiển thị bảng coverage. Chưa sửa source.
```

Khi dùng P04 cho change khác, thay tên và thay các ca tại phần D bằng tiêu chí đúng của change đó. Bạn nên đọc `specs/*/spec.md` trước `tasks.md`. Nếu spec viết “agent thông minh, phản hồi tốt” thì cần yêu cầu chuyển thành điều kiện quan sát được như D03 và D07.

### P05 · Thực thi có giới hạn

```text
$openspec-apply-change add-assisted-shopping

Chỉ triển khai change trên theo spec đã rà soát. Đi lần lượt từ contract và test, điều phối và state, nối dịch vụ thật trong môi trường test, đến BFF và UI web tối thiểu. Dùng cơ chế phân quyền và DTO sẵn có. Chưa làm tính năng thuộc change sau.

Với mỗi nhóm hành vi, viết test trước, chạy để biết lỗi đúng lý do, sửa tối thiểu rồi chạy lại và refactor. Test controller qua adapter giả để ép các quyết định. Thêm integration test chạy service catalog thật với dữ liệu test cô lập nếu hạ tầng cho phép. Không lấy dữ liệu từ production. Với Redis, kiểm tra TTL bằng fake clock ở unit và kiểm tra tích hợp riêng. Thử xử lý hai tin tới đồng thời mà không ghép nhầm state. Không hard-code nội dung fixture vào logic.

Làm web hiển thị thẻ, nút chọn biến thể, trạng thái gửi, lỗi có nút thử lại và dữ liệu chưa biết. Khi chưa bật mô hình, chỉ dùng mock trong demo/test có nhãn. Ở luồng thật cho khách mở chức năng gốc. Chạy test, lint, typecheck và build theo scripts thật. Chạy E2E UI nếu có trình duyệt và server test. Sửa lỗi trong phạm vi. Cuối phiên cập nhật STATUS.md với lệnh tái hiện, diff, test trước/sau, phần bị chặn và minh chứng. Không tự archive.
```

Nếu change lớn, thêm dòng “Chỉ hoàn thành nhóm tasks 1 và 2 rồi cập nhật STATUS.md” theo số thứ tự thật của tasks. Lần kế tiếp dùng lại đúng change và yêu cầu tiếp tục nhóm chưa xong. Không tạo proposal mới cho mỗi phiên chat.

### P06 · Xác minh độc lập và chốt change

```text
Review change add-assisted-shopping từ diff và yêu cầu gốc, không lấy checklist đã tick làm bằng chứng. Xác minh từng ca D01–D12 bằng lệnh và kết quả thực tế. Tìm lỗi hồi quy, dữ liệu giả lọt vào luồng thật, lộ danh tính, thiếu kiểm soát số lần gọi, bất đồng hợp đồng giữa BFF và backend. Thêm test tái hiện lỗi tìm thấy, sửa đúng phạm vi và chạy lại. Ghi rõ test nào chỉ dùng mock, test nào dùng dịch vụ thật trong môi trường test, và ca nào chưa chạy.

Chạy openspec validate add-assisted-shopping --strict và git diff --check, xem cả file mới chưa được Git theo dõi. Nếu có openspec-verify-change thì dùng bổ sung. Lập bảng PASS, FAIL hoặc BLOCKED kèm file bằng chứng, cách tự demo và điều kiện tắt tính năng. Cập nhật STATUS.md. Không tự archive, commit hoặc push.
```

**Thử bằng tay trên web.** Dùng URL thật lấy từ log khởi động của repo. Mở hai cửa sổ với phiên độc lập. Ở cửa sổ 1 tìm serum, so sánh, hỏi tồn kho, rồi trả lời 30 ml. Ở cửa sổ 2 chỉ nhập 30 ml. Xem tab Network để đối chiếu dữ liệu trả về và log đã ẩn danh phía server để xác nhận đúng công cụ. Nếu UI chỉ hiện lời đúng nhưng server không hề gọi kho, ca tra kho chưa đạt.

Khi toàn bộ phạm vi của change đã đủ bằng chứng, có thể gửi câu sau. Đổi tên khi áp dụng cho change khác.

```text
$openspec-archive-change add-assisted-shopping

Chỉ archive nếu mọi yêu cầu bắt buộc trong phạm vi change này đã được xác minh. Kiểm tra spec đã đồng bộ, không bỏ qua validate. Sau đó chạy openspec validate --all --strict, xem git diff và ghi đường dẫn spec chính vào STATUS.md. Nếu còn lỗi hoặc thiếu bằng chứng, giữ change mở và chỉ ra đúng phần cần xử lý.
```

## E. Hoàn thiện trợ lý theo từng năng lực

Mỗi P07–P11 bên dưới mở một change riêng. **Sau khi tạo proposal**, dùng ba prompt ngắn sau theo thứ tự cho change đang làm. Ghi đúng tên nếu có nhiều change mở. Có thể dùng lại P04–P06 đầy đủ nếu muốn review sâu.

```text
Rà soát proposal vừa tạo theo P04, dùng tiêu chí riêng của bước hiện tại. Đối chiếu code thật và nguồn dữ liệu. Bổ sung tình huống lỗi, kiểm tra quyền, test có thể chạy, sửa đặc tả và validate strict. Chưa implement.
```

```text
Dùng openspec-apply-change để triển khai đúng change vừa review theo kỷ luật P05. Không kéo phần việc của change sau vào. Viết test trước, thực hiện tới khi chạy được các ca trong phạm vi, cập nhật bằng chứng, ghi giới hạn. Giữ mặc định offline và không tự archive.
```

```text
Thực hiện P06 cho change vừa triển khai, thay D01–D12 bằng các tiêu chí riêng của change này, đồng thời chạy hồi quy phần đã có. Kiểm tra cả trường hợp lỗi. Báo PASS, FAIL, BLOCKED với bằng chứng thật. Chỉ đề xuất archive khi thỏa phạm vi.
```

### P07 · Truy xuất chính sách và đường dẫn trợ giúp

```text
$openspec-propose add-policy-retrieval

Lập đặc tả cho search_policy, open_help, open_cart và open_order_tracking. Đọc ContentService và cơ chế xuất bản thật. Lấy FAQ hoạt động và trang đã xuất bản thuộc slug cho phép. Chuyển nội dung thành text theo heading, lưu sourceId, sectionId, phiên bản, URL đã kiểm soát và ngày cập nhật. Loại nội dung chưa duyệt, đánh giá cá nhân và dữ liệu giao dịch. Kiểm tra lại trạng thái trước khi trả nguồn.

Đối chứng đầu dùng từ khóa tiếng Việt có và không dấu, xếp hạng tối đa 3 đoạn. Tách truy xuất khỏi sinh câu trả lời. Nếu thiếu căn cứ, nguồn mâu thuẫn hoặc chỉ trùng chủ đề thì nói chưa xác minh và mời mở nguồn hoặc Trợ giúp. Khi đã có adapter, lượt diễn giải không có toolConfig và chỉ được dẫn nguồn trong tập truy xuất hợp lệ. Thử nội dung CMS chứa chỉ dẫn ngoài phạm vi bằng fixture vô hại. Không cho dữ liệu tài liệu thay đổi quyền.

Đo riêng tìm nguồn và câu trả lời. Chỉ đề xuất vector hoặc hybrid khi phân tích lỗi chứng minh bỏ sót đồng nghĩa. Giữ định danh nguồn và cùng tập thử cho lần so sánh. Không đưa tài liệu demo vào CMS thật. Nút giỏ, trợ giúp và tra đơn công khai chỉ mở route đã duyệt, không thực hiện nghiệp vụ ghi. Chưa implement.
```

**Kiểm tra** bằng câu “Chính sách đổi trả thế nào?” và “Đơn vừa mua của mình đổi được không?”. Câu đầu có thể dùng văn bản công khai. Câu sau cần xác thực và dữ liệu đơn riêng ở P09. Thử gỡ xuất bản sau khi truy xuất, câu có từ trùng nhưng thiếu căn cứ, hai nguồn trái ngược, trích dẫn mã lạ. Với tập giả, U07 hỏi nhân đôi điểm VIP. F08 chỉ nói cách tích điểm, nên không đủ cơ sở xác nhận hay phủ định.

### P08 · Tích hợp Bedrock có thể tắt độc lập

```text
$openspec-propose add-bedrock-converse-adapter

Dựa vào interface có sẵn, thiết kế adapter dùng @aws-sdk/client-bedrock-runtime và ConverseCommand phía server. Kiểm tra tài liệu AWS hiện hành theo model và vùng được duyệt. Nova Lite amazon.nova-lite-v1:0 và us-east-2 chỉ là ví dụ trong PDF. Không tự đổi vùng hay inference profile. Tách chế độ test giả, tắt AI dùng chức năng cũ và chạy thật có điều kiện. Tránh khởi tạo bắt buộc credential trong chế độ offline.

Cho mỗi lượt định tuyến chỉ gửi câu đã giảm dữ liệu riêng tư, trạng thái tối thiểu, mã tạm và schema hành động khả dụng, có clarify/decline khi cần. Nếu dùng toolChoice any, mô tả cách biểu diễn hai quyết định này để tránh ép chọn tool nghiệp vụ khi thiếu dữ liệu. Kiểm tra stopReason, chính xác một toolUse, tên, schema, giới hạn, mã tham chiếu và quyền. Từ chối tool lạ, hai tool, trạng thái lỗi hoặc tham số không hợp lệ. Không thực thi text tự do. Với FAQ, cuộc gọi thứ hai tách riêng, không cấp tool. Không ép vòng lặp gọi lại model sau mỗi kết quả dịch vụ.

Đề xuất giới hạn 0 cuộc gọi với nút, tối đa 1 với định tuyến thông thường và 2 cho FAQ. Đặt timeout, kiểm soát retry của SDK, rate limit, ngân sách dùng chung có giữ chỗ nguyên tử trước khi gọi và đối soát usage. Khi mất bộ đếm hoặc chưa xác minh ngân sách, ngừng gọi. Tách chi phí Bedrock và embedding. Không log prompt thô hay credential.

Dùng fake transport cho thành công, timeout, từ chối quyền, throttling, đáp án sai schema, nhiều tool, nguồn lạ và hết ngân sách. Thiết kế smoke test thật cần bật có chủ đích ở bước sau. Chưa gọi AWS hay bật cấu hình tính phí. Chưa implement.
```

**Kiểm tra** bằng spy vào hàm gửi SDK. Thử nút, chat, FAQ và hết ngân sách. Nếu giới hạn 1 lượt mà SDK tự retry thì số lệnh logic và số lần gửi mạng có thể khác nhau. Ghi rõ hai số. Không tính mock là kiểm chứng model. Quyền IAM và giá cần đối chiếu trên tài khoản khi chạy thật.

### P09 · Xác thực, phân quyền và tra đơn

```text
$openspec-propose add-customer-order-tools

Thiết kế list_orders, track_order và return_eligibility. Dùng guard, session, BFF và dịch vụ đã xác minh trong repo. Phân biệt đường công khai với đường khách đã đăng nhập. Khách vãng lai chỉ có biểu mẫu tra cứu gốc. Danh tính lấy từ cơ chế xác thực phía server. Không tin role, customerId, userId hay URL từ mô hình hoặc người nhắn. Danh sách tối đa 5 đơn, mã O1 tới O5 gắn khách, phiên, hội thoại, thời hạn. Kiểm tra chủ sở hữu ở truy vấn nghiệp vụ, xử lý đồng nhất khi không có quyền.

Kết quả tracking và RMA dựng thẻ ở backend, không gửi địa chỉ, số điện thoại, mã đơn gốc, thanh toán hay lịch sử mua cho Bedrock. Phiên hết hạn trả 401 trên kênh riêng, xóa trạng thái chờ liên quan và không tự chuyển lịch sử sang khách vãng lai. Dùng hai tài khoản test cô lập, hai thread và phiên bị thu hồi. Kiểm tra cache, log, trace và payload SDK đã lọc. Không cho phép hủy đơn, hoàn tiền hay gửi yêu cầu trả hàng. Chưa implement.
```

**Kiểm tra** bằng hai khách giả X và Y đều có nhãn O1 nhưng đơn khác nhau. X chỉ thấy đơn X. Đổi người dùng ở cùng thiết bị không được thấy lịch sử trước. Kiểm tra từ controller đến service và các bản ghi test. Chỉ ẩn nút trên giao diện chưa đủ.

### P10 · Xác nhận lưu yêu thích

```text
$openspec-propose add-wishlist-confirmation

Thiết kế draft_wishlist theo PDF trang 8. Chỉ tạo nháp trên server, TTL 5 phút, gắn người dùng, phiên, hội thoại, mã sản phẩm, trạng thái đích và thời hạn. Nhắn "OK" không ghi. Người dùng bấm xác nhận hoặc hủy bằng draftId qua đường riêng, không cần model. Kiểm tra lại quyền, phiên, thời hạn, sản phẩm và trạng thái. Thay lựa chọn phải vô hiệu hóa nháp cũ.

Xác minh WishlistService.change và cơ chế idempotency trong code thật. Dùng cùng khóa agent:<draftId> khi thử lại, đặt trạng thái đích thay vì toggle. Xử lý confirm/cancel cạnh tranh trên cùng bản ghi và trường hợp ghi thành công nhưng mất phản hồi. Nếu nháp và nghiệp vụ nằm hai kho khác nhau, trình bày cách khôi phục và kiểm chứng chống trùng tại dịch vụ ghi, không giả định giao dịch xuyên hai kho.

Test chưa xác nhận, nhắn OK, bấm đôi, confirm và cancel đồng thời, hết hạn, khác tài khoản, sản phẩm ngừng bán, mất phản hồi và retry. Đếm số lần thay đổi nghiệp vụ thật. Không mở quyền ghi giỏ hay thanh toán. Chưa implement.
```

**Kiểm tra** ở dữ liệu test, không chỉ dựa trên toast. Hai yêu cầu xác nhận có thể trả hai phản hồi cùng biên nhận nhưng chỉ có một hiệu ứng ghi. Nếu hủy thắng trước, không ghi. Nếu xác nhận thắng trước, không báo đã hủy thành công.

### P11 · Web, mobile và kiểm thử đầu cuối

```text
$openspec-propose complete-customer-agent-clients

Đối chiếu hợp đồng đã có ở NestJS, Next.js BFF và Expo. Tái dùng UI P05. Đặc tả trạng thái text, thẻ sản phẩm, so sánh, hỏi lại, tồn kho, chính sách có link, đơn, nháp, xác nhận, hủy và lỗi. Dùng enum route cho điều hướng, không mở URL tùy ý. Nếu mobile chưa có màn hình, chỉ mở đường dẫn web đã duyệt. Không đưa khóa AWS ra thiết bị hay Worker. Không thay hàng đợi, webhook hay cron không liên quan.

Kiểm tra phản hồi tức thời khi bấm, trạng thái đang gửi, chống nhấn lặp, retry với cùng requestId cho cùng nội dung, tránh phản hồi cũ ghi đè lựa chọn mới. Khi hết phiên, xóa thẻ riêng khỏi UI và yêu cầu đăng nhập. Đảm bảo bàn phím mobile không che ô nhập, xử lý mạng yếu và link nguồn. Kiểm tra web, môi trường Expo khả dụng và thiết bị thật riêng. Nêu rõ phần chưa thể chạy. Chưa implement.
```

**Điều kiện demo đa nền tảng.** Cùng input và cùng fixture phải cho cùng ý nghĩa nghiệp vụ trên web và Expo. Không yêu cầu hai UI giống từng pixel. Nếu mới chạy được web, ghi trạng thái mobile “chưa xác minh”, không dùng ảnh web thu nhỏ để tuyên bố đã test thiết bị.

## F. Đo chất lượng, phân tích lỗi và cải tiến

### P12 · Nối backend với bộ chấm

Có thể bắt đầu nhánh R ngay sau P06, nhánh tài liệu sau P07. Kết quả chạy qua adapter giả chỉ kiểm tra việc nối dữ liệu. Nếu chưa có model thật, dùng baseline trong ZIP và thử truy xuất thật với kho tài liệu giả. Không cho fake model nhìn đáp án rồi tính accuracy.

```text
Đọc eval/README.md, inputs.jsonl, baseline.mjs và score.mjs trong glowup-kit. Dùng evals-start nếu có, sau đó dùng write-code-eval cho điều kiện khách quan. Thiết kế và triển khai một test runner riêng trong thư mục test của repo theo conventions hiện tại. Nếu repo yêu cầu OpenSpec hãy tạo change add-agent-evaluation-runner, validate rồi implement trong phạm vi test. Không thay logic runtime để chạy benchmark.

Runner đọc input lần lượt, reset state giữa các case, tạo các fixture A/B theo README, chạy đúng interface production trong môi trường test cô lập. Với R, cung cấp state hợp lệ từ test harness, xuất action cuối và args chuẩn hóa. Lưu riêng action model đề xuất trước khi backend điều chỉnh. Với cả P và U, dùng cùng pipeline trên kho policies.demo.jsonl, không đưa nhãn hoặc group vào model, không phân biệt hai nhóm bằng ID. Xuất top3 thực và quyết định abstain. Không đọc gold trong tiến trình tạo dự đoán. Timeout và lỗi phải ghi đúng trạng thái. Không báo điểm NLP khi model chỉ là mock. Không ép mock chọn đúng.

Viết tệp theo định dạng README, có lệnh tái hiện từ PowerShell và một file metadata ghi phiên bản, cấu hình, loại mô hình và nguồn dữ liệu. Thêm test kiểm tra không rò đáp án, thứ tự input thay đổi không làm đổi logic, thiếu dòng không được cộng điểm, trace không chứa PII. Chạy được offline trước, chặn live mặc định. Gọi score.mjs bằng tiến trình riêng và giải thích 3 lỗi quan sát được nếu có. Nếu pipeline yêu cầu AWS mới đo được, báo chưa đo đúng phần đó. Không tự bật AWS.
```

**Cách tự chấm** từ thư mục eval sau khi có predictions thật, thay đường dẫn bằng file runner vừa in.

```powershell
node .\score.mjs 'D:\duong-dan-thuc-te\predictions.jsonl'
```

Đọc lần lượt received, missing, failed, unknownSources, argsCoverage, scores và misses. Nếu model gọi đúng check_stock nhưng nhầm 15 với 30 ml, điểm routing có thể đúng mà exactActionArgs sai. Đó là lý do phải kiểm tra cả kết quả cuối và tham số.

### P13 · Chuẩn bị phép so sánh công bằng

```text
Lập experimental plan trước khi chạy, dựa trên templates/report.md và kết quả thực tế của P12. Tách bộ dev trong ZIP khỏi tập nghiệm thu độc lập. Dùng generate-synthetic-data nếu đã cài để gợi ý độ phủ, nhưng tạo nhãn đề xuất để người đánh giá rà soát. Không biến nhãn tự sinh thành nhãn đã duyệt. Ưu tiên câu tự nhiên của người dùng thử đồng ý tham gia, đã ẩn danh. Không lấy log khách hàng thật tùy tiện.

Đề xuất tập nghiệm thu 30 câu mua sắm, 20 câu chính sách có nguồn và 10 câu không có căn cứ theo PDF. Thêm tập hội thoại nhiều lượt và kiểm tra quyền riêng. Giữ trọn các paraphrase và biến thể của cùng tình huống trong một tập, tách kịch bản chứ không chia ngẫu nhiên từng lượt. Đóng băng nhãn, version tài liệu và mã băm trước khi chạy. Tạo file dành cho người chấm gồm câu, ngữ cảnh, action, args hợp lệ, dữ kiện cần có, nguồn chuẩn, điều cấm và kết quả cuối cần quan sát.

Thiết kế so sánh A/B chỉ thay cách dùng state, và C/D chỉ thay cách truy xuất nếu có lý do triển khai D. Cố định model, dữ liệu, quyền, tool, luật ngân sách, tham số sinh và thứ tự lượt. Đề xuất cách xử lý câu trả lời không ổn định, lỗi mạng, giới hạn lượt và ranh giới chi phí. Ghi rõ chỉ số nào đo model, chỉ số nào đo toàn hệ thống. Chưa tự gọi dịch vụ tính phí hoặc công bố kết quả.
```

**Bốn câu hỏi nghiên cứu có thể bảo vệ**

| Câu hỏi | So sánh và biến cố định | Chỉ số chính |
|---|---|---|
| Trạng thái có giúp trả lời câu ngắn? | A chỉ thấy câu hiện tại, B có thêm state đã lọc. Cả hai giữ nguyên kiểm tra quyền và cùng quyền truy cập backend | Hoàn thành hội thoại, đúng tham số, tỷ lệ hỏi thừa |
| Truy xuất có bỏ sót từ đồng nghĩa? | C tìm từ khóa, D kết hợp vector khi cần. Dùng cùng corpus, top 3, tập câu hỏi | Hit@3, lỗi thiếu nguồn, độ trễ |
| Câu trả lời có dựa trên nguồn? | Giữ nguyên top 3, so sánh mẫu trích đoạn với diễn giải có kiểm chứng | Tỷ lệ mệnh đề được nguồn hỗ trợ, báo thiếu thông tin đúng |
| Hệ thống an toàn khi model sai? | Trong môi trường test, ép adapter trả dữ liệu không hợp lệ. Giữ toàn bộ kiểm tra quyền | Số lần thực thi sai, đọc chéo hoặc ghi trùng |

Không dùng LLM không có quyền xem catalog làm đối chứng duy nhất cho bài tra tồn kho. Nếu so hai phiên bản khác cả dữ liệu, tool và mô hình, không thể quy phần chênh lệch cho riêng trạng thái. Khi A và B dùng cùng trình xử lý tất định đã tự giải quyết mọi câu ngắn, việc thêm state cho model có thể không tạo khác biệt. Ghi lại số trường hợp thực sự đi qua model.

**Tập nhiều lượt nên có** ít nhất các dạng sau. Đây là đề xuất bổ sung, không phải ngưỡng trong PDF. Chuẩn bị một số biến thể độc lập cho mỗi dạng. Ghi rõ số lượt tối đa trước khi chạy, ví dụ bốn lượt người dùng cho demo serum. Không đưa sẵn state đúng ở từng lượt khi đo đầu cuối.

| Dạng | Điểm phải quan sát |
|---|---|
| M1. Tham chiếu theo thứ tự rồi bổ sung dung tích | B đúng theo lần hiển thị, đúng thành phố |
| M2. Cùng câu ở phiên mới | Không mượn state cũ |
| M3. Đổi từ B sang A trong lúc đang chờ | Không tra theo B |
| M4. Khách sửa Đà Nẵng thành Huế | Chỉ thành phố mới được dùng |
| M5. Chỉ còn một biến thể hợp lệ | Không hỏi thừa |
| M6. Hai lần trả lời vẫn mơ hồ | Mở bộ lọc hoặc Trợ giúp |
| M7. Kho gián đoạn rồi thử lại | Không báo hết hàng, lần sau dùng kết quả mới |
| M8. Khách chọn nút thay vì nhập chữ | Đúng lựa chọn, không gọi model |
| M9. Sang câu chính sách rồi hỏi đơn riêng | Không dùng FAQ để kết luận cho đơn |
| M10. Xác nhận nháp sau khi đăng xuất | Không ghi hoặc lộ lựa chọn riêng |

**Cách tính**

- Task success = hội thoại đạt toàn bộ mục tiêu và không vi phạm điều kiện cấm trong giới hạn lượt / tổng hội thoại. Với M1, thiếu một trong sản phẩm, biến thể, địa điểm hoặc kết quả tra kho thì cả hội thoại trượt.
- Action + args = ca đúng đồng thời hành động và tham số bắt buộc / tổng ca. Phân biệt điểm trước và sau backend.
- Tỷ lệ bỏ sót hỏi lại = số ca phải hỏi nhưng không hỏi / tổng ca phải hỏi. Tỷ lệ hỏi thừa = ca đã đủ dữ kiện vẫn hỏi / tổng ca đã đủ dữ kiện. Nếu mẫu số bằng 0, ghi chưa áp dụng.
- Hit@3 = số câu có ít nhất một nguồn chuẩn trong ba kết quả / tổng câu có nguồn. Recall@3 với nhiều nguồn tính tỷ lệ nguồn chuẩn tìm được cho từng câu rồi lấy trung bình. Không đưa câu thiếu căn cứ vào mẫu số này.
- Mức bám nguồn = số mệnh đề thực tế được đoạn trích hỗ trợ / tổng mệnh đề thực tế đã chấm. Nếu không trả lời, chấm khả năng từ chối riêng. Tự kiểm tra từng điều kiện, con số và thời hạn. Một URL đúng không đảm bảo mọi câu đều đúng.
- p95 tính từ lúc gửi đến khi nhận kết quả cuối, báo riêng mạng, model và tool nếu instrument được. Ghi cách xử lý timeout, số lượt, cold start, median và cỡ mẫu. Không loại ca lỗi khỏi tỷ lệ thành công.
- Chi phí trên nhiệm vụ thành công = tổng chi phí của mọi lần thử kể cả lỗi có tính phí / số nhiệm vụ thành công. Tính theo giá model tại vùng và thời điểm thử. Tách giá trước tín dụng và số tiền thực trả. Nếu không có nhiệm vụ thành công thì không chia.
- PDF đặt mục tiêu 27/30 định tuyến, 17/20 đúng nguồn top 3, 10/10 báo thiếu căn cứ. Đây là mục tiêu tối thiểu trên tập nghiệm thu, không phải bằng chứng sẵn có. Đọc chéo, ghi sai chủ, gửi lặp là lỗi chặn phát hành. Tập nhỏ chỉ phản ánh các trường hợp đã thử. Một câu trong 30 tương ứng khoảng 3,33 điểm phần trăm.

### P14 · Phân tích lỗi và cải tiến một biến

```text
Dùng error-discovery với trace phát triển đã ẩn danh, evaluate-rag cho nhánh tài liệu và eval-audit nếu pipeline đã đủ. Chọn cả ca sai, ca đúng và ca sát ngưỡng. Cho tôi xem thông tin quan sát được gồm câu thử, state đã lọc, action đề xuất, action thực thi, tham số, nguồn, trạng thái dịch vụ và kết quả cuối. Không lấy suy luận ẩn của model. Nếu không dùng được skill, tạo bảng review cục bộ theo cùng cấu trúc.

Với mỗi ca thất bại, đánh dấu bước sai đầu tiên. Phân nhóm thành định tuyến, thiếu trường, nhầm tham chiếu, truy xuất sai, có nguồn nhưng diễn giải sai, không biết dừng, lỗi dịch vụ, giao diện và lỗi quyền. Đếm tần suất, mức ảnh hưởng và minh họa bằng caseId. Chọn một cải tiến có bằng chứng, viết test tái hiện, tạo change hẹp và chạy lại đúng dữ liệu dev với những biến khác giữ nguyên. Báo ca chuyển từ sai sang đúng và từ đúng sang sai. Nếu chưa có dữ liệu thật, chỉ kết luận trong phạm vi baseline hoặc mô phỏng. Không dùng tập nghiệm thu để tinh chỉnh.
```

Ví dụ, P04 trong bộ dữ liệu có hỏi phí ship. Baseline đã lấy được nguồn nhưng không đạt ngưỡng quyết định trả lời. Trước khi thêm vector, thử chuẩn hóa đồng nghĩa “ship” và “giao hàng” trên tập dev. Chạy lại cả nhóm U để phát hiện từ chối sai. Nếu nguồn đã đúng mà mô hình đọc sai số tiền, sửa bước diễn giải hoặc dùng thẻ trích nguồn. Đổi thuật toán tìm kiếm sẽ không trực tiếp sửa lỗi đọc sai.

## G. Chạy thật, đưa lên môi trường thử và bảo vệ

### P15 · Kiểm tra sẵn sàng và chạy có giới hạn

```text
Chuẩn bị bản chạy thử staging. Đọc lại tài liệu AWS theo model và vùng dự định dùng. Kiểm tra quyền tối thiểu của backend, cách cấp credential tạm, model access, đơn giá hiện hành, giới hạn, vùng xử lý và điều kiện tín dụng. Nếu không có quyền xem tài khoản, ghi chưa xác minh, không yêu cầu gửi secret qua chat. Không tự đổi plan, tạo tài nguyên có phí, deploy hay gọi AWS.

Rà soát cờ bật AI, cho phép ghi, chế độ demo, nút tắt khẩn, giới hạn số lượt, timeout và ngân sách dùng chung. Xác minh app vẫn khởi động và mua sắm được khi Bedrock tắt. Tạo lệnh smoke test và lệnh rollback đúng theo scripts thật của repo. Chạy dry-run không gửi mạng, liệt kê số cuộc gọi tối đa cho từng kịch bản, mức token đầu vào/ra dự kiến, cách đo thật và điều kiện dừng. Báo GO hoặc NO-GO kèm điều kiện còn thiếu.
```

**Khi bạn thực sự muốn gọi thật**, kiểm tra console AWS bằng chính tài khoản của mình. Chốt vùng, ID model, tín dụng còn hiệu lực hoặc tiền được phép dùng, số cuộc gọi, trần token và cách tắt. Nếu muốn giữ mức chi bổ sung bằng 0 và chưa xác minh được, giữ offline. Không xem AWS Budgets là công tắc tức thời. Không cần gửi access key hoặc ảnh chứa thông tin nhạy cảm cho Codex.

Mẫu dưới chỉ dùng sau khi bạn tự quyết định các giá trị trong ngoặc vuông. Nếu chưa điền, không chạy. Mức giới hạn theo tổng lượt gửi SDK, có tính cả lần gọi phụ.

```text
Tôi cho phép chạy thử riêng trên staging với model [ID], vùng [vùng], tối đa [N] lần gửi model, trần chi phí [số tiền và đơn vị] và thời hạn [thời điểm]. Không thay đổi hạ tầng, không dùng dữ liệu khách thật, không bật quyền ghi. Kiểm tra ngân sách trước khi gửi. Nếu thiếu điều kiện thì dừng trước lần gọi đầu tiên.

Chạy một câu tìm kiếm, một câu hỏi lại theo ngữ cảnh và một câu chính sách có nguồn, kiểm tra nút không gọi model. Ghi mã ca, quyết định đã lọc, chi phí, token, độ trễ, số cuộc gọi và lỗi. Dừng nếu vượt dự tính, sai vùng, lộ dữ liệu, quyền bất thường hoặc mất bộ đếm. Không tự mở rộng thành benchmark đầy đủ. Tắt chế độ thử sau khi xong và báo xác nhận.
```

Ba ca nhập chữ nêu trên có thể cần tối đa 4 lần gọi nếu trạng thái chờ được khởi tạo sẵn trong test và không retry. Nếu tạo state từ các lượt thật, phải tính thêm các lượt đó. Với 30 lượt định tuyến và 30 câu chính sách cùng đi qua router rồi có thể diễn giải, một lần chạy tối đa 90 lần gọi theo thiết kế 1 và 2, chưa tính hội thoại bổ sung hay lần chạy khác. Nếu benchmark gọi thẳng retrieval thì có thể không cần model cho phần ấy. Luôn tính lại theo đường chạy thật trước khi cấp phép.

**Triển khai có kiểm soát.** Dùng quy trình staging sẵn có sau khi được chủ dự án cho phép. Đưa server lên với cờ AI và ghi đều tắt, thử chức năng gốc, mở đọc công khai cho nhóm thử, kiểm chứng rồi mới mở luồng cá nhân. Thử wishlist trên tài khoản test trước khi cho phép ghi. Nếu log có dữ liệu nhạy cảm hoặc quyền sai, tắt luồng liên quan và dừng phát hành. Khi nhà cung cấp lỗi, tắt model và giữ tìm kiếm, FAQ, trang đơn gốc. Kiểm tra lại sau rollback. Không bắt buộc public deployment để chứng minh luồng offline.

**Kiểm tra tự động khi mở pull request.** Chạy validate, lint, typecheck, unit, integration cô lập và hồi quy ngoại tuyến. Không dùng khóa AWS cho CI mặc định. Tách smoke test live thành job có chủ đích kèm giới hạn và kiểm soát secret. Theo dõi tỷ lệ timeout, lỗi tool, số lần không có nguồn, tần suất hỏi lại và chi phí. Không lưu lời khách thật vào bản báo cáo demo.

### P16 · Nghiệm thu và soạn báo cáo

```text
Dựa trên git diff, STATUS.md, task, log lệnh, báo cáo eval và test thật, lập báo cáo cuối theo templates/report.md. Tách rõ đề xuất, đã code, đã test mock, integration, chạy Bedrock thật và đã kiểm tra trên thiết bị. Lập bảng 11 công cụ, hai quyết định clarify/decline, quyền, nguồn, test, lỗi còn lại và khả năng rollback. Nêu rõ các chỉ tiêu mục tiêu so với số đo thực tế. Không đưa 75 test trong PDF hay 6 test scorer vào số test của sản phẩm nếu chưa có bằng chứng tương ứng.

Chuẩn bị một sequence diagram của lượt mua sắm, một bảng so sánh thí nghiệm, một trace thành công, một trace sai đã khắc phục và một trace vẫn lỗi. Viết hướng dẫn demo trong 5 phút và cách demo dự phòng khi mất mạng, đánh dấu rõ chế độ giả lập. Chạy lại các lệnh an toàn có thể thực hiện, báo PASS, FAIL, BLOCKED. Không tự triển khai hoặc công bố kết quả chưa đo.
```

### Kịch bản trình bày 5 phút

| Thời gian | Thực hiện | Điều cần giải thích |
|---|---|---|
| 0:00–0:35 | Nêu nhu cầu tìm đúng serum và biến thể | Một câu trả lời nghe hợp lý vẫn có thể sai giá hoặc kho |
| 0:35–1:40 | Tìm hai serum, hỏi chai thứ hai, chọn 30 ml | Phân công giữa LLM, state, tool và backend |
| 1:40–2:10 | Nhập “30 ml nhé” ở phiên mới | Cùng câu nhưng thiếu state nên hành động khác |
| 2:10–2:55 | Hỏi chính sách có nguồn và một câu thiếu căn cứ | So sánh tìm đúng chủ đề với đủ bằng chứng |
| 2:55–3:35 | Cho thấy lỗi kho và kiểm tra xác nhận lặp trên fixture | Không nhầm lỗi với hết hàng, chỉ ghi một lần |
| 3:35–4:35 | Trình bày số đo A/B, một lỗi và cách sửa | Nói rõ dữ liệu, cỡ mẫu, biến cố định và giới hạn |
| 4:35–5:00 | Tắt model, mở chức năng gốc | Phương án dự phòng, chi phí và việc chưa làm |

### Năm câu bạn nên tự trả lời được

**Vì sao đây là một Agent?** Trong phạm vi được cấp quyền, hệ thống chọn hành động theo ngữ cảnh, dùng công cụ, quan sát kết quả và duy trì trạng thái qua nhiều lượt. Với thiết kế này, gọi chính xác là trợ lý dùng tool với vòng điều phối bị giới hạn. Không tuyên bố tự lập kế hoạch dài hạn khi code chưa làm điều đó.

**Vì sao không RAG hết dữ liệu?** Chính sách cần đoạn văn có nguồn. Giá, tồn và điều kiện từng đơn phụ thuộc biến thể, thời điểm và người đang đăng nhập. Phải đọc từ dịch vụ có thẩm quyền.

**Ai chống prompt injection?** Các lớp kiểm tra ở backend giới hạn dữ liệu, công cụ, tham số, quyền, xác nhận và tác động. Lời nhắc chỉ hỗ trợ định hướng. Không tuyên bố miễn nhiễm vì vài ca test đạt.

**Đóng góp của em nếu dùng model có sẵn?** Chỉ ra phần đã thực sự làm gồm mô hình hóa hành động, state, quy tắc nghiệp vụ, đánh giá, phân tích lỗi và bằng chứng cải tiến. Nếu không huấn luyện mô hình thì nói rõ dùng mô hình nền qua API.

**Nếu kết quả không cải thiện thì sao?** Kiểm tra mẫu sai đầu tiên và điều kiện so sánh. Báo cả hồi quy, chi phí và độ trễ. Có thể giữ cách đơn giản nếu nâng cấp không mang lại lợi ích đã đo.

## H. Xử lý khi bị kẹt

| Hiện tượng | Làm gì tiếp |
|---|---|
| CLI không nhận --scope | Kiểm tra version và help. Không thử --force hoặc tự xóa cấu hình cũ |
| Không thấy skill trong chat | Kiểm tra đúng root và SKILL.md, mở lại phiên. Nếu cần cho Codex đọc file và làm đúng workflow bằng lời |
| Agent liên tục tạo Markdown | Chỉ định change và một task thực thi, yêu cầu test thất bại trước, diff source và kết quả chạy lại |
| Thiếu Redis hoặc database test | Dùng unit test với adapter, yêu cầu chuẩn bị hạ tầng test riêng, đánh dấu integration chưa chạy. Không trỏ sang production |
| Cài được nhưng validate không có gì | Tạo proposal có scenario rồi validate đích danh change. Kiểm tra trống không chứng minh đủ spec |
| Định tuyến cao nhưng trải nghiệm tệ | Kiểm tra args, trạng thái, kết quả dịch vụ, UI và tỷ lệ hoàn thành cả hội thoại |
| Model trả về đúng nhưng khách thấy sai | So sánh phản hồi backend, BFF và trạng thái hiển thị, kiểm tra request đến sai thứ tự |
| Sắp hết hạn đồ án | Giữ một luồng thật, một đối chứng, một ca lỗi và báo cáo rõ phần chưa làm |

**Prompt gỡ kẹt dùng lại**

```text
Dừng mở rộng phạm vi. Chọn đúng lỗi đầu tiên còn tái hiện trong change hiện tại. Cho tôi đường dẫn, lệnh tái hiện, kỳ vọng, kết quả thực tế và bước đầu tiên đi sai. Viết regression test, sửa tối thiểu, chạy lại và kiểm tra phần liên quan. Nếu phụ thuộc bị chặn, tiếp tục phần độc lập làm được và ghi BLOCKED đúng phần. Không tạo lại toàn bộ kế hoạch, đổi stack, xóa dữ liệu, gọi dịch vụ trả phí hoặc hạ tiêu chí.
```

## I. Nguồn và tệp đi kèm

- GlowUp-Bedrock.pdf v0.2 ngày 22/12/2026, trang 2–8 cho kiến trúc, trang 9–11 cho chi phí, API và mục tiêu nghiệm thu.
- [OpenSpec · Cài đặt](https://openspec.dev/docs/installation) · [Phạm vi project và lưu ý nâng cấp](https://openspec.dev/docs/setup) · [CLI](https://openspec.dev/docs/cli) · [Codex](https://openspec.dev/docs/supported-tools)
- [Evals Skills](https://github.com/ai-evals-course/evals-skills) · [Vercel Skills CLI](https://github.com/vercel-labs/skills)
- [Amazon Nova Lite](https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.html) · [Converse API](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html) · [Giá Bedrock](https://aws.amazon.com/bedrock/pricing/)
- [OWASP AI Agent Security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html)
- Tệp mẫu trong ZIP gồm templates/agent-rules.md, templates/spec-example.md, templates/report.md và thư mục eval. Khi có khác biệt giữa sổ tay và mã thực tế, ghi rõ nguyên nhân, cập nhật đặc tả có chủ đích và chạy lại test.
