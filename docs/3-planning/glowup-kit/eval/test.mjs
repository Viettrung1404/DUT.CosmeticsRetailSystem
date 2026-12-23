import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const here=fileURLToPath(new URL('.',import.meta.url));
function run(entry,args=[]){return spawnSync(process.execPath,[entry,...args],{cwd:here,encoding:'utf8'})}
const draft=run('baseline.mjs'); assert.equal(draft.status,0);
const rows=draft.stdout.trim().split(/\r?\n/).map(s=>JSON.parse(s));
function score(rr){
 const tmp=mkdtempSync(join(tmpdir(),'glowup-eval-'));
 try{
  const path=join(tmp,'test.jsonl');
  writeFileSync(path,rr.map(r=>JSON.stringify(r)).join('\n'));
  return run('score.mjs',[path]);
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
test('data integrity',()=>assert.equal(run('score.mjs',['--check']).status,0));
test('baseline is scored without pretending to parse arguments',()=>{
 const r=score(rows);assert.equal(r.status,0);
 const {scores}=JSON.parse(r.stdout);assert.equal(scores.routing.total,30);assert.equal(scores.exactActionArgs,undefined);
});
test('missing and timeouts stay in denominator',()=>{
 const rr=rows.slice(1);rr[0]={id:rr[0].id,status:'timeout'};
 const r=score(rr); assert.equal(r.status,2);const s=JSON.parse(r.stdout);assert.equal(s.scores.routing.total,30);assert.deepEqual(s.missing,['R01']);assert.deepEqual(s.failed,['R02']);
});
test('duplicate, unknown and malformed rows rejected',()=>{
 for(const rr of [[...rows,rows[0]],[{id:'other',status:'error'}],[{id:'P01',status:'ok',top3:['a','b','c','d'],abstain:false}]])assert.equal(score(rr).status,1);
});
test('wrong action argument cannot receive exact credit',()=>{
 const rr=readFileSync(join(here,'gold.jsonl'),'utf8').trim().split(/\r?\n/).map(line=>{
 const g=JSON.parse(line);return g.action?{id:g.id,status:'ok',action:g.action,args:g.args}:{id:g.id,status:'ok',top3:g.source?[g.source]:[],abstain:!!g.abstain};
 });
 rr[0].args.limit=9;rr[30].abstain=true;
 const s=JSON.parse(score(rr).stdout).scores;assert.equal(s.routing.pass,30);assert.equal(s.exactActionArgs.pass,29);assert.equal(s.hitAt3.pass,20);assert.equal(s.answeredWithHit.pass,19);assert.equal(s.abstain.pass,10);
});
test('unknown source is flagged',()=>{
 const rr=structuredClone(rows);rr[30].top3=['fake'];const r=score(rr);assert.equal(r.status,2);assert.deepEqual(JSON.parse(r.stdout).unknownSources,['P01']);
});
