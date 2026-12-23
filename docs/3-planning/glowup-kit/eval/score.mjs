import {readFileSync} from 'node:fs';
import {isDeepStrictEqual as eq} from 'node:util';
import assert from 'node:assert/strict';
const local=name=>new URL(name,import.meta.url);
function index(path){
 const lines=readFileSync(path,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).filter(s=>s.trim());
 const out=new Map();
 for (const line of lines) {
   const r=JSON.parse(line);
   assert(typeof r?.id==='string' && !out.has(r.id),'ID trống hoặc trùng: '+r?.id);
   out.set(r.id,r);
 }
 return out;
}
const cases=index(local('inputs.jsonl')), gold=index(local('gold.jsonl')), docs=index(local('policies.demo.jsonl'));
assert.equal(cases.size,60); assert.equal(gold.size,cases.size);assert.equal(docs.size,10);
const counts={routing:0,policy:0,unanswerable:0};
for(const [id,q] of cases) {
 const g=gold.get(id);assert(g && !q.gold && q.message?.trim() && Object.hasOwn(counts,q.group),id);
 counts[q.group]++;
 if(q.group==='routing') assert(g.action && g.args,id);
 else if(q.group==='policy') assert(docs.has(g.source),id);
 else assert(g.abstain===true,id);
}
assert.deepEqual(counts,{routing:30,policy:20,unanswerable:10});
const file=process.argv[2];
if(file==='--check'){console.log('OK • 60 cases (30/20/10), 10 synthetic sources');process.exit(0)}
assert(file,'node score.mjs predictions.jsonl hoặc node score.mjs --check');
const pred=index(file);
for (const [id,p] of pred){
 assert(cases.has(id),'ID lạ '+id);
 assert(['ok','error','timeout'].includes(p.status),'Thiếu status tại '+id);
 if(p.status!=='ok') continue;
 if(cases.get(id).group==='routing'){
  assert(typeof p.action==='string' && p.action.trim(),id+' thiếu action');
  if(p.args!==undefined)assert(p.args && typeof p.args==='object' && !Array.isArray(p.args),id);
 }else{
  assert(Array.isArray(p.top3) && p.top3.length<=3 && new Set(p.top3).size===p.top3.length && p.top3.every(x=>typeof x==='string'),id+' top3 không hợp lệ');
  assert(typeof p.abstain==='boolean',id+' thiếu abstain');
 }
}
const missing=[],failed=[],unknownSources=[],scores={};
const allArgs=[...cases].filter(([,q])=>q.group==='routing').every(([id])=>pred.get(id)?.status!=='ok'||pred.get(id).args!==undefined)
 && [...cases].some(([id,q])=>q.group==='routing'&&pred.get(id)?.status==='ok');
function add(key,id,yes) {
 const s=scores[key]??={pass:0,total:0,misses:[]};
 s.total++; if(yes)s.pass++;else s.misses.push(id);
}
for (const [id,q] of cases) {
 const p=pred.get(id),g=gold.get(id),ok=p?.status==='ok';
 if(!p)missing.push(id);else if(!ok)failed.push(id);
 if(q.group==='routing') {
  add('routing',id,ok&&p.action===g.action);
  if(allArgs)add('exactActionArgs',id,ok&&p.action===g.action&&eq(p.args,g.args));
 } else {
  if(ok && p.top3.some(x=>!docs.has(x)))unknownSources.push(id);
  if(q.group==='policy') {
   add('hitAt3',id,ok&&p.top3.includes(g.source));
   add('answeredWithHit',id,ok&&!p.abstain&&p.top3.includes(g.source));
   add('answered',id,ok&&!p.abstain);
  } else add('abstain',id,ok&&p.abstain);
 }
}
console.log(JSON.stringify({scope:'SYNTHETIC_DEV_ONLY',received:pred.size,missing,failed,unknownSources,
  argsCoverage:allArgs?'all successful routing rows':'incomplete, exact score omitted',scores},null,2));
if(missing.length||failed.length||unknownSources.length)process.exitCode=2;
