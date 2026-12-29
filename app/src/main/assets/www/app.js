'use strict';
const APP_VERSION='0.7.0';
const $=id=>document.getElementById(id);
let ctx,audioBuf=null,guitarBuf=null,stems={},notes=[],tabText='',midiBytes=null,fileName='';
$('ver').textContent='Guitar Stem Tab v'+APP_VERSION;
function status(s){$('status').textContent=s;}
async function decode(ab,name){
  ctx=ctx||new (window.AudioContext||window.webkitAudioContext)();
  audioBuf=await ctx.decodeAudioData(ab);fileName=name;
  $('fileInfo').textContent=name+' · '+audioBuf.duration.toFixed(1)+'s · '+audioBuf.sampleRate+' Hz · '+audioBuf.numberOfChannels+'ch';
  drawWave(audioBuf);$('demux').disabled=false;
  if(!$('song').value)$('song').value=name.replace(/\.[^.]+$/,'').replace(/[-_]+/g,' ');
}
$('file').onchange=async e=>{const f=e.target.files[0];if(f)decode(await f.arrayBuffer(),f.name);};
$('loadUrl').onclick=async()=>{const u=$('url').value.trim();if(!u)return;status('Fetching…');
  try{const r=await fetch(u);if(!r.ok)throw new Error(r.status);decode(await r.arrayBuffer(),u.split('/').pop()||'audio');}
  catch(err){status('Fetch failed (CORS/blocked?): '+err.message+' — download the file and pick it instead.');}};
function drawWave(buf){const c=$('wave'),g=c.getContext('2d'),d=buf.getChannelData(0);
  g.clearRect(0,0,c.width,c.height);g.fillStyle='#ffb054';
  const step=Math.floor(d.length/c.width);
  for(let x=0;x<c.width;x++){let m=0;for(let i=0;i<step;i+=50)m=Math.max(m,Math.abs(d[x*step+i]||0));
    g.fillRect(x,c.height/2-m*c.height/2,1,Math.max(1,m*c.height));}}
/* --- Demux: spectral masking separation (on-device approximation) ---
   FFT frames, soft masks by band + harmonic/percussive + center/side. */
function fft(re,im){const n=re.length;for(let i=1,j=0;i<n;i++){let bit=n>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;
  if(i<j){[re[i],re[j]]=[re[j],re[i]];[im[i],im[j]]=[im[j],im[i]];}}
  for(let len=2;len<=n;len<<=1){const ang=-2*Math.PI/len,wr=Math.cos(ang),wi=Math.sin(ang);
    for(let i=0;i<n;i+=len){let cwr=1,cwi=0;for(let j=0;j<len/2;j++){
      const ur=re[i+j],ui=im[i+j],vr=re[i+j+len/2]*cwr-im[i+j+len/2]*cwi,vi=re[i+j+len/2]*cwi+im[i+j+len/2]*cwr;
      re[i+j]=ur+vr;im[i+j]=ui+vi;re[i+j+len/2]=ur-vr;im[i+j+len/2]=ui-vi;
      const t=cwr*wr-cwi*wi;cwi=cwr*wi+cwi*wr;cwr=t;}}}}
function ifft(re,im){for(let i=0;i<re.length;i++)im[i]=-im[i];fft(re,im);
  for(let i=0;i<re.length;i++){re[i]/=re.length;im[i]=-im[i]/re.length;}}
