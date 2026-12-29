export function initReels(data, scope) {
  const $ = selector => document.querySelector(selector);
  const ids = scope.valid;
  const pool=new Map();
  for(const x of data.items){
   if(x.status!=='published'||x.type!=='video'||(scope.restricted&&!ids.some(id=>x.courseIds.includes(id))))continue;
   let u; try { u=new URL(x.url); } catch { continue; }
   if(u.protocol!=='https:')continue;
   const reel=/^(www\.)?instagram\.com$/.test(u.hostname)&&u.pathname.match(/^\/(?:[\w.]+\/)?reel\/([\w-]+)\/?$/);
   const short=/^(www\.|m\.)?youtube\.com$/.test(u.hostname)&&u.pathname.match(/^\/shorts\/([\w-]{11})\/?$/);
   if(reel||short)pool.set((reel?'ig':'yt')+(reel||short)[1],{...x,embed:reel?'https://www.instagram.com/reel/'+reel[1]+'/embed/':'https://www.youtube.com/embed/'+short[1]});
  }
  const dialog=$('#reels');

  const motion=$('#motion'),invite=$('#invite');
  let paused=false;
  try{paused=localStorage.getItem('reelPaused')==='1'}catch{}
  function paintMotion(){
   invite.classList.toggle('paused',paused);
   motion.title=paused?'המשך הנפשת הבאנר':'עצירת הנפשת הבאנר';
   motion.setAttribute('aria-label',motion.title);
   motion.textContent=paused?'▶':'Ⅱ';
  }
  paintMotion();
  motion.onclick=()=>{paused=!paused;paintMotion();try{localStorage.setItem('reelPaused',paused?'1':'0')}catch{}};
  motion.hidden=$('#start').hidden=!pool.size;
  let list=[],i=0;
  function shuffle(){
   const last=list[i];list=[...pool.values()];
   for(let k=list.length-1;k>0;k--){const j=Math.floor(Math.random()*(k+1));[list[k],list[j]]=[list[j],list[k]]}
   if(list.length>1&&list[0]===last)[list[0],list[1]]=[list[1],list[0]];
   i=0;
  }
  function details(value){
   $('#details').hidden=!value;
   $('#info').setAttribute('aria-expanded',String(value));
  }
  $('#info').onclick=()=>details($('#details').hidden);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('#details').hidden){e.preventDefault();details(false);$('#info').focus()}});
  document.addEventListener('click',e=>{if(!e.target.closest('#details,#info'))details(false)});
  window.addEventListener('blur',()=>{if(document.activeElement.tagName==='IFRAME')details(false)});
  function show(){
   details(false);
   const x=list[i],frame=document.createElement('iframe');
   frame.title=x.title;frame.src=x.embed;frame.scrolling='no';frame.allowFullscreen=true;
   $('#screen').replaceChildren(frame);$('#details h1').textContent=x.title;$('#desc').textContent=x.description;$('#details a').href=x.url;
   $('#counter').textContent='סרטון '+(i+1)+' מתוך '+list.length;
   $('#reels progress').max=list.length;$('#reels progress').value=i+1;
   $('#prev').disabled=i===0;$('#next').hidden=list.length===1;$('#next').textContent=i===list.length-1?'ערבוב מחדש':'הבא ←';
  }
  $('#start').onclick=()=>{shuffle();dialog.showModal();show()};
  $('#closeBtn').onclick=()=>dialog.close();
  dialog.addEventListener('click',e=>{
   if(e.target!==dialog)return;
   const r=dialog.getBoundingClientRect();
   if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  dialog.addEventListener('close',()=>{$('#screen').replaceChildren();details(false);$('#start').focus({preventScroll:true})});
  $('#prev').onclick=()=>{if(i>0){i--;show()}};
  $('#next').onclick=()=>{if(i===list.length-1)shuffle();else i++;show()};
}
