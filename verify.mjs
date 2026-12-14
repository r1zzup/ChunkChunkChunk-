import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
const html=readFileSync(new URL('./index.html',import.meta.url),'utf8');
const scripts=[...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
assert(scripts.some(s=>s[2].trim()));
const ctx=vm.createContext({});
for(const [,attrs,body] of scripts) new vm.Script(body,{filename:'index.html'}).runInContext(ctx,{timeout:2000});
const get=expr=>vm.runInContext(expr,ctx,{timeout:3000});
const {SplitterEngine:engine,TruncationLinter:lint,SAMPLE,escapeHTML,Tokenizer}=get('({SplitterEngine,TruncationLinter,SAMPLE,escapeHTML,Tokenizer})');
let passed=0;
function test(name,check) {
  check(); passed++; console.log('PASS',name);
}
function checkSource(text,opts={}) {
  const result=engine.split(text,opts);
  assert(!result.error,result.error);
  const chars=Array.from(text);
  let prev=-1,covered=0;
  for(const c of result.chunks) {
    assert(c.start>prev && c.start<=covered && c.end>covered);
    assert.equal(c.text,(c.headerPrefix||'')+chars.slice(c.start,c.end).join(''));
    assert.equal(c.chars,Array.from(c.text).length);
    prev=c.start;covered=c.end;
  }
  assert.equal(covered,chars.length);
  return result;
}
test('script syntax and initialization',()=>assert(scripts.length>=1));
test('empty, whitespace, CJK, emoji offsets, markup',()=>{
  for(const s of ['', ' \n\t '.repeat(200),'😀𝄞𠮷á'.repeat(130),SAMPLE]) {
    for(const mode of ['Recursive','Markdown','Regex']) checkSource(s,{mode,size:50,overlap:500,pattern:'(?=😀)'});
  }
  assert.equal(Tokenizer.estimate('𠮷中 ABCDE 12。'),7);
  assert.equal(escapeHTML('<script>"&</script>'),'&lt;script&gt;&quot;&amp;&lt;/script&gt;');
});
test('zero width and invalid regex, bounded execution',()=>{
  for(const pattern of ['^','$','(?=...)','(?=第)','(?:)','(?=.)']) {
    ctx.pattern=pattern;
    const r=get("SplitterEngine.split('第😀文字\\n'.repeat(500),{mode:'Regex',pattern,size:50,overlap:500})");
    assert(!r.error && r.chunks.length<=2500 && r.chunks.at(-1).end===2500);
  }
  for(const pattern of ['', '[','(']) assert(engine.split(SAMPLE,{mode:'Regex',pattern}).error);
});
test('overlap clamp and malformed Markdown',()=>{
  const r=checkSource('x'.repeat(1000),{size:50,overlap:500});
  assert.equal(r.options.overlap,40);assert.equal(r.chunks.length,96);
  const m=checkSource('|a|b|\n|--|oops\n```js\n'+ 'x'.repeat(900),{mode:'Markdown',size:50});
  assert(lint.inspect(m).some(w=>w.type==='code'));
  assert(engine.split(SAMPLE,{separators:'[]'}).error);
});
const doc=Array.from(SAMPLE.repeat(50)).slice(0,50000).join('');
assert.equal(Array.from(doc).length,50000);
test('50,000 code points, mixed Markdown',()=>{
  for(const mode of ['Recursive','Markdown']) {
    const begin=performance.now();
    const r=engine.split(doc,{mode,size:300,overlap:50});
    const ms=performance.now()-begin;
    console.log(mode,ms.toFixed(2),'ms',r.chunks.length,'chunks');
    assert.equal(r.chunks.at(-1).end,50000);assert(ms<200);
  }
});
console.log('Round 1 passed');
const clean=get('cleanText');
test('OCR cleanup, structural content and bad regex',()=>{
  const opt={joinLines:true,trimSpaces:true,removeLines:true,pattern:'^第\\d+页$'};
  const code='```js\n  x    y\n```';
  const text='中\n文\n第1页\n连  续\n\nHello\nworld   here\n# 段落\n'+code;
  assert.equal(clean(text,opt).text,'中文连 续\n\nHello world here\n# 段落\n'+code);
  assert(clean(text,{...opt,pattern:'['}).error);
  assert.equal(clean('',opt).text,'');
});
const header='| 键 | 值 |\n| --- | --- |\n';
const table=header+Array.from({length:70},(_,i)=>'| row'+i+' | 😀数据 |\n').join('');
test('table headers, original offsets, intact rows and opt-out',()=>{
  for(const size of [50,80,187,300]) for(const overlap of [0,50,500]) {
    const r=checkSource('# 示例\n\n'+table+'\n## 尾部\n结束。',{mode:'Markdown',size,overlap,repeatHeader:true});
    const parts=r.chunks.filter(c=>c.tablePart);
    assert(parts.length>1);assert(parts.every(c=>c.text.startsWith(header)));
    assert.equal(parts.map(c=>c.text.slice(c.headerPrefix.length)).join(''),table);
    assert(!lint.inspect(r).some(w=>w.type==='table'));
  }
  assert.equal(engine.split(table,{mode:'Markdown',size:50}).chunks.length,1);
});
console.log('Round 2 passed');
const {healthScore,markdownReport}=get('({healthScore,markdownReport})');
test('health, Markdown report, safe table cells',()=>{
  const data=engine.split(SAMPLE,{mode:'Markdown',repeatHeader:true,size:300,threshold:50});
  data.issues=lint.inspect(data);
  data.tokens=Tokenizer.estimate(SAMPLE);
  assert.equal(healthScore({chunks:[],issues:[]}),null);
  assert.equal(healthScore({chunks:[{id:1,orphan:true},{id:2}],issues:[{id:1},{id:1}]}),50);
  const report=markdownReport([{key:'A',data},{key:'B',data}],'BM25\nA|B<script>',1,true);
  for(const part of ['方案 A','方案 B','健康度','截断异常摘要','批量 BM25','自动补表头','A\\|B&lt;script&gt;']) assert(report.includes(part),part);
  assert(!report.includes('<script>'));
});
console.log('Round 3 passed');
const {activePlans,createWorkspace,setSplit,copyAtoB,BatchEval,BM25Search,SAMPLE_QUESTIONS,BUILTINS}=get('({activePlans,createWorkspace,setSplit,copyAtoB,BatchEval,BM25Search,SAMPLE_QUESTIONS,BUILTINS})');
test('A/B lifecycle, copy and preset parameters',()=>{
  const state=createWorkspace();
  assert.equal(activePlans(state).length,1);
  state.cards=true;
  setSplit(state,true);
  assert.equal(activePlans(state).length,2);
  assert(!state.cards);
  state.B.settings.mode='Markdown';state.B.settings.repeatHeader=true;
  assert.equal(state.A.settings.mode,'Recursive');
  setSplit(state,false);
  assert(state.cards);
  setSplit(state,true);
  assert(state.B.settings.repeatHeader);
  copyAtoB(state);
  assert.deepEqual(state.A.settings,state.B.settings);
  assert.notEqual(state.A.settings,state.B.settings);
  assert.equal(BUILTINS[0].settings.size,500);
  assert.equal(BUILTINS[1].settings.overlap,60);
  assert.equal(checkSource('第一条a\n第二十条b\n第一百条c\n第100条d',BUILTINS[2].settings).chunks.length,4);
});
test('BM25 top 3, duplicates, no hits, empty and multiline questions in both plans',()=>{
  const state=createWorkspace();
  setSplit(state,true);
  for(const plan of activePlans(state)) {
    const chunks=checkSource(SAMPLE,plan.settings).chunks;
    for(const input of ['','  \n  ',null]) {
      const empty=BatchEval.run(chunks,input);
      assert.equal(empty.average,0);
      assert.equal(empty.rows.length,0);
    }
    assert.equal(BatchEval.run([],SAMPLE_QUESTIONS).zero,3);
    const batch=BatchEval.run(chunks,'BM25\n \r\n文本切分\r\nzzzz99991234\nBM25',9999);
    assert.equal(batch.rows.length,4);
    assert.equal(batch.zero,1);
    assert.equal(batch.low,3);
    assert.equal(batch.average,batch.rows.reduce((s,r)=>s+r.score,0)/4);
    for(const row of batch.rows) {
      assert.deepEqual(row.hits,BM25Search.rank(chunks,row.question,3));
      assert(row.hits.length<=3);
      row.hits.forEach((h,i)=>{assert(h.score>0);assert.equal(h.rank,i+1);if(i) assert(h.score<=row.hits[i-1].score);});
    }
    const example=BatchEval.run(chunks,SAMPLE_QUESTIONS);
    assert.equal(example.zero,0);assert(example.rows.every(r=>r.hits.length===3));
    assert.equal(example.average.toFixed(2),plan.key==='A'?'14.61':'9.81');
  }
});
test('615 Markdown protection combinations',()=>{
  const code='```js\n'+'hello();\n'.repeat(12)+'```\n';
  const short=header+'| 1 | 2 |\n'.repeat(8);
  let cases=0;
  for(let size=50;size<=410;size+=9) for(const overlap of [0,20,50,200,500]) {
    for(const text of ['# 代码\n'+code+'\n## 表格\n'+short,SAMPLE,'\n'+code+short+code+'\n# 标题\n'+short]) {
      const r=checkSource(text,{size,overlap,mode:'Markdown'});
      for(const c of r.chunks) {
        assert(!r.structure.inside(c.start));
        assert(!r.structure.inside(c.end));
      }
      cases++;
    }
  }
  assert.equal(cases,615);
});
test('dense regex and single-line stress, literal separators and table overflow',()=>{
  const dense=get("SplitterEngine.split('字'.repeat(50000),{mode:'Regex',pattern:'(?=.)',size:50,overlap:500})");
  assert.equal(dense.chunks.length,50000);
  const s='a😀b|a😀b|a😀b';
  assert.equal(checkSource(s,{mode:'Regex',pattern:'|',isRegex:false,overlap:0}).chunks.length,3);
  const huge=header+'|a|'+ '😀'.repeat(400)+'|\n|b|2|\n';
  const r=checkSource(huge,{mode:'Markdown',repeatHeader:true,size:50,overlap:40});
  assert.equal(r.chunks.length,2);
  assert.equal(r.chunks[1].headerPrefix,header);
  assert.equal(clean('中\n'.repeat(25000),{joinLines:true}).text,'中'.repeat(25000)+'\n');
});
test('token budget matches scalar estimator at every mixed-string boundary',()=>{
  const chars=Array.from('😀a abcdefghijkl_ 𠮷中文变换。かなカナ 한국어x12\t9🧩');
  const cost=Tokenizer.costIndex(chars);
  for(let i=0;i<chars.length;i++) for(let j=i;j<=chars.length;j++) {
    assert.equal(Math.ceil(cost(i,j)/2),Tokenizer.estimate(chars.slice(i,j).join('')));
  }
  for(const mode of ['Recursive','Regex','Markdown']) {
    for(const tokenBudget of [8,32,128,512]) {
      const r=checkSource(('A9😀 longWordABC 一二三四五。中文\n下一步。').repeat(100),
        {size:500,overlap:490,mode,pattern:'(?=下一步)',tokenBudget});
      assert(r.chunks.every(c=>!c.overBudget && c.tokens<=tokenBudget));
      assert.equal(r.usage.total,r.chunks.reduce((t,c)=>t+Tokenizer.estimate(c.text),0));
      assert.equal(r.usage.peak,Math.max(...r.chunks.map(c=>c.tokens)));
    }
  }
  assert.equal(engine.split('汉'.repeat(600),{size:500}).usage.peak,750);
  assert.equal(engine.split('汉'.repeat(600),{size:500,tokenBudget:512}).usage.peak,512);
});
test('budget includes repeated headers and distinguishes indivisible structures',()=>{
  const r=checkSource(table,{mode:'Markdown',size:2000,tokenBudget:65,repeatHeader:true,overlap:90});
  assert(r.chunks.length>1 && r.chunks[1].headerPrefix===header);
  assert(r.chunks.every(c=>c.tokens<=65 && !c.overBudget));
  const code='```js\n'+'变量'.repeat(120)+'\n```\n';
  const m=checkSource('前言。\n'+code+'\n结尾。',{mode:'Markdown',size:500,tokenBudget:64});
  assert.equal(m.usage.overIds.length,1);
  assert(m.chunks[m.usage.overIds[0]-1].text.includes(code));
  m.issues=[];m.tokens=Tokenizer.estimate(m.chars.join(''));
  assert(healthScore(m)<100);
  assert(markdownReport([{key:'A',data:m}],'',1,false).includes('超出 Token 预算'));
});
test('evidence labels never leak into retrieval and rank determines MRR',()=>{
  const source='reset reset reset\nreset code is 4931\nother';
  const data=checkSource(source,{mode:'Regex',isRegex:false,pattern:'\\n',overlap:0});
  const input='reset || Code is 4931\nreset\treset reset\nreset || other\nreset || 4931 other\nreset || unknown\nreset';
  const batch=BatchEval.run(data.chunks,input,1,data.chars);
  assert.equal(batch.rows.length,6);
  for(const row of batch.rows) assert.deepEqual(row.hits,BM25Search.rank(data.chunks,'reset',3));
  assert.equal(batch.rows[0].check.rank,2);
  assert.equal(batch.rows[1].check.rank,1);
  assert.equal(batch.rows[2].check.status,'miss');
  assert.equal(batch.rows[3].check.status,'split');
  assert.equal(batch.rows[4].check.status,'absent');
  assert.equal(batch.rows[5].check,null);
  const {valid,labeled,missing,hitAt3,mrrAt3}=batch.evidence;
  assert.deepEqual([valid,labeled,missing,hitAt3,mrrAt3],[4,5,1,.5,.375]);
  data.issues=[];data.tokens=Tokenizer.estimate(source);
  const md=markdownReport([{key:'A',data}],input,1,true);
  assert(md.includes('| 每块 Token 预算 | 未启用 |\n| 字符串 |'));
  assert(md.indexOf('| 字符串 |')<md.indexOf('估算索引总量'));
  assert(md.includes('Hit@3 50.0%') && md.includes('MRR@3 0.375') && md.includes('证据跨块'));
  assert.equal(BatchEval.run([],'query || test').evidence.hitAt3,null);
});
test('A/B evaluation compares the same source evidence across boundaries',()=>{
  const text='😀'.repeat(43)+'检索窗口跨越切块边界的内容';
  const a=checkSource(text,{size:50,overlap:0}),b=checkSource(text,{size:50,overlap:20});
  const input='检索窗口 || 检索窗口跨越切块边界的内容';
  const miss=BatchEval.run(a.chunks,input),hit=BatchEval.run(b.chunks,input);
  assert.equal(miss.rows[0].check.status,'split');
  assert.equal(miss.rows[0].check.id,1);
  assert.equal(hit.evidence.hitAt3,1);
  assert.equal(hit.rows[0].check.id,2);
  assert.equal(BatchEval.run(b.chunks,'zzz || 检索窗口').rows[0].check.status,'miss');
});
const {chunkAtOffset,PAGE_SIZE}=get('({chunkAtOffset,PAGE_SIZE})');
test('cross-page source anchors use code points, not the percentage of a page',()=>{
  const text=('😀中').repeat(25000);
  const a=checkSource(text,{size:80,overlap:20}).chunks;
  const b=checkSource(text,{size:500,overlap:20}).chunks;
  assert.equal(a[PAGE_SIZE-1].end,14420);
  assert.equal(b.at(-1).end,50000);
  assert.equal(chunkAtOffset([],0),null);
  assert.equal(chunkAtOffset(a,-1),null);
  assert.equal(chunkAtOffset(b,50000),null);
  for(const offset of [0,59,60,79,14419,14420,38315,49000,49999]) {
    for(const chunks of [a,b]) {
      const block=chunkAtOffset(chunks,offset);
      assert(block.start<=offset && block.end>offset);
      assert.equal(Array.from(block.text)[offset-block.start],offset%2?'中':'😀');
    }
  }
  const page=(chunks,offset)=>Math.floor((chunkAtOffset(chunks,offset).id-1)/PAGE_SIZE);
  assert.equal(page(a,38315),2);
  assert.equal(page(b,38315),0);
});
test('ranked navigation maps global hit IDs across pages and repeated table headers',()=>{
  const text='x'.repeat(50000).split('');
  for(const i of [121,22001,41223]) text.splice(i,7,...' azure ');
  const chunks=engine.split(text.join(''),{separators:[''],size:80,overlap:0}).chunks;
  const hits=BM25Search.rank(chunks,'azure',3);
  assert.equal(hits.length,3);
  assert.equal(new Set(hits.map(h=>Math.floor((h.id-1)/PAGE_SIZE))).size,3);
  for(const hit of hits) {
    const c=chunks[hit.id-1];
    assert(c.text.includes('azure'));
    assert.equal(chunkAtOffset(chunks,c.start).id,c.id);
  }
  const parts=engine.split(table,{mode:'Markdown',repeatHeader:true,size:85}).chunks;
  assert(parts[1].headerPrefix);
  assert.equal(chunkAtOffset(parts,parts[1].start).id,2);
  assert.equal(chunkAtOffset(parts,parts[1].end-1).id,2);
});
const {uniqueDocuments,splitCorpus,regexBreaks,jsonLines,selectionRange,samePassage}=get(
  '({uniqueDocuments,splitCorpus,regexBreaks,jsonLines,selectionRange,samePassage})');
test('batch import keeps document-local boundaries, names and global navigation',()=>{
  const docs=uniqueDocuments([],[
    {name:'docs.md',text:'# 简介\r\n'+'中文示例😀'.repeat(20)},
    {name:'empty.txt',text:''},
    {name:'docs.md',text:'# 手册\n\n登录失败，请重新登录。'}
  ]);
  assert.equal(docs[2].name,'docs (2).md');
  assert(!docs[0].text.includes('\r'));
  const result=splitCorpus(docs,{mode:'Markdown',size:60,overlap:50});
  assert.equal(result.documents[1].count,0);
  assert.equal(result.documents[1].firstId,null);
  const last=result.chunks.at(-1);
  assert.equal(last.localStart,0);
  assert.equal(last.start,result.documents[0].end);
  assert.equal(last.id,result.documents[2].firstId);
  for(const [i,c] of result.chunks.entries()){
    const raw=docs[c.documentIndex].text;
    assert.equal(c.id,i+1);
    assert.equal(c.text,Array.from(raw).slice(c.localStart,c.localEnd).join(''));
    assert.equal(c.text,result.chars.slice(c.start,c.end).join(''));
    assert.equal(c.text,raw.slice(...selectionRange(raw,c)));
  }
  assert.equal(BM25Search.rank(result.chunks,'登录失败',1)[0].id,last.id);
});
test('worker and inline regex split each file, even with zero-width rules',()=>{
  const docs=[{name:'a',text:'第一条甲第二条乙'},{name:'b',text:'第一条丙第二条丁'}];
  const opts={mode:'Regex',pattern:'(?=第.条)',overlap:0};
  const points=regexBreaks(docs.map(d=>d.text),opts.pattern,true);
  const result=splitCorpus(docs,opts,true,points);
  assert.deepEqual(result.chunks,splitCorpus(docs,opts).chunks);
  assert.equal(result.chunks.length,4);
  assert.equal(result.chunks[2].localStart,0);
  assert.equal(result.issues.length,2);
  assert.equal(result.issues[1].id,3);
  assert.equal(result.issues[1].localAt,4);
  assert.equal(result.issues[1].at,12);
  assert(splitCorpus(docs,{...opts,pattern:'['}).error);
  assert.equal(splitCorpus(docs,opts,false).issues.length,0);
});
test('evidence never bridges documents or silently ignores a later real match',()=>{
  const docs=[{name:'a',text:'密码重'},{name:'b',text:'置规则'}];
  const q='密码 || 密码重置';
  const run=docs=>{
    const data=splitCorpus(docs,{});
    return BatchEval.run(data.chunks,q,1,data.chars).rows[0].check;
  };
  assert.equal(run(docs).status,'absent');
  const later=run([...docs,{name:'c',text:'密码重置'}]);
  assert.equal(later.status,'hit');
  assert.equal(later.id,3);
});
test('JSONL IDs survive unrelated document ordering, headings skip fenced code',()=>{
  const primary={name:'a|b.md',text:'# 文档\n## 登录\n```txt\n# 伪标题\n```\n### 验证码\n😀 "code" \n'+table};
  const extra={name:'another.txt',text:'other'};
  const opts={mode:'Markdown',size:80,overlap:30,repeatHeader:true};
  const data=splitCorpus([primary,extra],opts);
  const other=splitCorpus([extra,primary],opts);
  const jsonl=jsonLines({key:'B',data});
  const rows=jsonl.trimEnd().split('\n').map(line=>JSON.parse(line));
  assert.equal(rows.length,data.chunks.length);
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  const ids=corpus=>corpus.chunks.filter(c=>c.source===primary.name).map(c=>c.chunkKey);
  assert.deepEqual(ids(data),ids(other));
  assert(rows.some(r=>r.metadata.repeated_header_chars>0));
  for(const [i,row] of rows.entries()) {
    const c=data.chunks[i],meta=row.metadata;
    assert.equal(meta.plan,'B');assert.equal(row.id,c.chunkKey);
    assert.equal(row.text,c.text);
    assert.equal(meta.start,c.localStart);assert.equal(meta.end,c.localEnd);
    assert.equal(meta.estimated_tokens,c.tokens);
    if(c.source!==primary.name) continue;
    assert(!meta.section_path.includes('伪标题'));
    if(c.tablePart) assert.deepEqual(meta.section_path,['文档','登录','验证码']);
    const [from,to]=selectionRange(primary.text,c);
    assert.equal(meta.start_line,primary.text.slice(0,from).split('\n').length);
    assert.equal(primary.text.slice(from,to),row.text.slice(c.headerPrefix?.length||0));
  }
  assert.equal(jsonLines({key:'A',data:splitCorpus([{name:'x',text:''}],opts)}),'');
});
test('mixed Markdown fences keep code out of section paths across files and cleaning',()=>{
  const clean=get('cleanText');
  const code=['~~~~python','~~~','# 不应成为标题','def  run():','    return  1','~~~~~'].join('\n');
  const text='# 手册\n## 代码示例\n'+code+'\n实际说明。\n### 参数\n配置。';
  const cleaned=clean(text,{trimSpaces:true,joinLines:true,removeLines:true,pattern:'^# 不应'});
  assert(cleaned.text.includes(code));
  const docs=[{name:'unclosed.md',text:'# 另一本书\n~~~\n## 伪标题'},
    {name:'code.md',text:cleaned.text}];
  const data=splitCorpus(docs,{mode:'Markdown',size:50,overlap:10});
  const blocks=data.chunks.filter(c=>c.documentIndex===1);
  assert(blocks.some(c=>c.text.includes(code)));
  assert(blocks.every(c=>!c.sectionPath.some(s=>/另一本书|伪标题|不应/.test(s))));
  assert.deepEqual(Array.from(blocks.at(-1).sectionPath),['手册','代码示例','参数']);
});
test('deduplication searches beyond Top-K and is shared with batch evaluation',()=>{
  const docs=['query query','query query','query query','query real evidence'].map((text,i)=>({name:i+'.txt',text}));
  const data=splitCorpus(docs,{mode:'Recursive'});
  const {chunks}=data;
  const raw=BM25Search.rank(chunks,'query',3);
  assert.deepEqual(Array.from(raw,h=>h.id),[1,2,3]);
  const cleaned=BM25Search.search(chunks,'query',3,true);
  assert.deepEqual(Array.from(cleaned.hits,h=>h.id),[1,4]);
  assert.equal(cleaned.hits[1].rawRank,4);
  assert.equal(cleaned.skipped,2);
  const input='query || real evidence';
  assert.equal(BatchEval.run(chunks,input,1,data.chars,false).evidence.hitAt3,0);
  const batch=BatchEval.run(chunks,input,1,data.chars,true);
  assert.equal(batch.evidence.hitAt3,1);
  assert.equal(batch.evidence.mrrAt3,.5);
  assert.equal(batch.skipped,2);
  const report=markdownReport([{key:'A',data}],input,1,true,true);
  assert(report.includes('跳过 2 个重复候选') && report.includes('原 4') && report.includes('0.txt'));
});
test('source overlap threshold counts original positions and excludes other documents',()=>{
  const first={source:'a',start:0,end:100};
  assert(samePassage(first,{source:'a',start:40,end:140}));
  assert(!samePassage(first,{source:'a',start:41,end:141}));
  assert(!samePassage(first,{source:'b',start:0,end:100}));
  const chunks=['one','two','three'].map((word,i)=>({id:i+1,start:i*40,end:i*40+100,text:'term '+word,source:'a'}));
  assert.deepEqual(Array.from(BM25Search.rank(chunks,'term',2,true),h=>h.id),[1,3]);
  assert.equal(BM25Search.rank(chunks,'term',2,false)[1].id,2);
});
console.log('100% PASS · '+passed+' checks, 0 failures');