$('demux').onclick=async()=>{
  status('Demuxing…');await new Promise(r=>setTimeout(r,30));
  const sr=audioBuf.sampleRate,L=audioBuf.getChannelData(0),
        R=audioBuf.numberOfChannels>1?audioBuf.getChannelData(1):L;
  const N=2048,H=N/2,win=new Float32Array(N);
  for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(N-1));
  const outs={guitar:new Float32Array(L.length),bass:new Float32Array(L.length),
              drums:new Float32Array(L.length),vocals:new Float32Array(L.length)};
  const norm=new Float32Array(L.length);
  let prevMag=null;
  for(let start=0;start+N<=L.length;start+=H){
    const re=new Float64Array(N),im=new Float64Array(N),
          reR=new Float64Array(N),imR=new Float64Array(N);
    for(let i=0;i<N;i++){re[i]=((L[start+i]+R[start+i])/2)*win[i];reR[i]=((L[start+i]-R[start+i])/2)*win[i];}
    fft(re,im);fft(reR,imR);
    const mag=new Float64Array(N/2);for(let k=0;k<N/2;k++)mag[k]=Math.hypot(re[k],im[k]);
    const masks={guitar:new Float64Array(N),bass:new Float64Array(N),drums:new Float64Array(N),vocals:new Float64Array(N)};
    for(let k=0;k<N;k++){const f=Math.min(k,N-k)*sr/N;
      const center=Math.hypot(re[k],im[k]),side=Math.hypot(reR[k],imR[k]);
      const centerRatio=center/(center+side+1e-9);
      const flux=prevMag&&k<N/2?Math.max(0,mag[k]-prevMag[k])/(mag[k]+1e-9):0;
      let g=0,b=0,d=0,v=0;
      if(f<180)b=1; else if(f<250){b=.6;g=.4;}
      else if(f<5000){g=.75;v=.25;} else if(f<8000){g=.5;d=.3;v=.2;} else d=.8;
      if(flux>0.55){d=Math.max(d,.75);g*=.35;v*=.35;}          // percussive transient
      if(centerRatio>0.82&&f>300&&f<3400){v+=.45;g*=.55;}       // center vocals
      if(centerRatio<0.45&&f>250&&f<6000)g+=.35;                // wide guitars
      const s=g+b+d+v||1;masks.guitar[k]=g/s;masks.bass[k]=b/s;masks.drums[k]=d/s;masks.vocals[k]=v/s;}
    prevMag=mag;
    for(const name in outs){
      const mr=new Float64Array(N),mi=new Float64Array(N);
      for(let k=0;k<N;k++){mr[k]=re[k]*masks[name][k];mi[k]=im[k]*masks[name][k];}
      ifft(mr,mi);
      for(let i=0;i<N;i++)outs[name][start+i]+=mr[i]*win[i];}
    for(let i=0;i<N;i++)norm[start+i]+=win[i]*win[i];
    if(start%(H*200)===0){status('Demuxing… '+Math.round(start/L.length*100)+'%');await new Promise(r=>setTimeout(r,0));}
  }
  stems={};$('stems').innerHTML='';
  for(const name in outs){
    const buf=ctx.createBuffer(1,L.length,sr),ch=buf.getChannelData(0);
    for(let i=0;i<L.length;i++)ch[i]=outs[name][i]/Math.max(norm[i],1e-6);
    stems[name]=buf;
    const row=document.createElement('div');row.className='stem';
    row.innerHTML='<b>'+name+'</b>';
    const play=document.createElement('audio');play.controls=true;play.style.flex='1';
    play.src=URL.createObjectURL(wavBlob(buf));
    const dl=document.createElement('button');dl.textContent='⬇ WAV';
    dl.onclick=()=>download(wavBlob(buf),name+'.wav');
    row.append(play,dl);$('stems').append(row);}
  guitarBuf=stems.guitar;$('transcribe').disabled=false;
  status('Demux done. Guitar stem ready — transcribe next.');
};
function wavBlob(buf){const d=buf.getChannelData(0),sr=buf.sampleRate,
  ab=new ArrayBuffer(44+d.length*2),v=new DataView(ab);
  const ws=(o,s)=>{for(let i=0;i<s.length;i++)v.setUint8(o+i,s.charCodeAt(i));};
  ws(0,'RIFF');v.setUint32(4,36+d.length*2,true);ws(8,'WAVEfmt ');v.setUint32(16,16,true);
  v.setUint16(20,1,true);v.setUint16(22,1,true);v.setUint32(24,sr,true);v.setUint32(28,sr*2,true);
  v.setUint16(32,2,true);v.setUint16(34,16,true);ws(36,'data');v.setUint32(40,d.length*2,true);
  for(let i=0;i<d.length;i++)v.setInt16(44+i*2,Math.max(-1,Math.min(1,d[i]))*32767,true);
  return new Blob([ab],{type:'audio/wav'});}
