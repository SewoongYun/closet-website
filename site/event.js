// 행사 기능: 포토부스(네컷 + 트리)와 눈밭 방명록
// 서버 주소는 config.js의 eventUrl (guestbook/Code.gs, 방명록과 같은 Apps Script). 비어 있으면 "미리보기"로 이 기기에만 저장한다.
(function(){
const CFG=window.CLOSET_CONFIG||{};
const EVENT_URL=CFG.eventUrl||'';
const GB_URL=CFG.guestbookUrl||'';
const PREVIEW=!EVENT_URL;
const $=s=>document.querySelector(s);
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)').matches;
const store={
  get(k,d){try{const v=JSON.parse(localStorage.getItem(k));return v==null?d:v}catch(e){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v));return true}catch(e){return false}}
};
const loadImg=src=>new Promise((ok,no)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=no;i.src=src});
const fontsReady=Promise.race([document.fonts?document.fonts.load('20px Galmuri11'):Promise.resolve(),wait(2500)]).catch(()=>{});
const two=n=>String(n).padStart(2,'0');
function today(){const d=new Date();return`${d.getFullYear()}.${two(d.getMonth()+1)}.${two(d.getDate())}`}
function shortDate(iso){const d=new Date(iso);return isNaN(d)?'':`${two(d.getMonth()+1)}.${two(d.getDate())}`}
async function postEvent(body){
  // text/plain으로 보내야 브라우저의 사전 요청 없이 Apps Script에 전달된다
  const res=await fetch(EVENT_URL,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)});
  return res.json();
}
document.querySelectorAll('[data-preview-note]').forEach(p=>{
  p.hidden=!PREVIEW;
  p.textContent='미리보기 모드 · 아직 서버(config.js의 eventUrl)가 연결되지 않아, 사진과 흔적이 이 기기에만 저장돼요.';
});

// ---------- 창(dialog) 열고 닫기: 휴대폰 뒤로 가기를 누르면 창만 닫힌다 ----------
const openModals=new Set();
function openModal(d){
  if(d.open)return;
  d.dataset.y=String(window.scrollY);
  history.pushState({modal:d.id},'');
  d.showModal();openModals.add(d);document.body.classList.add('modal-open');
}
function closeModal(d){
  if(d.open)d.close();
  if(!openModals.has(d))return;
  openModals.delete(d);
  if(!openModals.size)document.body.classList.remove('modal-open');
  window.scrollTo(0,Number(d.dataset.y)||0);
  if(history.state&&history.state.modal===d.id)history.back();
  d.dispatchEvent(new Event('closed'));
}
document.querySelectorAll('.win-dialog').forEach(d=>{
  d.querySelector('[data-close]').addEventListener('click',()=>closeModal(d));
  d.addEventListener('close',()=>closeModal(d));
  if(d.classList.contains('note'))d.addEventListener('click',e=>{
    if(e.target!==d)return;const r=d.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeModal(d);
  });
});
window.addEventListener('popstate',()=>openModals.forEach(d=>{if(!(history.state&&history.state.modal===d.id))closeModal(d)}));

// ---------- 픽셀 눈 ----------
function noiseTile(colors,cells,px){
  const c=document.createElement('canvas');c.width=c.height=cells*px;
  const x=c.getContext('2d');let seed=11;
  const rnd=()=>(seed=(seed*16807)%2147483647)/2147483647;
  for(let i=0;i<cells;i++)for(let j=0;j<cells;j++){
    const r=rnd();x.fillStyle=colors[r<.46?0:r<.7?1:r<.86?2:r<.95?3:4];x.fillRect(i*px,j*px,px,px);
  }
  return c;
}
// 내리는 눈 (화면에 보일 때만 움직인다)
function snowfall(cv){
  if(reduceMotion)return;
  const ctx=cv.getContext('2d');let flakes=[],w=0,h=0;
  function resize(){
    w=cv.clientWidth;h=cv.clientHeight;const dpr=Math.min(window.devicePixelRatio||1,2);
    cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
    flakes=Array.from({length:Math.round(w*h/7000)},()=>({x:Math.random()*w,y:Math.random()*h,s:[2,3,3,4][Math.floor(Math.random()*4)],v:.25+Math.random()*.6,d:Math.random()*6.3}));
  }
  function tick(t){
    requestAnimationFrame(tick);
    if(!cv.offsetParent||document.hidden)return;
    if(cv.clientWidth!==w||cv.clientHeight!==h)resize();
    ctx.clearRect(0,0,w,h);ctx.fillStyle=cv.dataset.flake||'#ffffff';
    for(const f of flakes){
      f.y+=f.v;f.x+=Math.sin(t/1700+f.d)*.22;
      if(f.y>h){f.y=-4;f.x=Math.random()*w}
      ctx.fillRect(Math.round(f.x),Math.round(f.y),f.s,f.s);
    }
  }
  requestAnimationFrame(tick);
}
document.querySelectorAll('canvas.snowfall').forEach(snowfall);

// 트리 그림: 원본은 픽셀 그림을 크게 늘린 사진이라 칸 크기가 들쭉날쭉하다(우글우글).
// 원래의 픽셀 칸(가로 63 × 세로 79)마다 가운데 색을 하나 골라 깨끗한 픽셀 그림으로 다시 만들고, 흰 바탕은 투명하게 한다.
const TREE_GRID={cols:63,rows:79,px:18.8,py:18.81,ox:15,oy:10.25};
const treeImg=$('#tree-img');
const treeWrap=treeImg.parentElement;
let treeCanvas=null;
loadImg('assets/booth/tree.webp').then(img=>{
  const src=document.createElement('canvas');src.width=img.naturalWidth;src.height=img.naturalHeight;
  const sx=src.getContext('2d');sx.drawImage(img,0,0);
  const D=sx.getImageData(0,0,src.width,src.height).data,SW=src.width;
  const g=TREE_GRID,c=document.createElement('canvas');c.width=g.cols;c.height=g.rows;
  const x=c.getContext('2d'),out=x.createImageData(g.cols,g.rows);
  for(let r=0;r<g.rows;r++)for(let q=0;q<g.cols;q++){
    const cx=g.ox+(q+.5)*g.px,cy=g.oy+(r+.5)*g.py,votes={};
    for(let dy=-4;dy<=4;dy+=2)for(let dx=-4;dx<=4;dx+=2){
      const i=(Math.round(cy+dy)*SW+Math.round(cx+dx))*4,k=(D[i]>>3)+','+(D[i+1]>>3)+','+(D[i+2]>>3);
      const v=votes[k]||(votes[k]=[0,0,0,0]);v[0]++;v[1]+=D[i];v[2]+=D[i+1];v[3]+=D[i+2];
    }
    const top=Object.values(votes).sort((m,n)=>n[0]-m[0])[0];
    const R=top[1]/top[0],G=top[2]/top[0],B=top[3]/top[0],lo=Math.min(R,G,B),hi=Math.max(R,G,B),o=(r*g.cols+q)*4;
    out.data[o]=R;out.data[o+1]=G;out.data[o+2]=B;out.data[o+3]=(lo>215&&hi-lo<30)?0:255;
  }
  // 트리 아래 보라색 받침을 나무 갈색으로 (아래쪽 가장자리는 한 톤 어둡게)
  const isPurple=o=>out.data[o+3]&&out.data[o]>150&&out.data[o+2]>150&&out.data[o+1]<out.data[o]-20&&out.data[o+1]<out.data[o+2]-20;
  const base=[];
  for(let o=0;o<out.data.length;o+=4)if(isPurple(o))base.push(o);
  for(const o of base){
    const below=o+g.cols*4,edge=below>=out.data.length||!out.data[below+3];
    const[R,G,B]=edge?[107,66,38]:[138,90,52];
    out.data[o]=R;out.data[o+1]=G;out.data[o+2]=B;
  }
  x.putImageData(out,0,0);treeCanvas=c;
  treeImg.src=c.toDataURL('image/png');
  fitTree();requestMapDraw();
}).catch(()=>{}).finally(()=>treeImg.classList.add('ready'));
// 화면 속 트리 너비를 칸 수(63)의 정수배로 맞춰 모든 칸이 똑같은 크기로 보이게 한다
function fitTree(){
  const room=Math.min(640,treeWrap.parentElement.clientWidth*.92);
  const unit=Math.max(1,Math.floor(room/TREE_GRID.cols));
  treeWrap.style.width=unit*TREE_GRID.cols+'px';
}
new ResizeObserver(fitTree).observe(treeWrap.parentElement);

