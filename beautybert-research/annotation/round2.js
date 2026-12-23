document.title='BeautyBERT · Bổ sung nhãn hiếm'
const originalRender=render
clock=()=>{
 if(!state)return
 const left=Math.max(0,state.limit-state.used.reduce((a,b)=>a+b,0)-(state.active?(Date.now()-at)/1000:0))
 const sec=Math.ceil(left)
 $('timer').textContent=String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')
 if(!left && state.active) request('pause')
}
$('next').onclick=()=>request('next')
render=()=>{
 const s=state, blind=s.session===6
 if(s.active)originalRender()
 else {
  $('error').textContent=''
  $('intro').hidden=false;$('workspace').hidden=true
  $('quote').textContent='';$('cards').replaceChildren()
  const review=!s.finished && !blind && s.main===s.size
  $('start').hidden=review||s.finished
  $('next').hidden=!review
  $('next').textContent='Chuyển sang kiểm tra mù'
  $('start').textContent=blind?'Bắt đầu kiểm tra':s.main||s.draft?'Tiếp tục':'Bắt đầu 10 câu đầu'
  $('title').textContent=s.finished?'Đã kết thúc đợt bổ sung.':review?'Đã lưu toàn bộ câu chính.':blind?'Tự gán lại, không xem nhãn cũ.':s.main===10?'Đã lưu 10 câu đầu.':s.main?'Tiếp tục từ câu '+(s.main+1):s.size+' câu mới, có gợi ý sẵn.'
  $('copy').textContent=s.finished?'Đã lưu '+s.main+' câu và '+s.audit.repeat+' lượt lặp. Trở lại Codex để phân tích.':review?'Hãy nghỉ trước khi kiểm tra lại tối đa 6 câu. Các câu lặp dùng để đo độ nhất quán, không cộng vào dữ liệu học.':blind?'Bôi đen ý có trong câu và chọn nhãn. Nếu không có trải nghiệm, chọn Dịch vụ hoặc Thiếu thông tin.':'Đồng hồ đang dừng. Ngân sách riêng 30 phút, kể cả 6 lượt kiểm tra mù. Tự lưu từng câu. Studio nghỉ sau câu 10 và 30. Nếu có nhiều gợi ý sai, hãy dừng và báo Codex.'
  document.querySelector('.steps').hidden=review||blind||s.finished
 }
 $('mode').textContent=s.qa?'THỬ NGHIỆM · DỮ LIỆU GIẢ':'GATE 3 · ĐỢT BỔ SUNG'
 $('session').textContent=blind?'Kiểm tra mù · '+s.audit.repeat+' đã lưu':'Đã lưu '+s.main+' / '+s.size+' câu'
 $('stats').textContent=s.audit.valid+' hợp lệ · Trung vị câu ngắn '+(s.audit.short_median==null?'—':s.audit.short_median.toFixed(1)+' giây')
 $('bar').style.width=100*s.main/s.size+'%'
}