function download(blob,name){const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();}
/* --- Transcription: YIN pitch track on guitar stem -> notes -> MIDI + tab --- */
$('transcribe').onclick=async()=>{
  status('Transcribing guitar stem…');await new Promise(r=>setTimeout(r,30));
  const d=guitarBuf.getChannelData(0),sr=guitarBuf.sampleRate,
        frame=2048,hop=1024,frames=[];
  for(let s=0;s+frame<d.length;s+=hop){
    const seg=d.subarray(s,s+frame);let rms=0;for(const x of seg)rms+=x*x;rms=Math.sqrt(rms/frame);
    let midi=null,conf=0;
    if(rms>0.012&&window.Pitch&&Pitch.detect){
      const f=Pitch.detectPitch(seg,sr);
      if(f&&f>60&&f<1400){midi=Math.round(69+12*Math.log2(f/440));conf=Math.min(1,rms*8);}}
    frames.push({t:s/sr,midi,conf,rms});
    if(frames.length%400===0){status('Transcribing… '+Math.round(s/d.length*100)+'%');await new Promise(r=>setTimeout(r,0));}}
  // median smooth + segment
  notes=[];let cur=null;
  for(let i=0;i<frames.length;i++){
    const win=frames.slice(Math.max(0,i-2),i+3).map(f=>f.midi).filter(m=>m!=null).sort((a,b)=>a-b);
    const m=win.length>=3?win[Math.floor(win.length/2)]:null;
    if(m!=null&&cur&&cur.midi===m){cur.end=frames[i].t;cur.conf=Math.max(cur.conf,frames[i].conf);}
    else{if(cur&&cur.end-cur.start>=0.07)notes.push(cur);
      cur=m!=null?{midi:m,start:frames[i].t,end:frames[i].t,conf:frames[i].conf}:null;}}
  if(cur&&cur.end-cur.start>=0.07)notes.push(cur);
  midiBytes=buildMidi(notes);tabText=buildTab(notes);
  $('tab').textContent=tabText;
  $('dlTab').disabled=$('dlMidi').disabled=$('copyTab').disabled=false;
  status('Done: '+notes.length+' guitar notes. Review/edit before uploading — low-confidence notes marked ? in tab.');
};
function buildMidi(ns){
  const tpq=480,usec=500000,ev=[];let last=0;
  const vlq=n=>{const b=[n&0x7f];n>>=7;while(n){b.unshift(0x80|(n&0x7f));n>>=7;}return b;};
  const push=(tick,bytes)=>{ev.push(...vlq(Math.max(0,tick-last)),...bytes);last=tick;};
  push(0,[0xff,0x51,0x03,(usec>>16)&255,(usec>>8)&255,usec&255]);
  const evs=[];
  ns.forEach(n=>{evs.push({t:Math.round(n.start*2*tpq),on:1,m:n.midi,v:Math.round(50+n.conf*60)});
                 evs.push({t:Math.round(n.end*2*tpq),on:0,m:n.midi,v:0});});
  evs.sort((a,b)=>a.t-b.t||a.on-b.on);
  evs.forEach(e=>push(e.t,[e.on?0x90:0x80,e.m,e.v]));
  push(last+tpq,[0xff,0x2f,0x00]);
  const head=[0x4d,0x54,0x68,0x64,0,0,0,6,0,0,0,1,(tpq>>8)&255,tpq&255,
              0x4d,0x54,0x72,0x6b,(ev.length>>24)&255,(ev.length>>16)&255,(ev.length>>8)&255,ev.length&255];
  return new Uint8Array([...head,...ev]);
}
function buildTab(ns){
  const tuning=$('tuning').value.split(',').map(Number),capo=+$('capo').value||0;
  const names=['e','B','G','D','A','E'];
  const title=($('song').value||'Untitled')+($('artist').value?' — '+$('artist').value:'');
  let out=title+'\nGuitar Stem Tab v'+APP_VERSION+' · tuning '+tuning.map(m=>['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][m%12]).join(' ')
    +(capo?' · capo '+capo:'')+' · '+ns.length+' notes\n\n';
  const colsPerLine=64;
  // quantize to 0.125s columns
  const cols=ns.map(n=>{
    let best=null;
    tuning.forEach((open,s)=>{const fret=n.midi-open-capo;
      if(fret>=0&&fret<=24){const score=Math.abs(fret-7)+(5-s)*0.4;
        if(!best||score<best.score)best={string:5-s,fret,score};}});
    return{col:Math.round(n.start/0.125),best,conf:n.conf};}).filter(c=>c.best);
  const maxCol=cols.length?Math.max(...cols.map(c=>c.col)):0;
  for(let lineStart=0;lineStart<=maxCol;lineStart+=colsPerLine){
    const rows=names.map(n=>n+'|');
    for(let c=lineStart;c<lineStart+colsPerLine;c++){
      const here=cols.filter(x=>x.col===c);
      for(let s=0;s<6;s++){
        const hit=here.find(x=>x.best.string===s);
        rows[s]+=hit?String(hit.best.fret)+(hit.conf<0.35?'?':'-'):'--';
        if(hit&&String(hit.best.fret).length===1)rows[s]+='-';
        else if(!hit)rows[s]+='';
      }}
    out+=rows.map(r=>r+'|').join('\n')+'\n\n';}
  out+='? = low confidence, check by ear.\n';
  return out;
}
$('dlTab').onclick=()=>download(new Blob([tabText],{type:'text/plain'}),'tab.txt');
$('dlMidi').onclick=()=>download(new Blob([midiBytes],{type:'audio/midi'}),'guitar.mid');
$('copyTab').onclick=()=>navigator.clipboard&&navigator.clipboard.writeText(tabText);
/* --- Upload to repo tab database via GitHub API --- */
$('upload').onclick=async()=>{
  const token=$('token').value.trim();if(!token){$('upStatus').textContent='Paste a GitHub token first.';return;}
  localStorage.setItem('gst-token',token);
  const slug=(($('artist').value?$('artist').value+'-':'')+($('song').value||'untitled'))
    .toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const meta={song:$('song').value,artist:$('artist').value,source:fileName,
    tuning:$('tuning').selectedOptions[0].text,capo:+$('capo').value||0,
    notes:notes.length,app:'Guitar Stem Tab v'+APP_VERSION,
    method:'on-device spectral demux + YIN pitch transcription',
    date:new Date().toISOString()};
  const b64=bytes=>btoa(String.fromCharCode(...new Uint8Array(bytes)));
  const put=async(path,content)=>{
    const r=await fetch('https://api.github.com/repos/Superdrizzle/guitar-stem-tab/contents/tabs/'+slug+'/'+path,
      {method:'PUT',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
       body:JSON.stringify({message:'Add tab: '+meta.song,content})});
    if(!r.ok)throw new Error(path+' '+r.status);};
  try{$('upStatus').textContent='Uploading…';
    await put('tab.txt',b64(new TextEncoder().encode(tabText)));
    await put('guitar.mid',b64(midiBytes));
    await put('meta.json',b64(new TextEncoder().encode(JSON.stringify(meta,null,2))));
    $('upStatus').textContent='Uploaded ✅ tabs/'+slug+'/ in Superdrizzle/guitar-stem-tab';
  }catch(e){$('upStatus').textContent='Upload failed: '+e.message;}};
$('token').value=localStorage.getItem('gst-token')||'';
$('checkUpdate').onclick=async()=>{
  try{const r=await fetch('https://api.github.com/repos/Superdrizzle/guitar-stem-tab/releases/latest');
    const j=await r.json();status('Latest release: '+(j.tag_name||'none yet')+' (you have v'+APP_VERSION+')');
    const apk=(j.assets||[]).find(a=>a.name.endsWith('.apk'));
    if(apk&&j.tag_name!=='v'+APP_VERSION)location.href=apk.browser_download_url;
  }catch(e){status('Update check failed: '+e.message);}};
/* --- v0.2: media player, YouTube/URL via native fetch, Demucs cloud --- */
let originalBlob=null;
const _decode=decode;
decode=async function(ab,name){
  originalBlob=new Blob([ab]);
  $('player').src=URL.createObjectURL(originalBlob);
  await _decode(ab,name);
};
function b64ToBuf(b64){const bin=atob(b64),u=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i);return u.buffer;}
async function nativeFetch(url){
  if(window.Android&&Android.fetchUrl){
    const r=await new Promise(res=>setTimeout(()=>res(Android.fetchUrl(url)),10));
    if(r.startsWith('ERR:'))throw new Error(r.slice(4));
    return b64ToBuf(r);}
  const r=await fetch(url);if(!r.ok)throw new Error(r.status);return r.arrayBuffer();}
$('loadUrl').onclick=async()=>{
  const u=$('url').value.trim();if(!u)return;status('Loading…');
  try{
    if(/youtube\.com|youtu\.be/.test(u)){
      status('YouTube detected — extracting audio…');
      let audioUrl=null;
      for(const api of ['https://api.cobalt.tools/','https://cobalt-api.meowing.de/']){
        try{const r=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
          body:JSON.stringify({url:u,downloadMode:'audio',audioFormat:'mp3'})});
          const j=await r.json();if(j.url){audioUrl=j.url;break;}}catch(e){}}
      if(!audioUrl)throw new Error('YouTube extraction blocked — download the MP3 and use the file browser.');
      await decode(await nativeFetch(audioUrl),'youtube-audio.mp3');
    }else{
      await decode(await nativeFetch(u),u.split('/').pop().split('?')[0]||'audio');
    }
    status('Loaded. Press play, then Demux.');
  }catch(err){status('Load failed: '+err.message);}};
