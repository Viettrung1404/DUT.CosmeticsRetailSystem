// Offline lexical baseline. Reads neither labels nor model credentials.
import {readFileSync} from 'node:fs';
const read = name => readFileSync(new URL(name,import.meta.url),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s));
const norm = s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/[^a-z0-9]+/g,' ').trim();
const stop = new Set('thi co toi cho la va gi bao nhieu nhu nao duoc khong khi can o dau muon the minh may cua trong'.split(' '));
const tokens = s=>new Set(norm(s).split(' ').filter(w=>w && !stop.has(w)));
const corpus=read('policies.demo.jsonl').map(d=>({id:d.id,terms:tokens(d.title+' '+d.text)}));
function retrieve(message) {
  const query=[...tokens(message)];
  return corpus.map(d=>({id:d.id,overlap:query.filter(t=>d.terms.has(t)).length}))
    .sort((a,b)=>b.overlap-a.overlap||a.id.localeCompare(b.id)).filter(x=>x.overlap>0);
}
function route(message) {
  const q=norm(message);
  if (/so sanh|khac gi|doi chieu|re hon/.test(q)) return 'compare_products';
  if (/con hang|ton kho|kiem tra ton|con ban|co san/.test(q)) return 'check_stock';
  if (/serum|kem|toner|duong moi|tay trang|sua rua mat/.test(q)) return 'search_products';
  return 'clarify';
}
for (const {id,message,group} of read('inputs.jsonl')) {
  // Two different tasks. Both answerable and unanswerable queries use the same retrieval policy.
  const hits=retrieve(message);
  const result=group==='routing'?{action:route(message)}:
    {top3:hits.slice(0,3).map(x=>x.id),abstain:(hits[0]?.overlap??0)<2};
  console.log(JSON.stringify({id,status:'ok',...result}));
}