// =====================================================================
// 포토부스: 네 컷을 찍어 프레임에 넣고, 드라이브에 올려 QR로 내려받는다
// =====================================================================
const PHOTO_KEY='closet-booth-local';
const driveThumb=(id,w)=>`https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`;
const driveDownload=id=>`https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
function serverPhoto(p){return{id:p.id,thumb:driveThumb(p.id,400),full:driveThumb(p.id,1600),download:driveDownload(p.id),frame:p.frame,at:p.at}}
let photos=[],photosLoadedAt=0,photosLoading=false;

// 트리에 사진이 걸리는 자리 (트리 그림 안의 비율 좌표, 위에서부터 채운다)
const SLOTS=(()=>{
  const s=[];let row=0;
  for(let y=.29;y<=.8;y+=.072,row++){
    const hw=(y-.17)/.65*.33,n=Math.max(1,Math.round(2*hw/.12));
    for(let i=0;i<n;i++)s.push({x:.487+(n===1?0:-hw+.05+i*(2*hw-.1)/(n-1))+(row%2?.012:-.012),y,r:((row*7+i*13)%9-4)*1.7});
  }
  return s;
})();
const ornaments=$('#tree-ornaments');
const treeCount=$('#tree-count');
const treeAll=$('#tree-all');
function treeBook(){return{title:'4-CUT',sub:'CLOSET TREE',label:'클로젯 네컷',pages:photos.map(p=>p.full),photos:[...photos]}}
function renderTree(fresh){
  ornaments.replaceChildren(...photos.slice(0,SLOTS.length).map((p,i)=>{
    const s=SLOTS[i];
    const b=document.createElement('button');b.type='button';b.className='ornament';
    if(fresh&&i===0)b.classList.add('new');
    b.style.left=(s.x*100)+'%';b.style.top=(s.y*100)+'%';b.style.setProperty('--r',s.r+'deg');
    b.setAttribute('aria-label',`네컷 사진 ${i+1} 크게 보기`);
    const img=document.createElement('img');img.loading='lazy';img.alt='';img.src=p.thumb;
    b.append(img);
    b.addEventListener('click',()=>openBook(treeBook(),i+1));
    return b;
  }));
  treeCount.textContent=`트리에 걸린 네컷 ${photos.length}장`;
  treeAll.hidden=!photos.length;
}
treeAll.addEventListener('click',()=>openBook(treeBook(),1));
async function loadPhotos(force){
  if(photosLoading||(!force&&Date.now()-photosLoadedAt<20000))return;
  photosLoading=true;
  try{
    if(PREVIEW)photos=store.get(PHOTO_KEY,[]).map(p=>({...p,thumb:p.src,full:p.src}));
    else{
      const data=await fetch(EVENT_URL+'?type=photos').then(r=>r.json());
      if(!data.ok)throw new Error(data.error);
      photos=data.photos.map(serverPhoto);
    }
    photosLoadedAt=Date.now();renderTree(false);
  }catch(err){
    treeCount.textContent='사진을 불러오지 못했어요. 잠시 후 다시 들어와 주세요.';
  }finally{photosLoading=false}
}

// ---------- 트리 사진 삭제: 크게 연 사진에서 "이 사진 삭제" → 한 번 더 확인 ----------
const readerBox=$('#reader'),delTools=$('#reader-tools'),delBtn=$('#photo-delete'),delPanel=$('#photo-delete-panel'),delStatus=$('#photo-delete-status'),delCancel=$('#photo-delete-cancel'),delOk=$('#photo-delete-ok');
let delPhoto=null,delPage=1,delBusy=false;
function closeDelPanel(){delPanel.hidden=true;delStatus.textContent=''}
document.addEventListener('reader:page',e=>{
  const {book,page}=e.detail;
  delPhoto=book.photos?book.photos[page-1]:null;delPage=page;
  delTools.hidden=!delPhoto;readerBox.classList.toggle('has-tools',Boolean(delPhoto));
  closeDelPanel();
});
readerBox.addEventListener('close',closeDelPanel);
delBtn.addEventListener('click',()=>{
  if(!delPhoto)return;
  delStatus.textContent='';delPanel.hidden=false;delOk.focus();
});
delCancel.addEventListener('click',()=>{closeDelPanel();delBtn.focus()});
delPanel.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return;                            // Esc는 뷰어 대신 확인 창만 닫는다
  e.preventDefault();e.stopPropagation();if(!delBusy){closeDelPanel();delBtn.focus()}
});
delPanel.addEventListener('submit',async e=>{
  e.preventDefault();
  if(delBusy||!delPhoto)return;
  const target=delPhoto;
  delBusy=true;delOk.disabled=delCancel.disabled=true;delStatus.textContent='삭제하는 중이에요…';
  try{
    if(PREVIEW)store.set(PHOTO_KEY,store.get(PHOTO_KEY,[]).filter(p=>p.at!==target.at));
    else{
      const data=await postEvent({type:'photoDelete',id:target.id,website:''});
      if(!data.ok){
        if(delPhoto===target)delStatus.textContent=data.error||'삭제하지 못했어요. 다시 시도해 주세요.';
        return;
      }
    }
    photos=photos.filter(p=>PREVIEW?p.at!==target.at:p.id!==target.id);photosLoadedAt=Date.now();renderTree(false);
    // 지우는 동안 뷰어를 닫거나 다른 사진으로 넘겼으면 그 화면을 건드리지 않는다
    if(readerBox.open&&delPhoto===target){if(photos.length)openBook(treeBook(),Math.min(delPage,photos.length));else closeReader()}
  }catch(err){
    if(delPhoto===target)delStatus.textContent='삭제하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  }finally{delBusy=false;delOk.disabled=delCancel.disabled=false}
});

// ---------- 네컷 프레임 그리기 (1000 × 1500, 2 × 2) ----------
const W=1000,H=1500,PW=438,PH=584;
const CUTS=[[50,170],[512,170],[50,778],[512,778]];
const C={paper:'#f4f1eb',ink:'#211f1e',wine:'#651124',line:'#c9c3bb',shade:'#ded6c9'};
let texture=null;
const textureReady=loadImg('assets/show2026/texture.jpg').then(i=>{texture=i}).catch(()=>{});
const PIXEL_FLAKE=['...#...','.#.#.#.','..###..','#######','..###..','.#.#.#.','...#...'];
function pixelFlake(x,cx,cy,u,color){
  x.fillStyle=color;
  PIXEL_FLAKE.forEach((row,j)=>[...row].forEach((ch,i)=>{if(ch==='#')x.fillRect(Math.round(cx+(i-3.5)*u),Math.round(cy+(j-3.5)*u),u,u)}));
}
// 비스듬히 붙인 테이프 라벨
function tape(x,cx,cy,rot,text,font,fill,color,pad=22,h=46,spacing='0px'){
  x.save();x.translate(cx,cy);x.rotate(rot);x.font=font;x.letterSpacing=spacing;
  const w=x.measureText(text).width+pad*2;
  x.fillStyle=fill;x.beginPath();x.moveTo(-w/2,-h/2+3);x.lineTo(w/2,-h/2);x.lineTo(w/2-4,h/2);x.lineTo(-w/2+3,h/2-2);x.closePath();x.fill();
  x.fillStyle=color;x.textAlign='center';x.textBaseline='middle';x.fillText(text,0,2);
  x.restore();x.letterSpacing='0px';
}
// 사이트의 ✳ 모양 (여덟 갈래 별)
function asterisk(x,cx,cy,r,w,color){x.save();x.strokeStyle=color;x.lineWidth=w;x.lineCap='round';x.beginPath();for(let i=0;i<4;i++){const a=i*Math.PI/4;x.moveTo(cx-Math.cos(a)*r,cy-Math.sin(a)*r);x.lineTo(cx+Math.cos(a)*r,cy+Math.sin(a)*r)}x.stroke();x.restore()}
function seeded(n){let s=n;return()=>(s=(s*16807)%2147483647)/2147483647}
function drawCloset(x,shots,date){
  x.fillStyle=C.paper;x.fillRect(0,0,W,H);
  // 머리: 사이트 로고 그대로
  x.fillStyle=C.wine;x.textBaseline='alphabetic';x.textAlign='left';
  x.font='900 128px Arial, sans-serif';x.letterSpacing='-9px';x.fillText('CLOSET',38,146);
  const lw=x.measureText('CLOSET').width;x.letterSpacing='0px';
  x.font='bold 24px Arial, sans-serif';x.fillText('®',38+lw+4,64);
  x.textAlign='right';x.fillStyle=C.ink;x.font='15px Arial, sans-serif';x.letterSpacing='1.5px';
  x.fillText('SONGWOO HIGH SCHOOL',952,74);x.fillText('FASHION CLUB / 2026',952,98);
  x.fillStyle=C.wine;x.font='bold 15px Arial, sans-serif';x.fillText('OUR STYLE. OUR STORY.',952,142);
  x.letterSpacing='0px';x.textAlign='left';
  // 사진: 표지처럼 뒤에 옅은 그림자 판
  CUTS.forEach(([cx,cy],i)=>{
    x.fillStyle=C.shade;x.fillRect(cx+12,cy+14,PW,PH);
    if(shots[i])x.drawImage(shots[i],cx,cy,PW,PH);
  });
  // 스티커
  tape(x,246,768,-.06,'옷장을 열면, 우리의 세계가 시작된다.','bold 20px "Noto Sans KR", sans-serif',C.wine,C.paper,24,46,'1px');
  asterisk(x,914,204,44,9,C.wine);
  x.textAlign='left';x.textBaseline='alphabetic';
  // 둥근 배지
  x.save();x.translate(872,1300);x.rotate(.18);
  x.fillStyle=C.paper;x.strokeStyle=C.wine;x.lineWidth=3;x.beginPath();x.arc(0,0,64,0,Math.PI*2);x.fill();x.stroke();
  x.beginPath();x.arc(0,0,55,0,Math.PI*2);x.lineWidth=1;x.stroke();
  x.fillStyle=C.wine;x.textAlign='center';x.font='16px Galmuri11, monospace';x.fillText('CLOSET',0,-12);
  x.font='900 30px Arial, sans-serif';x.fillText('4-CUT',0,22);x.restore();
  // 용수철 낙서
  x.strokeStyle=C.wine;x.lineWidth=4;x.lineCap='round';x.beginPath();
  for(let a=0;a<=6*Math.PI;a+=.15){const px=58+26*Math.cos(a),py=812+a*7+12*Math.sin(a);a?x.lineTo(px,py):x.moveTo(px,py)}
  x.stroke();
  // 픽셀 눈송이
  pixelFlake(x,672,70,5,C.wine);pixelFlake(x,700,128,4,C.line);pixelFlake(x,500,760,5,C.ink);
  pixelFlake(x,968,1000,4,C.wine);pixelFlake(x,30,420,4,C.line);pixelFlake(x,640,1392,5,C.wine);
  // 날짜 테이프, 아래 띠
  tape(x,300,1362,.035,date,'26px Galmuri11, monospace',C.ink,C.paper,22,48);
  x.fillStyle=C.wine;x.fillRect(0,1424,W,76);
  x.fillStyle=C.paper;x.font='bold 30px Arial, sans-serif';x.letterSpacing='-1px';x.textBaseline='middle';
  x.fillText('STYLE IS A PERSONAL STORY.  ✳  CLOSET 4-CUT  ✳  STYLE IS A PERSONAL STORY.',24,1464);
  x.letterSpacing='0px';x.textBaseline='alphabetic';
}
function drawCleft(x,shots,date){
  x.fillStyle='#141312';x.fillRect(0,0,W,H);
  if(texture){const s=Math.max(W/texture.width,H/texture.height);x.drawImage(texture,(W-texture.width*s)/2,(H-texture.height*s)/2,texture.width*s,texture.height*s)}
  x.fillStyle='rgba(11,10,10,.8)';x.fillRect(0,0,W,H);
  // 밤 눈
  const rnd=seeded(29);
  for(let i=0;i<170;i++){x.globalAlpha=.2+rnd()*.6;x.fillStyle='#f4f1eb';const s=2+Math.floor(rnd()*4);x.fillRect(Math.floor(rnd()*W),Math.floor(rnd()*H),s,s)}
  x.globalAlpha=1;
  x.fillStyle='#8f8a84';x.font='18px Galmuri11, monospace';x.textAlign='left';x.fillText('CLOSET · 2026 FASHION SHOW',50,58);
  x.textAlign='right';x.font='bold 22px Arial, sans-serif';x.letterSpacing='2px';x.fillText('VER.2026',950,58);x.letterSpacing='0px';x.textAlign='left';
  // 제목: 가운데가 갈라져 어긋난 글자
  let size=96;x.font=`800 ${size}px "Noto Sans KR", "Arial Black", Arial, sans-serif`;
  const tw=x.measureText('CLEFT GARMENTS').width;if(tw>900){size=Math.floor(size*900/tw);x.font=`800 ${size}px "Noto Sans KR", "Arial Black", Arial, sans-serif`}
  x.fillStyle='#d9d5cf';
  x.save();x.beginPath();x.rect(0,0,W,116);x.clip();x.fillText('CLEFT GARMENTS',50,146);x.restore();
  x.save();x.beginPath();x.rect(0,119,W,60);x.clip();x.fillText('CLEFT GARMENTS',60,146);x.restore();
  // 흑백 사진 + 검은 테두리
  CUTS.forEach(([cx,cy],i)=>{
    if(shots[i]){x.filter='grayscale(1) contrast(1.1)';x.drawImage(shots[i],cx,cy,PW,PH);x.filter='none'}
    else{x.fillStyle='#3a3836';x.fillRect(cx,cy,PW,PH)}
    x.strokeStyle='#050505';x.lineWidth=8;x.strokeRect(cx,cy,PW,PH);
  });
  // 사이트의 검은 테이프 조각
  [[281,176,-.05,200],[840,784,.07,170],[176,1368,.04,150]].forEach(([cx,cy,r,w])=>{
    x.save();x.translate(cx,cy);x.rotate(r);x.fillStyle='rgba(29,28,27,.96)';
    x.beginPath();x.moveTo(-w/2,-18);x.lineTo(w/2,-23);x.lineTo(w/2-6,21);x.lineTo(-w/2+4,23);x.closePath();x.fill();x.restore();
  });
  // 갈라진 틈
  const crack=[[452,606],[479,664],[465,700],[498,742],[487,772],[522,806],[509,842],[548,902]];
  x.lineJoin='miter';x.lineCap='butt';
  x.strokeStyle='#050505';x.lineWidth=7;x.beginPath();crack.forEach(([a,b],i)=>i?x.lineTo(a+2,b+2):x.moveTo(a+2,b+2));x.stroke();
  x.strokeStyle='#cfcac3';x.lineWidth=3;x.beginPath();crack.forEach(([a,b],i)=>i?x.lineTo(a,b):x.moveTo(a,b));x.stroke();
  tape(x,770,768,-.05,'2026 FASHION SHOW','bold 19px Arial, sans-serif',C.wine,C.paper,22,44,'2px');
  pixelFlake(x,940,1330,5,'#f4f1eb');pixelFlake(x,610,1468,4,'#8f8a84');
  // 아래: 컨셉 문장과 날짜
  x.fillStyle='#6d6862';x.fillRect(50,1394,900,2);
  x.fillStyle='#bdb6ad';x.font='16px "Noto Sans KR", sans-serif';x.fillText('어쩌면 우리가 아름답다고 생각하는 것은 정확히 맞물린 것만이 아닐지도 모른다.',50,1434);
  x.fillStyle='#cfcac3';x.font='900 30px Arial, sans-serif';x.letterSpacing='-1px';x.fillText('CLOSET®',50,1478);x.letterSpacing='0px';
  x.fillStyle='#8f8a84';x.font='20px Galmuri11, monospace';x.textAlign='right';x.fillText(date,950,1476);x.textAlign='left';
}
async function drawCard(kind,shots){
  await fontsReady;if(kind==='cleft')await textureReady;
  const c=document.createElement('canvas');c.width=W;c.height=H;
  const x=c.getContext('2d');
  (kind==='cleft'?drawCleft:drawCloset)(x,shots,today());
  return c;
}
function dummyShot(tone){
  const c=document.createElement('canvas');c.width=600;c.height=800;const x=c.getContext('2d');
  x.fillStyle=tone;x.fillRect(0,0,600,800);x.fillStyle='rgba(255,255,255,.3)';
  x.beginPath();x.arc(300,330,118,0,Math.PI*2);x.fill();
  x.beginPath();x.ellipse(300,800,230,250,0,Math.PI,0);x.fill();
  return c;
}

// ---------- 포토부스 창 ----------
const booth=$('#booth');
const video=$('#booth-video');
const countEl=$('#booth-count'),viewEl=$('#booth-view');
const flashEl=$('#booth-flash');
const camMsg=$('#booth-camera-msg');
const fileLabel=$('#booth-file-label');
const fileInput=$('#booth-file');
const shootBtn=$('#booth-shoot');
const thumbs=[...document.querySelectorAll('#booth-thumbs li')];
const stripImg=$('#booth-strip');
const saveLink=$('#booth-save');
const uploadBtn=$('#booth-upload');
const retakeBtn=$('#booth-retake');
const nextBtn=$('#booth-next');
const qrBox=$('#booth-qr-box');
const qrCanvas=$('#booth-qr');
const dlLink=$('#booth-dl');
const boothStatus=$('#booth-status');
const resultTitle=$('#booth-result-title');
let frame='closet',stream=null,shots=[],shooting=false,card=null,cardUrl='',thumbsMade=false;
function boothStep(name){
  booth.querySelectorAll('.booth-step').forEach(s=>{s.hidden=s.dataset.step!==name});
  booth.querySelector('.win-body').scrollTop=0;
}
function boothSay(text,isError){boothStatus.textContent=text;boothStatus.classList.toggle('error',Boolean(isError))}
async function makeFrameThumbs(){
  if(thumbsMade)return;thumbsMade=true;
  for(const b of booth.querySelectorAll('[data-frame]')){
    const kind=b.dataset.frame;
    const c=await drawCard(kind,[0,1,2,3].map(i=>dummyShot(kind==='cleft'?['#5d5a56','#4c4946','#56524e','#45423f'][i]:['#bdb2a3','#a99d8d','#b5a999','#c4baac'][i])));
    const s=document.createElement('canvas');s.width=300;s.height=450;s.getContext('2d').drawImage(c,0,0,300,450);
    b.querySelector('img').src=s.toDataURL('image/jpeg',.85);
  }
}
document.querySelectorAll('[data-booth-open]').forEach(b=>b.addEventListener('click',()=>{
  openModal(booth);boothStep('frame');makeFrameThumbs();
}));
// 안내문 QR(…/?shoot#booth)로 들어오면 포토부스 프레임 고르기를 바로 연다. ?shoot는 지워서 새로고침해도 다시 열리지 않게.
if(new URLSearchParams(location.search).has('shoot')){
  history.replaceState(null,'',location.pathname+'#booth');
  if(location.hash!=='#booth')location.hash='#booth';
  requestAnimationFrame(()=>{openModal(booth);boothStep('frame');makeFrameThumbs()});
}
booth.querySelectorAll('[data-frame]').forEach(b=>b.addEventListener('click',()=>{
  frame=b.dataset.frame;booth.dataset.frame=frame;
  shots=[];renderThumbs();boothStep('shoot');startCamera();
}));
booth.querySelector('[data-go="frame"]').addEventListener('click',()=>{if(!shooting)boothStep('frame')});
async function startCamera(){
  if(stream)return;
  try{
    if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia)throw new Error('no camera');
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1920},height:{ideal:1440},frameRate:{ideal:30,min:15}},audio:false});
    if(!booth.open){stopCamera();return}
    video.srcObject=stream;camMsg.hidden=true;fileLabel.hidden=true;shootBtn.disabled=false;
  }catch(err){
    camMsg.textContent='카메라를 켤 수 없어요. 브라우저에서 카메라 권한을 허용하거나, 사진 파일에서 골라 주세요. (카카오톡 안에서 열었다면 다른 브라우저로 열어 보세요.)';
    camMsg.hidden=false;fileLabel.hidden=false;shootBtn.disabled=true;
  }
}
function stopCamera(){if(stream)stream.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null}
booth.addEventListener('closed',()=>{shooting=false;stopCamera();countEl.textContent='';viewEl.classList.remove('freeze')});
function renderThumbs(){
  thumbs.forEach((li,i)=>{
    li.replaceChildren();li.classList.toggle('done',Boolean(shots[i]));
    if(shots[i]){const img=document.createElement('img');img.alt=`${i+1}번째 컷`;img.src=shots[i].toDataURL('image/jpeg',.6);li.append(img)}
    else li.textContent=String(i+1);
  });
}
// 흔들림 줄이기: 셔터 순간 앞뒤 0.45초 동안 화면을 여러 장 받아, 가장 또렷한 한 장을 고른다
const nextFrame=()=>new Promise(r=>{let done=false;const go=()=>{if(!done){done=true;r()}};if(video.requestVideoFrameCallback)video.requestVideoFrameCallback(go);setTimeout(go,45)});
function sharpness(c){                                   // 작게 줄인 흑백 그림에서 경계가 얼마나 선명한지 (라플라시안 분산)
  const W=120,H=160,s=document.createElement('canvas');s.width=W;s.height=H;
  const sx=s.getContext('2d',{willReadFrequently:true});sx.drawImage(c,0,0,W,H);
  const d=sx.getImageData(0,0,W,H).data,g=new Float32Array(W*H);
  for(let i=0;i<W*H;i++)g[i]=d[i*4]*.299+d[i*4+1]*.587+d[i*4+2]*.114;
  let sum=0,sq=0,n=0;
  for(let y=1;y<H-1;y++)for(let x=1;x<W-1;x++){const i=y*W+x,l=4*g[i]-g[i-1]-g[i+1]-g[i-W]-g[i+W];sum+=l;sq+=l*l;n++}
  return sq/n-(sum/n)**2;
}
async function grabBest(){
  const t0=performance.now();let best=null,bestS=-1;
  for(let k=0;k<10&&performance.now()-t0<450;k++){
    await nextFrame();
    const c=grabRaw(),s=sharpness(c);
    if(s>bestS){bestS=s;best=c}
  }
  return soften(best||grabRaw());
}
function grab(){return soften(grabRaw())}
// 화면 그대로(거울처럼) 3:4로 잘라 한 컷을 만든다
function grabRaw(){
  const c=document.createElement('canvas');c.width=600;c.height=800;const x=c.getContext('2d');
  const vw=video.videoWidth,vh=video.videoHeight,want=3/4;
  let sw=vw,sh=vh;if(vw/vh>want)sw=vh*want;else sh=vw/want;
  x.translate(600,0);x.scale(-1,1);
  x.drawImage(video,(vw-sw)/2,(vh-sh)/2,sw,sh,0,0,600,800);
  return c;
}
function coverShot(img){
  const c=document.createElement('canvas');c.width=600;c.height=800;const x=c.getContext('2d');
  const s=Math.max(600/img.width,800/img.height);
  x.drawImage(img,(600-img.width*s)/2,(800-img.height*s)/2,img.width*s,img.height*s);
  return soften(c);
}
// 뽀샤시 보정: 밝고 따뜻한 톤 → 피부만 매끈하게(경계는 그대로) → 눈·머리카락·옷은 또렷하게 → 은은한 광
// (ctx.filter를 못 쓰는 기기도 있어서 줄였다 늘리는 흐림과 픽셀 계산만 쓴다)
function blurred(src,scale){
  const w=Math.round(src.width*scale),h=Math.round(src.height*scale);
  const s=document.createElement('canvas');s.width=w;s.height=h;
  const sx=s.getContext('2d');sx.imageSmoothingQuality='high';sx.drawImage(src,0,0,w,h);
  const b=document.createElement('canvas');b.width=src.width;b.height=src.height;
  const bx=b.getContext('2d');bx.imageSmoothingQuality='high';bx.drawImage(s,0,0,src.width,src.height);
  return b;
}
const SOFT_CURVE=(()=>{const t=new Uint8ClampedArray(256);for(let v=0;v<256;v++)t[v]=255*(.05+.95*Math.pow(v/255,.78));return t})();
// 네모 칸 평균(적분 영상) — 칸이 커도 빠르다
function boxMean(src,W,H,r){
  const I=new Float64Array((W+1)*(H+1)),out=new Float32Array(W*H);
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){row+=src[y*W+x];I[(y+1)*(W+1)+x+1]=I[y*(W+1)+x+1]+row}}
  for(let y=0;y<H;y++){const y0=Math.max(0,y-r),y1=Math.min(H,y+r+1);
    for(let x=0;x<W;x++){const x0=Math.max(0,x-r),x1=Math.min(W,x+r+1);
      out[y*W+x]=(I[y1*(W+1)+x1]-I[y0*(W+1)+x1]-I[y1*(W+1)+x0]+I[y0*(W+1)+x0])/((y1-y0)*(x1-x0))}}
  return out;
}
// 가이드 필터: 평평한 곳(피부)은 고르게, 경계(눈썹·입술·윤곽)는 그대로 둔다
function guided(ch,W,H,r,eps){
  const N=W*H,sq=new Float32Array(N);for(let i=0;i<N;i++)sq[i]=ch[i]*ch[i];
  const m=boxMean(ch,W,H,r),m2=boxMean(sq,W,H,r),A=new Float32Array(N),B=new Float32Array(N);
  for(let i=0;i<N;i++){const v=m2[i]-m[i]*m[i],a=v/(v+eps);A[i]=a;B[i]=m[i]-a*m[i]}
  const mA=boxMean(A,W,H,r),mB=boxMean(B,W,H,r),q=new Float32Array(N);
  for(let i=0;i<N;i++)q[i]=mA[i]*ch[i]+mB[i];
  return q;
}
const BEAUTY={smooth:1,r:9,eps:26*26,lift:9,sharp:.75,glow:.17};
function soften(c){
  const x=c.getContext('2d',{willReadFrequently:true}),W=c.width,H=c.height,N=W*H;
  const d=x.getImageData(0,0,W,H),p=d.data;
  // 1) 밝고 따뜻한 톤 (색만 바꾼다)
  for(let i=0;i<p.length;i+=4){p[i]=SOFT_CURVE[p[i]]*1.02+3;p[i+1]=SOFT_CURVE[p[i+1]]+1;p[i+2]=SOFT_CURVE[p[i+2]]*.98}
  // 2) 피부 찾기: 살구빛(YCbCr) 범위를 부드러운 경계로 → 칸 평균으로 가장자리를 녹인다
  const skin=new Float32Array(N),Yc=new Float32Array(N);
  const ramp=(v,a,b)=>v<=a?0:v>=b?1:(v-a)/(b-a);
  for(let i=0,j=0;j<N;i+=4,j++){
    const r=p[i],g=p[i+1],b=p[i+2],y=.299*r+.587*g+.114*b;Yc[j]=y;
    const cb=128-.1687*r-.3313*g+.5*b,cr=128+.5*r-.4187*g-.0813*b;
    skin[j]=ramp(cr,132,142)*(1-ramp(cr,170,180))*ramp(cb,72,82)*(1-ramp(cb,122,132))*ramp(y,45,75);
  }
  const mask=boxMean(skin,W,H,6);
  // 3) 피부만 매끈하게 — 경계 보존 필터라 눈·입술 윤곽은 흐려지지 않는다 (밝기에만 걸어 빠르게)
  const sY=guided(Yc,W,H,BEAUTY.r,BEAUTY.eps);
  for(let i=0,j=0;j<N;i+=4,j++){
    const k=mask[j]*BEAUTY.smooth;
    if(k>0){const dY=(sY[j]-Yc[j])*k,L=BEAUTY.lift*k;p[i]+=dY+L*1.1;p[i+1]+=dY+L*.8;p[i+2]+=dY+L*.9}   // 피부를 한 톤 밝게 + 살짝 화사한 혈색
  }
  x.putImageData(d,0,0);
  // 4) 또렷하게(언샤프 마스크): 피부 밖(눈·머리카락·옷)은 세게, 피부는 약하게
  const bl=blurred(c,.5).getContext('2d').getImageData(0,0,W,H).data;
  for(let i=0,j=0;j<N;i+=4,j++){const amt=BEAUTY.sharp*(1-.75*mask[j]);for(let k=0;k<3;k++){const v=p[i+k];p[i+k]=v+(v-bl[i+k])*amt}}
  x.putImageData(d,0,0);
  // 5) 은은한 빛 번짐
  x.globalCompositeOperation='screen';x.globalAlpha=BEAUTY.glow;x.drawImage(blurred(c,.08),0,0);
  x.globalCompositeOperation='source-over';x.globalAlpha=1;
  return c;
}
shootBtn.addEventListener('click',async()=>{
  if(shooting||!stream||!video.videoWidth)return;
  shooting=true;shootBtn.disabled=true;booth.classList.add('shooting');
  shots=[];renderThumbs();
  for(let i=0;i<4;i++){
    for(let n=3;n>0;n--){
      if(!shooting)return;
      if(n===1){countEl.innerHTML='1<small>✋ 멈춰요!</small>';viewEl.classList.add('freeze')}else countEl.textContent=n;   // 마지막 1초: 움직이지 않게 안내
      await wait(1000);
    }
    if(!shooting)return;
    shots.push(await grabBest());countEl.textContent='';viewEl.classList.remove('freeze');renderThumbs();
    flashEl.classList.remove('on');void flashEl.offsetWidth;flashEl.classList.add('on');
    await wait(700);
  }
  shooting=false;shootBtn.disabled=false;booth.classList.remove('shooting');
  showResult();
});
fileInput.addEventListener('change',async()=>{
  const files=[...fileInput.files].slice(0,4);fileInput.value='';
  if(!files.length)return;
  const imgs=await Promise.all(files.map(f=>loadImg(URL.createObjectURL(f)).catch(()=>null)));
  const ok=imgs.filter(Boolean);if(!ok.length)return;
  shots=[0,1,2,3].map(i=>coverShot(ok[i%ok.length]));renderThumbs();showResult();
});
async function showResult(){
  card=await drawCard(frame,shots);
  cardUrl=card.toDataURL('image/jpeg',.88);
  stripImg.src=cardUrl;saveLink.href=cardUrl;
  saveLink.download=`CLOSET-4cut-${today().replace(/\./g,'')}.jpg`;
  resultTitle.textContent='완성!';
  qrBox.hidden=true;uploadBtn.hidden=false;uploadBtn.disabled=false;retakeBtn.hidden=false;nextBtn.hidden=true;
  boothSay(PREVIEW?'미리보기 모드예요. 트리에 걸면 이 기기에서만 보여요.':'마음에 들면 트리에 걸고 QR 코드를 받으세요.');
  boothStep('result');
}
retakeBtn.addEventListener('click',()=>{shots=[];renderThumbs();boothStep('shoot');startCamera()});
nextBtn.addEventListener('click',()=>{shots=[];renderThumbs();boothStep('frame')});
uploadBtn.addEventListener('click',async()=>{
  uploadBtn.disabled=true;retakeBtn.hidden=true;
  try{
    if(PREVIEW){
      const small=card.toDataURL('image/jpeg',.7);
      const list=store.get(PHOTO_KEY,[]);list.unshift({src:small,frame,at:new Date().toISOString()});
      while(list.length&&!store.set(PHOTO_KEY,list))list.pop();
      photos=list.map(p=>({...p,thumb:p.src,full:p.src}));
      boothSay('미리보기 모드라 이 기기의 트리에만 걸었어요. 서버를 연결하면 여기에 QR 코드가 나와요.');
    }else{
      boothSay('트리에 거는 중이에요… (몇 초 걸려요)');
      const data=await postEvent({type:'photo',frame,image:cardUrl,website:''});
      if(!data.ok){boothSay(data.error||'올리지 못했어요. 다시 시도해 주세요.',true);uploadBtn.disabled=false;retakeBtn.hidden=false;return}
      const p=serverPhoto(data.photo);
      photos.unshift(p);photosLoadedAt=Date.now();
      await drawQR(qrCanvas,p.download);
      dlLink.href=p.download;qrBox.hidden=false;
      boothSay('');
    }
    renderTree(true);
    resultTitle.textContent='트리에 걸었어요!';
    uploadBtn.hidden=true;nextBtn.hidden=false;
  }catch(err){
    boothSay('올리지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',true);
    uploadBtn.disabled=false;retakeBtn.hidden=false;
  }
});
// QR 코드 (qrcode-generator, 필요할 때만 불러온다)
let qrLib=null;
function loadQR(){
  return qrLib||(qrLib=new Promise((ok,no)=>{
    const s=document.createElement('script');
    s.src='https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js';
    s.onload=()=>ok(window.qrcode);s.onerror=()=>{qrLib=null;no(new Error('qr'))};
    document.head.append(s);
  }));
}
async function drawQR(cv,text){
  const qrcode=await loadQR();
  const q=qrcode(0,'M');q.addData(text);q.make();
  const n=q.getModuleCount(),size=cv.width,cell=Math.floor(size/(n+6)),off=Math.floor((size-cell*n)/2);
  const x=cv.getContext('2d');x.fillStyle='#ffffff';x.fillRect(0,0,size,size);x.fillStyle=C.ink;
  for(let r=0;r<n;r++)for(let c=0;c<n;c++)if(q.isDark(r,c))x.fillRect(off+c*cell,off+r*cell,cell,cell);
}

// =====================================================================
// 눈밭 방명록: 눈 위에 그림·글씨를 남기고, 모두의 흔적을 큰 눈밭 지도에 모은다
// =====================================================================
const SNOW_KEY='closet-snow-local';
const PAL={
  day:{noise:['#ebe6de','#e5dfd5','#f0ece5','#ded7cc','#f5f2ec'],rim:'#fbf9f5',deep:'#b2a797',groove:'#d0c7ba',label:'#651124',ink:'#4b4037',shade:'#fbf9f5',flake:'#ffffff'},
  night:{noise:['#4a4743','#45423e','#4f4c48','#3f3c39','#56534f'],rim:'#77726b',deep:'#1f1d1b',groove:'#34312e',label:'#f0c4cd',ink:'#f1ece4',shade:'#1f1d1b',flake:'#f4f1eb'}
};
for(const p of Object.values(PAL))p.tile=noiseTile(p.noise,64,8);
const TOOLS=[
  {id:'finger',name:'손가락',kind:'line',w:20},
  {id:'glove',name:'장갑',kind:'line',w:46},
  {id:'stick',name:'나뭇가지',kind:'line',w:8},
  {id:'cat',name:'고양이 발',kind:'paw',size:50,gap:64},
  {id:'dog',name:'강아지 발',kind:'paw',size:76,gap:96,dog:true},
  {id:'flake',name:'눈송이',kind:'stamp',size:66},
  {id:'heart',name:'하트',kind:'stamp',size:62},
  {id:'star',name:'별',kind:'stamp',size:64}
];
const TOOL=Object.fromEntries(TOOLS.map(t=>[t.id,t]));

// ---- 눈에 눌린 자국 그리기 (그림 좌표 0~1000) ----
function strokePath(p){
  const path=new Path2D();path.moveTo(p[0],p[1]);
  if(p.length===2){path.lineTo(p[0]+.5,p[1]);return path}
  for(let i=2;i<p.length;i+=2)path.quadraticCurveTo(p[i-2],p[i-1],(p[i-2]+p[i])/2,(p[i-1]+p[i+1])/2);
  path.lineTo(p[p.length-2],p[p.length-1]);
  return path;
}
function lineImprint(ctx,pal,path,w){
  const k=w*.16;ctx.lineCap='round';ctx.lineJoin='round';
  ctx.save();ctx.translate(k*.5,k*.9);ctx.strokeStyle=pal.rim;ctx.lineWidth=w*1.18;ctx.stroke(path);ctx.restore();
  ctx.strokeStyle=pal.deep;ctx.lineWidth=w;ctx.stroke(path);
  ctx.save();ctx.translate(k*.45,k*.45);ctx.strokeStyle=pal.groove;ctx.lineWidth=w*.68;ctx.stroke(path);ctx.restore();
}
function fillImprint(ctx,pal,path,k){
  ctx.save();ctx.translate(k*.5,k*.9);ctx.fillStyle=pal.rim;ctx.fill(path);ctx.restore();
  ctx.fillStyle=pal.deep;ctx.fill(path);
  ctx.save();ctx.clip(path);ctx.translate(k,k);ctx.fillStyle=pal.groove;ctx.fill(path);ctx.restore();
}
function pawPath(s,dog){
  const p=new Path2D();
  const pads=[[0,.2,.3,.26],...(dog?[[-.36,-.12,.12,.15],[-.14,-.35,.11,.15],[.14,-.35,.11,.15],[.36,-.12,.12,.15]]:[[-.34,-.1,.1,.11],[-.13,-.3,.09,.11],[.13,-.3,.09,.11],[.34,-.1,.1,.11]])];
  for(const[x,y,rx,ry]of pads){p.moveTo((x+rx)*s,y*s);p.ellipse(x*s,y*s,rx*s,ry*s,0,0,Math.PI*2)}
  return p;
}
function pawPrints(p,t){
  const out=[];let side=1;
  const place=(x,y,a)=>{out.push([x+Math.cos(a+Math.PI/2)*side*t.size*.42,y+Math.sin(a+Math.PI/2)*side*t.size*.42,a]);side=-side};
  place(p[0],p[1],p.length>=4?Math.atan2(p[3]-p[1],p[2]-p[0]):-Math.PI/2);
  let acc=0;
  for(let i=2;i<p.length;i+=2){
    let x0=p[i-2],y0=p[i-1];const x1=p[i],y1=p[i+1];let seg=Math.hypot(x1-x0,y1-y0);if(!seg)continue;
    const a=Math.atan2(y1-y0,x1-x0);
    while(acc+seg>=t.gap){const f=(t.gap-acc)/seg;x0+=(x1-x0)*f;y0+=(y1-y0)*f;seg-=t.gap-acc;acc=0;place(x0,y0,a)}
    acc+=seg;
  }
  return out;
}
function stampPath(id,s){
  const p=new Path2D();
  if(id==='heart'){p.moveTo(0,s*.42);p.bezierCurveTo(-s*1.05,-s*.2,-s*.42,-s*.95,0,-s*.38);p.bezierCurveTo(s*.42,-s*.95,s*1.05,-s*.2,0,s*.42);return p}
  const arms=id==='flake'?6:8;
  for(let i=0;i<arms;i++){
    const a=i*Math.PI*2/arms,ca=Math.cos(a),sa=Math.sin(a);
    p.moveTo(0,0);p.lineTo(ca*s,sa*s);
    if(id==='flake'){const bx=ca*s*.58,by=sa*s*.58;for(const d of[-1,1]){const b=a+d*.7;p.moveTo(bx,by);p.lineTo(bx+Math.cos(b)*s*.32,by+Math.sin(b)*s*.32)}}
  }
  return p;
}
function renderDrawing(ctx,pal,strokes){
  for(const st of strokes){
    const t=TOOL[st.t];if(!t||!st.p||st.p.length<2)continue;
    if(t.kind==='line')lineImprint(ctx,pal,strokePath(st.p),t.w);
    else if(t.kind==='paw'){const path=pawPath(t.size,t.dog);for(const[x,y,a]of pawPrints(st.p,t)){ctx.save();ctx.translate(x,y);ctx.rotate(a+Math.PI/2);fillImprint(ctx,pal,path,t.size*.09);ctx.restore()}}
    else{ctx.save();ctx.translate(st.p[0],st.p[1]);if(st.t==='heart')fillImprint(ctx,pal,stampPath('heart',t.size),t.size*.09);else lineImprint(ctx,pal,stampPath(st.t,t.size),t.size*.15);ctx.restore()}
  }
}
// 눈에 새긴 글씨: 아래쪽에 밝은 테두리를 깔고, 글씨 자체는 진하게 칠해 멀리서도 또렷이 읽히게
function textImprint(ctx,pal,text,x,y,size){
  const k=Math.max(2,size*.07);
  ctx.fillStyle=pal.shade;ctx.fillText(text,x+k*.5,y+k);
  ctx.fillStyle=pal.ink;ctx.fillText(text,x,y);
}
function wrapText(ctx,text,maxW,maxLines){
  const lines=[];let line='';
  for(const ch of String(text).replace(/\s+/g,' ')){
    if(ctx.measureText(line+ch).width>maxW&&line){lines.push(line);line=ch.trim()?ch:'';if(lines.length===maxLines)break}
    else line+=ch;
  }
  if(lines.length<maxLines&&line)lines.push(line);
  else if(lines.length===maxLines&&(line||lines.join('').length<String(text).replace(/\s+/g,' ').length)){
    let last=lines[maxLines-1];while(last&&ctx.measureText(last+'…').width>maxW)last=last.slice(0,-1);lines[maxLines-1]=last+'…';
  }
  return lines;
}

// ---- 지도 ----
// 흔적 자리: 트리 모양(위는 좁고 아래는 넓은 세모)에 바짝 붙여, 가까운 자리부터 차례로 채운다.
// 흔적 하나가 차지하는 칸은 가로 ±260, 세로 -310~+290 (그림 + 글 + 이름).
const NOTE_W=260,NOTE_T=310,NOTE_B=290,TREE_GAP=50;
function treeHalfWidth(y){                       // 트리 그림에서 잰 높이별 반폭
  if(y<-730||y>670)return -1;
  if(y>560)return 300;                           // 받침
  return 70+(y+730)/1290*400;
}
function hitsTree(cx,cy){
  const top=Math.max(cy-NOTE_T,-730),bot=Math.min(cy+NOTE_B,740);
  if(top>bot)return false;
  const hw=Math.max(treeHalfWidth(Math.min(bot,560)),bot>560?300:0);
  const near=cx-NOTE_W>0?cx-NOTE_W:cx+NOTE_W<0?-(cx+NOTE_W):0;
  return near<hw+TREE_GAP;
}
const NOTE_SLOTS=(()=>{
  const cand=[],STEP=60,R=6000;
  for(let x=-R;x<=R;x+=STEP)for(let y=-R;y<=R;y+=STEP){
    if(hitsTree(x,y))continue;
    cand.push([x,y,Math.hypot(x,(y-40)*1.7),Math.atan2(y,x)]);   // 위아래보다 양옆을 먼저 채운다 (첫 화면에 다 보이게)
  }
  cand.sort((p,q)=>p[2]-q[2]||p[3]-q[3]);
  const placed=[],MAX=320;
  for(const c of cand){
    if(placed.length>=MAX)break;
    if(placed.every(p=>Math.abs(p[0]-c[0])>=NOTE_W*2+30||Math.abs(p[1]-c[1])>=NOTE_T+NOTE_B+30))placed.push(c);
  }
  return placed;
})();
const hash=n=>{const s=Math.sin(n*12.9898+78.233)*43758.5453;return s-Math.floor(s)};
const mapBox=$('#snow-map');
const mapCv=$('#snow-canvas');
const mapCtx=mapCv.getContext('2d');
const mapStatus=$('#snow-map-status');
const snowTotal=$('#snow-total');
const nightBtn=$('#snow-night');
const srList=$('#snow-list');
let night=store.get('closet-snow-night',false);
let notes=[],snowLoaded=false,snowLoading=false,highlight=null,highlightUntil=0;
const view={x:0,y:0,s:0};
const TREE_BOX={x:-560,y:-730,w:1120,h:1400};
function pal(){return night?PAL.night:PAL.day}
function applyNight(){
  mapBox.classList.toggle('night',night);nightBtn.setAttribute('aria-pressed',String(night));
  nightBtn.textContent=night?'DAY':'NIGHT';
  mapBox.querySelector('.snowfall').dataset.flake=pal().flake;requestMapDraw();
}
nightBtn.addEventListener('click',()=>{night=!night;store.set('closet-snow-night',night);applyNight()});
function layoutNotes(){
  notes.forEach((n,i)=>{
    const[sx,sy]=NOTE_SLOTS[i%NOTE_SLOTS.length];
    n.cx=sx+(hash(i+1)-.5)*24;n.cy=sy+(hash(i+7)-.5)*24;n.rot=(hash(i+3)-.5)*.1;
  });
}
function homeView(){
  const w=mapCv.clientWidth,h=mapCv.clientHeight;
  view.s=Math.max(w<600?.2:.14,Math.min(.6,Math.min(w/2200,h/1700)));
  view.x=w/2;view.y=h/2+20*view.s;
}
let mapRaf=0;
function requestMapDraw(){if(!mapRaf)mapRaf=requestAnimationFrame(drawMap)}
function drawNote(ctx,p,n){
  ctx.save();ctx.translate(n.cx,n.cy);ctx.rotate(n.rot);
  if(n.drawing&&n.drawing.length){
    ctx.save();ctx.translate(-200,-270);ctx.scale(.4,.4);renderDrawing(ctx,p,n.drawing);ctx.restore();
    if(n.message){
      ctx.font='bold 32px Galmuri11, monospace';ctx.textAlign='center';ctx.textBaseline='alphabetic';
      wrapText(ctx,n.message,460,2).forEach((l,i)=>textImprint(ctx,p,l,0,166+i*40,32));
    }
  }else{
    ctx.font='bold 42px Galmuri11, monospace';ctx.textAlign='center';ctx.textBaseline='alphabetic';
    const lines=wrapText(ctx,n.message,450,5);
    const top=-20-(lines.length-1)*27;
    lines.forEach((l,i)=>textImprint(ctx,p,l,0,top+i*56,42));
  }
  ctx.font='bold 26px Galmuri11, monospace';ctx.textAlign='center';ctx.fillStyle=p.label;
  ctx.fillText(`— ${n.name}${n.at?' · '+shortDate(n.at):''}`,0,250);
  ctx.restore();
}
function drawMap(){
  mapRaf=0;
  const w=mapCv.clientWidth,h=mapCv.clientHeight;if(!w||!h)return;
  const dpr=Math.min(window.devicePixelRatio||1,2);
  if(mapCv.width!==Math.round(w*dpr)||mapCv.height!==Math.round(h*dpr)){mapCv.width=Math.round(w*dpr);mapCv.height=Math.round(h*dpr)}
  if(!view.s)homeView();
  const p=pal(),ctx=mapCtx;
  ctx.setTransform(dpr*view.s,0,0,dpr*view.s,dpr*view.x,dpr*view.y);
  const x0=-view.x/view.s,y0=-view.y/view.s,x1=x0+w/view.s,y1=y0+h/view.s;
  ctx.imageSmoothingEnabled=false;
  ctx.fillStyle=ctx.createPattern(p.tile,'repeat');ctx.fillRect(x0,y0,x1-x0,y1-y0);
  if(treeCanvas)ctx.drawImage(treeCanvas,TREE_BOX.x,TREE_BOX.y,TREE_BOX.w,TREE_BOX.h);
  ctx.imageSmoothingEnabled=true;
  ctx.font='bold 26px Galmuri11, monospace';ctx.textAlign='center';ctx.fillStyle=p.label;
  ctx.fillText('CLOSET 4-CUT TREE →',0,TREE_BOX.y+TREE_BOX.h+20);
  for(const n of notes){
    if(n.cx+300<x0||n.cx-300>x1||n.cy+300<y0||n.cy-320>y1)continue;
    drawNote(ctx,p,n);
  }
  if(highlight&&Date.now()<highlightUntil){
    ctx.save();ctx.strokeStyle=p.label;ctx.lineWidth=4/view.s;ctx.setLineDash([14/view.s,10/view.s]);
    ctx.lineDashOffset=-Date.now()/40/view.s;ctx.strokeRect(highlight.cx-260,highlight.cy-300,520,580);ctx.restore();
    requestMapDraw();
  }
}
function zoomAt(px,py,f){
  const s=Math.max(.12,Math.min(1.6,view.s*f));f=s/view.s;
  view.x=px-(px-view.x)*f;view.y=py-(py-view.y)*f;view.s=s;requestMapDraw();
}
function focusNote(n){
  const w=mapCv.clientWidth,h=mapCv.clientHeight;
  view.s=Math.max(view.s,Math.min(.75,w/900));view.x=w/2-n.cx*view.s;view.y=h/2-n.cy*view.s;
  highlight=n;highlightUntil=Date.now()+5000;requestMapDraw();
}
mapBox.querySelectorAll('[data-zoom]').forEach(b=>b.addEventListener('click',()=>zoomAt(mapCv.clientWidth/2,mapCv.clientHeight/2,Number(b.dataset.zoom)>0?1.35:1/1.35)));
$('#snow-home').addEventListener('click',()=>{homeView();requestMapDraw()});
// 끌어서 움직이기, 두 손가락으로 확대, 누르면 크게 보기
const pointers=new Map();let moved=0;
const local=e=>{const r=mapCv.getBoundingClientRect();return{x:e.clientX-r.left,y:e.clientY-r.top}};
mapCv.addEventListener('pointerdown',e=>{mapCv.setPointerCapture(e.pointerId);pointers.set(e.pointerId,local(e));if(pointers.size===1)moved=0;mapBox.classList.add('dragging')});
mapCv.addEventListener('pointermove',e=>{
  if(!pointers.has(e.pointerId))return;
  const now=local(e),prev=pointers.get(e.pointerId);
  if(pointers.size===1){view.x+=now.x-prev.x;view.y+=now.y-prev.y;moved+=Math.abs(now.x-prev.x)+Math.abs(now.y-prev.y)}
  else if(pointers.size===2){
    const other=[...pointers].find(([id])=>id!==e.pointerId)[1];
    const d0=Math.hypot(prev.x-other.x,prev.y-other.y),d1=Math.hypot(now.x-other.x,now.y-other.y);
    const m0={x:(prev.x+other.x)/2,y:(prev.y+other.y)/2},m1={x:(now.x+other.x)/2,y:(now.y+other.y)/2};
    view.x+=m1.x-m0.x;view.y+=m1.y-m0.y;if(d0>0)zoomAt(m1.x,m1.y,d1/d0);moved+=20;
  }
  pointers.set(e.pointerId,now);requestMapDraw();
});
function endPointer(e,isTap){
  if(!pointers.has(e.pointerId))return;
  if(isTap&&pointers.size===1&&moved<8)tapMap(local(e));
  pointers.delete(e.pointerId);if(!pointers.size)mapBox.classList.remove('dragging');
}
mapCv.addEventListener('pointerup',e=>endPointer(e,true));
mapCv.addEventListener('pointercancel',e=>endPointer(e,false));
mapCv.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)return;e.preventDefault();const p=local(e);zoomAt(p.x,p.y,Math.exp(-e.deltaY/300))},{passive:false});
function tapMap(pt){
  const wx=(pt.x-view.x)/view.s,wy=(pt.y-view.y)/view.s;
  const hit=[...notes].reverse().find(n=>Math.abs(wx-n.cx)<250&&wy>n.cy-300&&wy<n.cy+280);
  if(hit)return openNote(hit);
  if(wx>TREE_BOX.x+200&&wx<TREE_BOX.x+TREE_BOX.w-200&&wy>TREE_BOX.y&&wy<TREE_BOX.y+TREE_BOX.h+40)location.hash='#booth';
}
new ResizeObserver(requestMapDraw).observe(mapBox);

// ---- 흔적 크게 보기 ----
const noteDlg=$('#snow-note');
const noteCv=$('#snow-note-canvas');
function openNote(n){
  const hasDrawing=Boolean(n.drawing&&n.drawing.length);
  noteCv.hidden=!hasDrawing;
  $('#snow-note-msg').textContent=n.message||'';
  $('#snow-note-msg').classList.toggle('big',!hasDrawing);
  $('#snow-note-who').textContent=`— ${n.name}${n.at?' · '+shortDate(n.at):''}${n.old?' · 예전 방명록':''}`;
  shownNote=n;closeNoteDelete();
  openModal(noteDlg);
  if(hasDrawing){
    const size=noteCv.clientWidth||320,dpr=Math.min(window.devicePixelRatio||1,2);
    noteCv.width=noteCv.height=Math.round(size*dpr);
    const ctx=noteCv.getContext('2d');ctx.setTransform(dpr*size/1000,0,0,dpr*size/1000,0,0);
    ctx.imageSmoothingEnabled=false;ctx.fillStyle=ctx.createPattern(pal().tile,'repeat');ctx.fillRect(0,0,1000,1000);ctx.imageSmoothingEnabled=true;
    renderDrawing(ctx,pal(),n.drawing);
  }
}

// ---- 흔적 삭제: 크게 연 흔적에서 "이 흔적 삭제" → 한 번 더 확인 ----
const noteDel=$('#note-delete'),noteDelPanel=$('#note-delete-panel'),noteDelStatus=$('#note-delete-status'),noteDelCancel=$('#note-delete-cancel'),noteDelOk=$('#note-delete-ok');
let shownNote=null,noteDelBusy=false;
function closeNoteDelete(){noteDelPanel.hidden=true;noteDel.hidden=false;noteDelStatus.textContent=''}
noteDel.addEventListener('click',()=>{noteDel.hidden=true;noteDelPanel.hidden=false;noteDelPanel.scrollIntoView({block:'nearest'});noteDelOk.focus()});
noteDelCancel.addEventListener('click',()=>{closeNoteDelete();noteDel.focus()});
noteDelOk.addEventListener('click',async()=>{
  if(noteDelBusy||!shownNote)return;
  const n=shownNote,same=m=>m.at===n.at&&m.name===n.name&&m.message===n.message&&Boolean(m.old)===Boolean(n.old);
  noteDelBusy=true;noteDelOk.disabled=noteDelCancel.disabled=true;noteDelStatus.textContent='삭제하는 중이에요…';
  try{
    if(PREVIEW&&!n.old)store.set(SNOW_KEY,store.get(SNOW_KEY,[]).filter(m=>!same(m)));
    else{
      const data=await postEvent({type:'snowDelete',old:Boolean(n.old),at:n.at,name:n.name,message:n.message,website:''});
      if(!data.ok){if(shownNote===n)noteDelStatus.textContent=data.error||'삭제하지 못했어요. 다시 시도해 주세요.';return}
    }
    const i=notes.findIndex(same);if(i>=0)notes.splice(i,1);
    layoutNotes();paintSnow(false);
    if(noteDlg.open&&shownNote===n)closeModal(noteDlg);
  }catch(err){
    if(shownNote===n)noteDelStatus.textContent='삭제하지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  }finally{noteDelBusy=false;noteDelOk.disabled=noteDelCancel.disabled=false}
});

// ---- 불러오기 ----
function paintSnow(failed){
  mapStatus.textContent=failed?'새 흔적을 불러오지 못했어요. 잠시 후 다시 들어와 주세요.':(notes.length?'':'아직 아무도 지나가지 않은 눈밭이에요. 첫 흔적을 남겨 주세요.');
  snowTotal.textContent=`SNOWFIELD · ${notes.length}`;
  srList.replaceChildren(...notes.map(n=>{const li=document.createElement('li');li.textContent=`${n.name}: ${n.message||'(그림)'}`;return li}));
  requestMapDraw();
}
async function loadSnow(force){
  if(snowLoading||(snowLoaded&&!force))return;
  snowLoading=true;if(!snowLoaded)mapStatus.textContent='눈밭을 불러오는 중이에요…';
  const [oldRes,newRes]=await Promise.allSettled([
    GB_URL?fetch(GB_URL).then(r=>r.json()):Promise.resolve({ok:true,notes:[]}),
    PREVIEW?Promise.resolve({ok:true,notes:store.get(SNOW_KEY,[])}):fetch(EVENT_URL+'?type=snow').then(r=>r.json())
  ]);
  const list=[];
  if(oldRes.status==='fulfilled'&&oldRes.value.ok)oldRes.value.notes.forEach(n=>list.push({name:n.name,message:n.message,at:n.at,old:true}));
  if(newRes.status==='fulfilled'&&newRes.value.ok)newRes.value.notes.forEach(n=>list.push({name:n.name,message:n.message,at:n.at,drawing:Array.isArray(n.drawing)?n.drawing:[]}));
  list.sort((a,b)=>(a.at||'').localeCompare(b.at||''));
  notes=list;layoutNotes();snowLoaded=true;snowLoading=false;
  paintSnow(newRes.status==='rejected'||!newRes.value.ok);
}
document.addEventListener('tabshown',e=>{
  if(e.detail==='booth')loadPhotos();
  if(e.detail==='guestbook'){loadSnow();requestMapDraw()}
});
applyNight();
fontsReady.then(requestMapDraw);

// ---- 눈밭에 남기기 (그림판) ----
const writer=$('#snow-writer');
const padCv=$('#snow-pad');
const padCtx=padCv.getContext('2d');
const padHint=$('#pad-hint');
const toolbar=$('#snow-toolbar');
const nameIn=$('#snow-name');
const msgIn=$('#snow-message');
const trapIn=$('#snow-website');
const sendBtn=$('#snow-send');
const statusEl=$('#snow-status');
const MAX_POINTS=3200;
let strokes=[],current=null,tool=TOOLS[0],padRaf=0;
function say(text,isError){statusEl.textContent=text;statusEl.classList.toggle('error',Boolean(isError))}
function toolPreview(t){
  const c=document.createElement('canvas');c.width=c.height=88;const x=c.getContext('2d');
  x.scale(.088,.088);x.imageSmoothingEnabled=false;x.fillStyle=x.createPattern(PAL.day.tile,'repeat');x.fillRect(0,0,1000,1000);x.imageSmoothingEnabled=true;
  const demo={line:[[180,640,320,380,500,600,680,360,820,560]],paw:[[200,820,420,560,640,340,860,160]],stamp:[[500,500]]}[t.kind];
  x.save();if(t.kind==='stamp'){x.translate(500,500);x.scale(4.5,4.5);x.translate(-500,-500)}
  renderDrawing(x,PAL.day,demo.map(p=>({t:t.id,p})));x.restore();
  c.setAttribute('aria-hidden','true');return c;
}
toolbar.replaceChildren(...TOOLS.map(t=>{
  const b=document.createElement('button');b.type='button';b.dataset.tool=t.id;b.setAttribute('aria-pressed',String(t===tool));
  const label=document.createElement('span');label.textContent=t.name;
  b.append(toolPreview(t),label);
  b.addEventListener('click',()=>{tool=t;toolbar.querySelectorAll('button').forEach(x=>x.setAttribute('aria-pressed',String(x===b)))});
  return b;
}));
function sizePad(){
  const size=padCv.clientWidth,dpr=Math.min(window.devicePixelRatio||1,2);
  if(size&&padCv.width!==Math.round(size*dpr)){padCv.width=padCv.height=Math.round(size*dpr)}
  drawPad();
}
function drawPad(){
  padRaf=0;const size=padCv.width;if(!size)return;
  padCtx.setTransform(size/1000,0,0,size/1000,0,0);
  padCtx.imageSmoothingEnabled=false;padCtx.fillStyle=padCtx.createPattern(PAL.day.tile,'repeat');padCtx.fillRect(0,0,1000,1000);padCtx.imageSmoothingEnabled=true;
  renderDrawing(padCtx,PAL.day,strokes);
  padHint.hidden=strokes.length>0;
}
const requestPad=()=>{if(!padRaf)padRaf=requestAnimationFrame(drawPad)};
const totalPoints=()=>strokes.reduce((s,st)=>s+st.p.length/2,0);
function padPoint(e){
  const r=padCv.getBoundingClientRect();
  const c=v=>Math.max(0,Math.min(1000,Math.round(v)));
  return[c((e.clientX-r.left)/r.width*1000),c((e.clientY-r.top)/r.height*1000)];
}
// ---------------------------------------------------------------------
// 눈 밟는 소리('사각사각'): 녹음 파일 없이 잡음을 잘게 잘라 만든다.
// 눈은 밟으면 작은 결정이 수십 개 연달아 눌리며 부서진다. 그래서 아주 작은 '각' 소리를 0.2초 안에 촘촘히 흩뿌리고
// (가운데가 가장 빽빽하게), 그 아래에 '사아' 하는 부드러운 마찰음과 낮게 눌리는 소리를 깐다.
const SOUND={line:{finger:{step:70,tone:1},glove:{step:92,tone:.8},stick:{step:52,tone:1.25}},
  paw:{cat:{tone:1.15,soft:.75},dog:{tone:.9,soft:1}},stamp:{tone:.95}};
let soundOn=localStorage.getItem('closet-snow-sound')!=='off',audio=null,noiseBuf=null,master=null,lastCrunch=0,walked=0;
function ensureAudio(){
  if(!soundOn)return null;
  try{
    if(!audio){
      const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return null;
      audio=new AC();
      noiseBuf=audio.createBuffer(1,audio.sampleRate,audio.sampleRate);
      const d=noiseBuf.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
      // 귀를 찌르는 아주 높은 소리만 걷어 낸다
      master=audio.createBiquadFilter();master.type='lowpass';master.frequency.value=5200;master.Q.value=.4;
      const out=audio.createGain();out.gain.value=SOUND_LEVEL;master.connect(out).connect(audio.destination);
    }
    if(audio.state==='suspended')audio.resume();
    return audio;
  }catch(err){return null}
}
const SOUND_LEVEL=1.6;   // 전체 소리 크기 (이전 소리와 비슷하게 들리도록 맞춤)
// 잡음 한 조각을 필터에 통과시켜 정해진 모양(올라갔다 내려가는)으로 소리를 낸다
function noiseHit(t,type,freq,q,peak,atk,len){
  const src=audio.createBufferSource();src.buffer=noiseBuf;
  const f=audio.createBiquadFilter();f.type=type;f.frequency.value=freq;f.Q.value=q;
  const g=audio.createGain();
  g.gain.setValueAtTime(0.0001,t);g.gain.exponentialRampToValueAtTime(peak,t+atk);g.gain.exponentialRampToValueAtTime(0.0001,t+atk+len);
  src.connect(f).connect(g).connect(master);
  src.start(t,Math.random()*(noiseBuf.duration-.4),atk+len+.03);
}
function crunch(tone=1,power=1){
  const ac=ensureAudio();if(!ac)return;
  const ms=performance.now();if(ms-lastCrunch<70)return;lastCrunch=ms;const now=ac.currentTime+.005;
  const D=.15+Math.random()*.08;                                         // 한 번 밟는 길이
  noiseHit(now,'lowpass',260*tone,.5,.2*power,.025,D*.7);                  // 낮게 눌리는 '꾹'
  noiseHit(now,'bandpass',1500*tone,.55,.07*power,.04,D);                  // '사아' 마찰음
  const n=16+Math.floor(Math.random()*10);
  for(let i=0;i<n;i++){
    const u=(Math.random()+Math.random())/2,t=now+u*D;                    // 가운데에 몰리게
    const env=Math.sin(Math.PI*u);
    noiseHit(t,'bandpass',(1300+Math.random()*2300)*tone,2+Math.random()*2.5,(.04+Math.random()*.1)*env*power+.002,.0015,.006+Math.random()*.012);
  }
}
function strokeSound(dist){
  walked+=dist;
  if(tool.kind==='paw'){if(walked>=tool.gap){walked=0;const s=SOUND.paw[tool.id];crunch(s.tone,s.soft)}return}
  const s=SOUND.line[tool.id];
  if(walked>=s.step){walked=0;crunch(s.tone*(.92+Math.random()*.16),tool.id==='stick'?.6:1)}
}
const soundBtn=document.createElement('button');soundBtn.type='button';soundBtn.id='pad-sound';
function paintSoundBtn(){soundBtn.textContent=soundOn?'♪ 소리 켜짐':'♪ 소리 꺼짐';soundBtn.setAttribute('aria-pressed',String(soundOn))}
paintSoundBtn();document.getElementById('pad-clear').after(soundBtn);
soundBtn.addEventListener('click',()=>{soundOn=!soundOn;localStorage.setItem('closet-snow-sound',soundOn?'on':'off');paintSoundBtn();if(soundOn)crunch()});

padCv.addEventListener('pointerdown',e=>{
  e.preventDefault();padCv.setPointerCapture(e.pointerId);
  if(totalPoints()>=MAX_POINTS){say('눈밭이 꽉 찼어요. 되돌리기로 조금 지워 주세요.',true);return}
  const p=padPoint(e);
  if(tool.kind==='stamp'){strokes.push({t:tool.id,p});requestPad();lastCrunch=0;crunch(SOUND.stamp.tone,1.2);return}
  current={t:tool.id,p:p.slice()};strokes.push(current);requestPad();
  walked=0;lastCrunch=0;crunch(tool.kind==='paw'?SOUND.paw[tool.id].tone:SOUND.line[tool.id].tone,.8);
});
padCv.addEventListener('pointermove',e=>{
  if(!current)return;
  const[x,y]=padPoint(e),p=current.p;
  if(Math.hypot(x-p[p.length-2],y-p[p.length-1])<8)return;
  if(totalPoints()>=MAX_POINTS){current=null;say('눈밭이 꽉 찼어요. 되돌리기로 조금 지워 주세요.',true);return}
  strokeSound(Math.hypot(x-p[p.length-2],y-p[p.length-1]));
  p.push(x,y);requestPad();
});
['pointerup','pointercancel'].forEach(t=>padCv.addEventListener(t,()=>{current=null}));
$('#pad-undo').addEventListener('click',()=>{strokes.pop();say('');requestPad()});
$('#pad-clear').addEventListener('click',()=>{strokes=[];say('');requestPad()});
msgIn.addEventListener('input',()=>{$('#snow-count').textContent=`${msgIn.value.length} / 120`});
$('#snow-open').addEventListener('click',()=>{openModal(writer);say('');requestAnimationFrame(sizePad)});
// 안내문 QR(…/?write#guestbook)로 들어오면 눈밭 그림판을 바로 연다. 주소의 ?write는 지워서 새로고침해도 다시 열리지 않게.
if(new URLSearchParams(location.search).has('write')){
  history.replaceState(null,'',location.pathname+'#guestbook');
  if(location.hash!=='#guestbook')location.hash='#guestbook';
  requestAnimationFrame(()=>{openModal(writer);say('');requestAnimationFrame(sizePad)});
}
new ResizeObserver(sizePad).observe(padCv);
const COOLDOWN=30000;
$('#snow-form').addEventListener('submit',async e=>{
  e.preventDefault();
  const name=nameIn.value.trim(),message=msgIn.value.trim();
  if(!name){say('이름 또는 닉네임을 적어 주세요.',true);nameIn.focus();return}
  if(!strokes.length&&!message){say('눈밭에 그림이나 남기고 싶은 말을 적어 주세요.',true);return}
  if(/https?:\/\/|www\./i.test(name+' '+message)){say('링크는 남길 수 없어요.',true);return}
  const waitSec=Math.ceil((store.get('closet-snow-last',0)+COOLDOWN-Date.now())/1000);
  if(waitSec>0){say(`${waitSec}초 뒤에 다시 남길 수 있어요.`,true);return}
  const drawing=strokes.map(s=>({t:s.t,p:s.p}));
  if(JSON.stringify(drawing).length>30000){say('그림이 너무 복잡해요. 조금 지워 주세요.',true);return}
  sendBtn.disabled=true;say('눈밭에 남기는 중이에요…');
  try{
    if(PREVIEW){
      const list=store.get(SNOW_KEY,[]);list.push({name,message,drawing,at:new Date().toISOString()});
      if(!store.set(SNOW_KEY,list)){say('이 기기의 저장 공간이 부족해요.',true);return}
    }else{
      const data=await postEvent({type:'snow',name,message,drawing,website:trapIn.value});
      if(!data.ok){say(data.error||'남기지 못했어요.',true);return}
      if(data.pending){store.set('closet-snow-last',Date.now());say('고마워요! 확인을 거친 뒤 눈밭에 보여요.');return}
    }
    store.set('closet-snow-last',Date.now());
    strokes=[];msgIn.value='';$('#snow-count').textContent='0 / 120';drawPad();
    closeModal(writer);
    await loadSnow(true);
    const mine=notes.filter(n=>!n.old&&n.name===name).pop();
    if(mine){mapBox.scrollIntoView({block:'center'});focusNote(mine)}
  }catch(err){
    say('보내지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.',true);
  }finally{sendBtn.disabled=false}
});
})();