/* Demucs via Hugging Face Gradio Space */
async function demucsCloud(){
  const base=($('demucsUrl').value.trim()||'https://akhaliq-demucs.hf.space').replace(/\/$/,'');
  localStorage.setItem('gst-demucs',base);
  status('Uploading to Demucs ('+base+')…');
  const fd=new FormData();fd.append('files',originalBlob,fileName||'song.mp3');
  let r=await fetch(base+'/gradio_api/upload',{method:'POST',body:fd});
  if(!r.ok)throw new Error('upload '+r.status);
  const uploaded=await r.json();
  const path=Array.isArray(uploaded)?uploaded[0]:uploaded;
  status('Demucs separating (can take minutes)…');
  r=await fetch(base+'/gradio_api/queue/join',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({data:[{path:path,orig_name:fileName||'song.mp3'}],fn_index:0})});
  if(!r.ok)throw new Error('queue '+r.status);
  const {event_id}=await r.json();
  const resp=await fetch(base+'/gradio_api/queue/data?event_id='+event_id);
  const text=await resp.text();
  const lines=text.split('\n').filter(l=>l.startsWith('data:'));
  let out=null;
  for(const l of lines){try{const j=JSON.parse(l.slice(5));
    if(j.msg==='process_completed')out=j.output.data;}catch(e){}}
  if(!out)throw new Error('Demucs returned no stems (space busy/down?)');
  // collect file urls from output
  const files=[];
  (function walk(x){if(!x)return;
    if(typeof x==='object'){if(x.url)files.push(x);else Object.values(x).forEach(walk);}})(out);
  if(!files.length)throw new Error('No stem files in Demucs output');
  stems={};$('stems').innerHTML='';
  for(const f of files){
    const name=(f.orig_name||f.path||'stem').split('/').pop().replace(/\.[^.]+$/,'').toLowerCase();
    const ab=await nativeFetch(f.url.startsWith('http')?f.url:base+f.url);
    const buf=await ctx.decodeAudioData(ab.slice(0));
    stems[name]=buf;
    const row=document.createElement('div');row.className='stem';
    row.innerHTML='<b>'+name+'</b>';
    const au=document.createElement('audio');au.controls=true;au.style.flex='1';
    au.src=URL.createObjectURL(new Blob([ab]));
    const dl=document.createElement('button');dl.textContent='⬇';
    dl.onclick=()=>download(new Blob([ab]),name+'.wav');
    row.append(au,dl);$('stems').append(row);}
  guitarBuf=stems.guitar||stems.other||Object.values(stems)[0];
  $('transcribe').disabled=false;
  status('Demucs done: '+Object.keys(stems).join(', ')+'. Guitar stem ready.');
}
const _localDemux=$('demux').onclick;
$('demux').onclick=async()=>{
  if($('engine').value==='demucs'){
    try{await demucsCloud();}
    catch(e){status('Demucs failed: '+e.message+' — falling back to on-device spectral.');await _localDemux();}
  }else await _localDemux();
};
$('demucsUrl').value=(localStorage.getItem('gst-demucs')||'').replace('https://akhaliq-demucs.hf.space','');
/* --- v0.3: working Demucs endpoint + guitar->MIDI->tab pipeline --- */
async function demucsCloud2(){
  const base=($('demucsUrl').value.trim()||'https://aclouditation-vocal-separate-gpu.hf.space').replace(/\/$/,'');
  localStorage.setItem('gst-demucs',base);
  status('Uploading to Demucs HTDemucs 6-stem…');
  const fd=new FormData();fd.append('files',originalBlob,fileName||'song.mp3');
  let r=await fetch(base+'/gradio_api/upload',{method:'POST',body:fd});
  if(!r.ok)throw new Error('upload '+r.status);
  const uploaded=await r.json();const path=Array.isArray(uploaded)?uploaded[0]:uploaded;
  status('Demucs separating guitar/bass/drums/vocals/piano/other (minutes)…');
  r=await fetch(base+'/gradio_api/call/separate_stems',{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({data:[{path:path,orig_name:fileName||'song.mp3'},'6stems','quality']})});
  if(!r.ok)throw new Error('call '+r.status);
  const {event_id}=await r.json();
  const resp=await fetch(base+'/gradio_api/call/separate_stems/'+event_id);
  const text=await resp.text();let out=null;
  for(const l of text.split('\n')){if(l.startsWith('data:')){try{const j=JSON.parse(l.slice(5));
    if(Array.isArray(j))out=j;}catch(e){}}}
  if(!out)throw new Error('Demucs no output: '+text.slice(-300));
  const files=[];(function walk(x){if(!x)return;
    if(typeof x==='object'){if(x.url&&/\.(wav|mp3|flac)$/i.test(x.url))files.push(x);
      else Object.values(x).forEach(walk);}})(out);
  if(!files.length)throw new Error('No stem files returned');
  stems={};$('stems').innerHTML='';
  for(const f of files){
    const name=(f.orig_name||f.path||'stem').split('/').pop().replace(/\.[^.]+$/,'')
      .toLowerCase().replace(/.*?(guitar|bass|drums|vocals|piano|other).*/,'$1');
    if(stems[name])continue;
    const ab=await nativeFetch(f.url.startsWith('http')?f.url:base+f.url);
    stems[name]=await ctx.decodeAudioData(ab.slice(0));
    const row=document.createElement('div');row.className='stem';
    row.innerHTML='<b>'+name+'</b>';
    const au=document.createElement('audio');au.controls=true;au.style.flex='1';
    au.src=URL.createObjectURL(new Blob([ab]));
    const dl=document.createElement('button');dl.textContent='⬇';
    dl.onclick=()=>download(new Blob([ab]),name+'.wav');
    row.append(au,dl);$('stems').append(row);}
  guitarBuf=stems.guitar||stems.other||Object.values(stems)[0];
  $('transcribe').disabled=false;
  status('Demucs done: '+Object.keys(stems).join(', ')+'. Guitar stem ready.');
}
$('demux').onclick=async()=>{
  if($('engine').value==='demucs'){
    try{await demucsCloud2();}
    catch(e){status('Demucs failed: '+e.message+' — on-device fallback.');await _localDemux();}
  }else await _localDemux();};
/* Guitar stem -> MIDI (polyphonic FFT peaks + YIN) -> tab FROM the MIDI */
function parseMidi(bytes){
  let i=14;const tpq=(bytes[12]<<8)|bytes[13];
  i+=8;const trackLen=(bytes[i-4]<<24)|(bytes[i-3]<<16)|(bytes[i-2]<<8)|bytes[i-1];
  const end=i+trackLen;let tick=0,statusByte=0;const open={},out=[];
  const vlq=()=>{let v=0;while(true){const b=bytes[i++];v=(v<<7)|(b&0x7f);if(!(b&0x80))break;}return v;};
  while(i<end){tick+=vlq();let b=bytes[i];
    if(b&0x80){statusByte=b;i++;} 
    if(statusByte===0xff){i++;const len=vlq();i+=len;continue;}
    const type=statusByte&0xf0,note=bytes[i],vel=bytes[i+1];i+=2;
    if(type===0x90&&vel>0)open[note]={start:tick,vel};
    else if(type===0x80||(type===0x90&&vel===0)){
      if(open[note]){out.push({midi:note,start:open[note].start/(tpq*2),
        end:tick/(tpq*2),conf:open[note].vel/127});delete open[note];}}}
  return out.sort((a,b)=>a.start-b.start);}
function buildTabFromMidi(midi){
  const ns=parseMidi(midi);
  const tuning=$('tuning').value.split(',').map(Number),capo=+$('capo').value||0;
  const names=['e','B','G','D','A','E'];
  const title=($('song').value||'Untitled')+($('artist').value?' — '+$('artist').value:'');
  let out=title+'\nTranscribed from guitar MIDI · Guitar Stem Tab v'+APP_VERSION
    +' · '+ns.length+' notes'+(capo?' · capo '+capo:'')+'\n\n';
  if(!ns.length)return out+'(no notes detected — try Demucs engine or louder guitar stem)\n';
  // assign strings: prefer low fret, avoid same string collision per column
  const step=0.125,cols={};
  ns.forEach(n=>{
    const col=Math.round(n.start/step);
    const options=tuning.map((open,s)=>({string:5-s,fret:n.midi-open-capo}))
      .filter(o=>o.fret>=0&&o.fret<=24)
      .sort((a,b)=>(a.fret===0?-2:a.fret)-(b.fret===0?-2:b.fret));
    cols[col]=cols[col]||[];
    const used=new Set(cols[col].map(c=>c.string));
    const pick=options.find(o=>!used.has(o.string))||options[0];
    if(pick)cols[col].push({...pick,conf:n.conf});});
  let maxCol=0;for(const k in cols)if(+k>maxCol)maxCol=+k;
  const perLine=48;
  for(let start=0;start<=maxCol;start+=perLine){
    const rows=names.map(n=>n+'|');
    for(let c=start;c<start+perLine;c++){
      for(let s=0;s<6;s++){
        const hit=(cols[c]||[]).find(x=>x.string===s);
        rows[s]+=hit?String(hit.fret).padEnd(2,'-'):'--';}}
    out+=rows.map(r=>r+'|').join('\n')+'\n\n';}
  return out;}
$('transcribe').onclick=async()=>{
  status('Converting guitar stem to MIDI…');await new Promise(r=>setTimeout(r,30));
  const d=guitarBuf.getChannelData(0),sr=guitarBuf.sampleRate;
  const N=4096,hop=2048,win=new Float32Array(N);
  for(let i=0;i<N;i++)win[i]=0.5-0.5*Math.cos(2*Math.PI*i/(N-1));
  const active={};notes=[];
  const frameCount=Math.floor((d.length-N)/hop);
  for(let fi=0;fi<frameCount;fi++){
    const s=fi*hop,t=s/sr;
    const re=new Float64Array(N),im=new Float64Array(N);
    let rms=0;for(let i=0;i<N;i++){re[i]=d[s+i]*win[i];rms+=d[s+i]*d[s+i];}
    rms=Math.sqrt(rms/N);
    if(rms<=0.003){for(const m in active){if(t-active[m].end>0.09){if(active[m].end-active[m].start>=0.06)notes.push(active[m]);delete active[m];}}continue;}
    fft(re,im);
    const mag=new Float64Array(N/2);
    for(let k=0;k<N/2;k++)mag[k]=Math.hypot(re[k],im[k]);
    // candidate notes 40..88: fundamental + harmonic score
    const scored=[];
    for(let m=40;m<=88;m++){
      const f=440*Math.pow(2,(m-69)/12);
      let score=0;
      [1,2,3,4].forEach((h,hi)=>{const k=Math.round(f*h*N/sr);
        if(k<N/2)score+=Math.max(mag[k-1]||0,mag[k],mag[k+1]||0)/(hi+1);});
      scored.push({m,score});}
    scored.sort((a,b)=>b.score-a.score);
    const top=scored[0],present=new Set();
    if(rms>0.003&&top){
      for(const c of scored.slice(0,6)){
        if(c.score>top.score*0.35){
          // suppress octaves/fifths of stronger note
          if([...present].some(p=>Math.abs(p-c.m)===12||Math.abs(p-c.m)===19))continue;
          present.add(c.m);if(present.size>=4)break;}}}
    for(const m of present){
      if(!active[m])active[m]={midi:m,start:t,end:t,conf:Math.min(1,rms*6)};
      else{active[m].end=t;active[m].conf=Math.max(active[m].conf,Math.min(1,rms*6));}}
    for(const m in active){
      if(!present.has(+m)){
        if(t-active[m].end>0.09){
          if(active[m].end-active[m].start>=0.06)notes.push(active[m]);
          delete active[m];}}}
    if(fi%800===0){status('Guitar → MIDI… '+Math.round(fi/frameCount*100)+'% ('+notes.length+' notes)');
      await new Promise(r=>setTimeout(r,0));}}
  for(const m in active)if(active[m].end-active[m].start>=0.06)notes.push(active[m]);
  if(!notes.length){
    status('FFT found no notes — YIN fallback…');
    let cur=null;
    for(let s=0;s+2048<d.length;s+=1024){
      const f=Pitch.detectPitch(d.subarray(s,s+2048),sr);
      const t2=s/sr;
      if(f>60&&f<1200){
        const m=Math.round(69+12*Math.log2(f/440));
        if(cur&&cur.midi===m)cur.end=t2;
        else{if(cur&&cur.end-cur.start>=0.06)notes.push(cur);
          cur={midi:m,start:t2,end:t2,conf:0.7};}}
      else{if(cur&&cur.end-cur.start>=0.06)notes.push(cur);cur=null;}}
    if(cur&&cur.end-cur.start>=0.06)notes.push(cur);}
  notes.sort((a,b)=>a.start-b.start);
  status('Detected '+notes.length+' notes.');
  if(notes.length>4000)notes=notes.filter((n,i)=>i%Math.ceil(notes.length/4000)===0);
  try{
    status('Step 1: creating MIDI file ('+notes.length+' notes)…');
    midiBytes=buildMidi(notes);
    if(!midiBytes||midiBytes.length<30)throw new Error('MIDI file empty');
    $('dlMidi').disabled=false;
    status('MIDI created: '+midiBytes.length+' bytes. Step 2: tab from MIDI…');
    await new Promise(r=>setTimeout(r,30));
    tabText=buildTabFromMidi(midiBytes);
  }catch(e){status('Error: '+e.message);$('tab').textContent='Error: '+e.stack;return;}
  $('tab').textContent=tabText;
  $('dlTab').disabled=$('dlMidi').disabled=$('copyTab').disabled=false;
  status('Done: guitar → '+notes.length+' MIDI notes → tab transcribed from MIDI.');
};
/* --- v0.4: optimal fingering (DP) + Rocksmith-style MIDI playback --- */
let fingering=[]; // {midi,start,end,string(0=high e),fret}
function optimalFingering(ns){
  const tuning=$('tuning').value.split(',').map(Number),capo=+$('capo').value||0;
  // group simultaneous notes (within 60ms) into chords
  const groups=[];ns.forEach(n=>{
    const g=groups[groups.length-1];
    if(g&&Math.abs(n.start-g.start)<0.06)g.notes.push(n);
    else groups.push({start:n.start,notes:[n]});});
  // candidate assignments per group
  const cand=groups.map(g=>{
    let combos=[[]];
    for(const n of g.notes){
      const opts=tuning.map((open,s)=>({string:5-s,fret:n.midi-open-capo,midi:n.midi,
          start:n.start,end:n.end}))
        .filter(o=>o.fret>=0&&o.fret<=24);
      const next=[];
      for(const c of combos)for(const o of opts)
        if(!c.some(x=>x.string===o.string))next.push([...c,o]);
      combos=next.length?next:combos;}
    return combos.slice(0,400);});
  const handPos=c=>{const f=c.map(x=>x.fret).filter(x=>x>0);
    return f.length?Math.min(...f):0;};
  const localCost=c=>{
    const frets=c.map(x=>x.fret).filter(x=>x>0);
    let cost=0;
    if(frets.length){
      cost+=Math.max(...frets)-Math.min(...frets)*1.6; // stretch
      cost+=Math.min(...frets)*0.12;                    // prefer lower positions
      if(Math.max(...frets)-Math.min(...frets)>4)cost+=25; // unplayable stretch
    }
    cost-=c.filter(x=>x.fret===0).length*1.5;           // open strings easy
    return cost;};
  // Viterbi DP: minimize hand movement between chords
  let dp=cand[0].map(c=>({cost:localCost(c),prev:-1}));
  const back=[];
  for(let i=1;i<groups.length;i++){
    const ndp=[],nb=[];
    cand[i].forEach((c,ci)=>{
      let best=1e18,bp=0;
      dp.forEach((d,pi)=>{
        const move=Math.abs(handPos(c)-handPos(cand[i-1][pi]));
        const dt=Math.max(0.05,groups[i].start-groups[i-1].start);
        const cost=d.cost+localCost(c)+move*2.2/Math.min(1,dt*2)+(move>5?12:0);
        if(cost<best){best=cost;bp=pi;}});
      ndp.push({cost:best,prev:bp});nb.push(bp);});
    dp=ndp;back.push(nb);}
  let idx=dp.reduce((b,d,i)=>d.cost<dp[b].cost?i:b,0);
  const chosen=new Array(groups.length);
  for(let i=groups.length-1;i>=0;i--){chosen[i]=cand[i][idx];
    if(i>0)idx=back[i-1][idx];}
  return chosen.flat().sort((a,b)=>a.start-b.start);}
const _tabFromMidi=buildTabFromMidi;
buildTabFromMidi=function(midi){
  const ns=parseMidi(midi);
  try{fingering=optimalFingering(ns);}catch(e){fingering=[];}
  if(ns.length&&!fingering.length){
    const tuning=$('tuning').value.split(',').map(Number),capo=+$('capo').value||0;
    fingering=ns.map(n=>{
      const opts=tuning.map((open,s)=>({string:5-s,fret:n.midi-open-capo,
        midi:n.midi,start:n.start,end:n.end}))
        .filter(o=>o.fret>=0&&o.fret<=24).sort((a,b)=>a.fret-b.fret);
      return opts[0];}).filter(Boolean);}
  const names=['e','B','G','D','A','E'];
  const capo=+$('capo').value||0;
  const title=($('song').value||'Untitled')+($('artist').value?' — '+$('artist').value:'');
  let out=title+'\nTranscribed from guitar MIDI · easy-play fingering · Guitar Stem Tab v'
    +APP_VERSION+' · '+ns.length+' notes'+(capo?' · capo '+capo:'')+'\n\n';
  if(!ns.length)return out+'(no notes detected)\n';
  const step=0.125,cols={};
  fingering.forEach(n=>{const c=Math.round(n.start/step);
    (cols[c]=cols[c]||[]).push(n);});
  let maxCol=0;for(const k in cols)if(+k>maxCol)maxCol=+k;const perLine=48;
  for(let start=0;start<=maxCol;start+=perLine){
    const rows=names.map(n=>n+'|');
    for(let c=start;c<start+perLine;c++)
      for(let s=0;s<6;s++){
        const hit=(cols[c]||[]).find(x=>x.string===s);
        rows[s]+=hit?String(hit.fret).padEnd(2,'-'):'--';}
    out+=rows.map(r=>r+'|').join('\n')+'\n\n';}
  $('playMidi').disabled=false;
  autoUpload();
  return out;};
/* Karplus-Strong plucked string synth */
function pluck(midi,when,dur){
  const f=440*Math.pow(2,(midi-69)/12),sr=ctx.sampleRate;
  const len=Math.floor(sr*Math.min(2.5,Math.max(0.35,dur+0.3)));
  const buf=ctx.createBuffer(1,len,sr),d=buf.getChannelData(0);
  const period=Math.max(2,Math.round(sr/f)),ring=new Float32Array(period);
  for(let i=0;i<period;i++)ring[i]=Math.random()*2-1;
  let idx=0;
  for(let i=0;i<len;i++){
    const cur=ring[idx],nxt=ring[(idx+1)%period];
    const v=0.996*0.5*(cur+nxt);ring[idx]=v;d[i]=cur;idx=(idx+1)%period;}
  const src=ctx.createBufferSource();src.buffer=buf;
  const g=ctx.createGain();g.gain.value=0.5;
  const filt=ctx.createBiquadFilter();filt.type='lowpass';filt.frequency.value=5200;
  src.connect(filt).connect(g).connect(ctx.destination);src.start(when);window._pluckSrcs=window._pluckSrcs||[];window._pluckSrcs.push(src);}
/* Rocksmith-style highway */
const STRING_COLORS=['#c77dff','#7ee787','#ffb054','#4cc9f0','#ffd60a','#ff5964'];
function drawHighway(now){
  const cv=$('highway');if(!cv)return;const g=cv.getContext('2d');
  const W=cv.width,H=cv.height;g.fillStyle='#0b0d10';g.fillRect(0,0,W,H);
  const laneW=W/6,hitY=H-64,windowSec=3.2;
  for(let s=0;s<6;s++){
    g.fillStyle='rgba(255,255,255,.045)';
    if(s%2)g.fillRect(s*laneW,0,laneW,H);
    g.strokeStyle=STRING_COLORS[s];g.globalAlpha=.55;g.lineWidth=2;
    g.beginPath();g.moveTo(s*laneW+laneW/2,0);g.lineTo(s*laneW+laneW/2,H);g.stroke();
    g.globalAlpha=1;g.fillStyle=STRING_COLORS[s];
    g.font='bold 20px sans-serif';g.textAlign='center';
    g.fillText(['e','B','G','D','A','E'][s],s*laneW+laneW/2,H-16);}
  g.strokeStyle='#ffb054';g.lineWidth=4;
  g.beginPath();g.moveTo(0,hitY);g.lineTo(W,hitY);g.stroke();
  g.shadowColor='#ffb054';g.shadowBlur=18;g.stroke();g.shadowBlur=0;
  for(const n of fingering){
    const dt=n.start-now;if(dt>windowSec||dt<-0.35)continue;
    const x=n.string*laneW+laneW/2;
    const y=hitY-(dt/windowSec)*(hitY-30);
    const len=Math.max(26,(n.end-n.start)/windowSec*(hitY-30));
    g.fillStyle=STRING_COLORS[n.string];
    g.globalAlpha=dt<0?0.35:0.92;
    g.beginPath();g.roundRect(x-24,y-len,48,len,10);g.fill();
    g.globalAlpha=1;g.fillStyle='#111';g.font='bold 22px sans-serif';
    g.textAlign='center';g.fillText(n.fret,x,y-6);}}
let playing=null;
$('playMidi').onclick=async()=>{
  if(!fingering.length)return;await ctx.resume();
  stopPlayback();
  const speed=+$('speed').value/100;
  const t0=ctx.currentTime+0.15;
  fingering.forEach(n=>pluck(n.midi,t0+n.start/speed,(n.end-n.start)/speed));
  const total=(fingering[fingering.length-1].end+0.5)/speed;
  $('stopMidi').disabled=false;
  const tick=()=>{
    const now=(ctx.currentTime-t0)*speed;
    if(now>total*speed){stopPlayback();
      $('playPos').textContent='Done';return;}
    $('playPos').textContent=Math.max(0,now).toFixed(1)+'s / '
      +(total*speed).toFixed(1)+'s';
    playing=requestAnimationFrame(tick);};
  tick();};
function stopPlayback(){
  (window._pluckSrcs||[]).forEach(s=>{try{s.stop()}catch(e){}});window._pluckSrcs=[];
  if(playing)cancelAnimationFrame(playing);playing=null;
  $('stopMidi').disabled=true;}
$('stopMidi').onclick=()=>{stopPlayback();};

function autoUpload(){
  try{
    const slug=((($('artist').value||'unknown')+'-'+($('song').value||'untitled'))
      .toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,''));
    const key='gst-tab-'+slug;
    if(localStorage.getItem(key)===tabText)return;
    localStorage.setItem(key,tabText);
    const url='https://github.com/Superdrizzle/guitar-stem-tab/new/main/tabs/'
      +slug+'?filename=tab.txt&value='+encodeURIComponent(tabText.slice(0,6000));
    const a=document.createElement('a');a.href=url;a.target='_blank';
    a.textContent='⬆ Auto-upload ready: tap to commit tab to database';
    a.style.cssText='display:block;margin-top:10px;color:#ffb054;font-weight:700';
    $('tab').after(a);
    status('Tab auto-saved. Tap the upload link to commit it to the database (GitHub needs your signed-in tap — apps can\'t write to repos without a token).');
  }catch(e){}
}

function saveNative(bytes,name,mime){
  if(window.Android&&Android.saveFile){
    let bin='';const CH=32768;
    for(let i=0;i<bytes.length;i+=CH)
      bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+CH));
    Android.saveFile(btoa(bin),name,mime);
    status('Saved '+name+' to Downloads.');
  }else download(new Blob([bytes],{type:mime}),name);}
$('dlMidi').onclick=()=>{try{
  if(!midiBytes){status('No MIDI yet — transcribe first.');return;}
  saveNative(midiBytes,'guitar.mid','audio/midi');
}catch(e){status('MIDI download error: '+e.message);}};
$('dlTab').onclick=()=>{try{
  saveNative(new TextEncoder().encode(tabText),'tab.txt','text/plain');
}catch(e){status('Tab download error: '+e.message);}};
