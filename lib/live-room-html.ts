import { LIVEKIT_CLIENT_SRC, LIVEKIT_CLIENT_FALLBACK } from "@/lib/voice-room-html";

/**
 * صفحة البث المباشر (Live) — مستقلة تمامًا عن المكالمات والمجالس.
 * المضيف بيذيع كاميرا وصوت، والمشاهدين بيشوفوا ويسمعوا بس (من غير مايك)، مع قلوب عائمة وعدّاد مشاهدين.
 * الرسائل للتطبيق: {t:"state"|"leave"|"ended"|"error"|"warn", message?}
 */
export type LiveRoomOptions = { url: string; token: string; name: string; title: string; host: boolean; guest?: boolean };

export function buildLiveRoomHtml(o: LiveRoomOptions): string {
  const cfg = JSON.stringify({ url: o.url, token: o.token, name: o.name, host: o.host, guest: !!o.guest }).replace(/</g, "\\u003c");
  const title = o.title.replace(/[<>&]/g, "");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}input,textarea{-webkit-user-select:text;user-select:text}
html,body{margin:0;height:100%;background:#000;color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
#v{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000}
#v.me,#g.me{transform:scaleX(-1)}
#g{position:absolute;left:0;width:100%;bottom:0;height:50%;object-fit:cover;background:#111;display:none}
body.split #v{inset:auto;top:0;left:0;width:100%;height:50%}
body.split #g{display:block}
body.split #shade{display:none}
#shade{position:absolute;inset:0;background:linear-gradient(rgba(0,0,0,.55),transparent 22%,transparent 70%,rgba(0,0,0,.6));pointer-events:none}
#top{position:absolute;top:10px;inset-inline:12px;display:flex;align-items:center;gap:8px}
.badge{background:#d62d20;border-radius:6px;padding:3px 9px;font-size:12px;font-weight:800;letter-spacing:.5px}
.cnt{background:rgba(0,0,0,.5);border-radius:12px;padding:3px 10px;font-size:12px;display:flex;align-items:center;gap:5px}
#ttl{flex:1;font-size:14px;font-weight:700;text-align:start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#status{position:absolute;top:44%;inset-inline:20px;text-align:center;color:#ddd;font-size:15px}
#bar{position:absolute;bottom:0;inset-inline:0;display:flex;justify-content:center;gap:14px;padding:14px 14px calc(14px + env(safe-area-inset-bottom))}
button{border:0;border-radius:28px;min-width:54px;padding:0 20px;height:54px;font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px;background:rgba(30,30,34,.85);color:#fff}
#rx{display:flex;gap:8px}button.rb{min-width:44px;width:44px;height:44px;padding:0;border-radius:22px}
button.off{background:#3a1212;color:#ff8a8a}
button.end{background:#c0392b}
#hearts{position:absolute;bottom:90px;inset-inline-end:18px;width:60px;height:300px;pointer-events:none;overflow:hidden}
.h{position:absolute;bottom:0;animation:up 2.4s ease-out forwards}
@keyframes up{to{transform:translateY(-280px);opacity:0}}
</style></head><body>
<video id="v" autoplay playsinline muted></video><video id="g" autoplay playsinline muted></video><div id="shade"></div>
<div id="top"><span class="badge">LIVE</span><span class="cnt"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/></svg><b id="n">0</b></span><span id="ttl">${title}</span></div>
<div id="status">بنجهّز البث…</div><div id="hearts"></div>
<div id="bar"></div>
<script>
var CFG=${cfg};
function ico(k,sz){var P={heart:['#ff4d6d','M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z'],fire:['#ff8a1f','M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3-1-3 0-6 1-9.5z'],star:['#ffd166','M12 2.5l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4 6.1 20.5l1.2-6.5L2.5 9.4l6.6-.9z'],bolt:['#4cc9f0','M13 2L4 14h6l-1 8 9-12h-6z']};var d=P[k]||P.heart;return '<svg viewBox="0 0 24 24" width="'+sz+'" height="'+sz+'" fill="'+d[0]+'"><path d="'+d[1]+'"/></svg>'}
var HEART=ico('heart',30),FL={reactions:true,comments:true,guestMuted:false};
function setFlags(f){try{FL=f||FL}catch(e){}var r=document.getElementById('rx');if(r)r.style.display=(FL.reactions===false)?'none':'flex';if(CFG.guest&&room){var mb=document.getElementById('mic');if(FL.guestMuted){micOn=false;try{room.localParticipant.setMicrophoneEnabled(false)}catch(e){}if(mb){mb.className='off';mb.disabled=true;mb.querySelector('span').textContent='المضيف كتمك'}}else if(mb&&mb.disabled){mb.disabled=false;mb.className=micOn?'':'off';mb.querySelector('span').textContent=micOn?'المايك':'المايك مقفول'}}}
window.setFlags=setFlags;
function post(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}}
(function(){var b=document.getElementById('bar'),last=0;function rep(){var h=Math.round(b.getBoundingClientRect().height);if(h!==last){last=h;post({t:'bar',h:h})}}try{new ResizeObserver(rep).observe(b)}catch(e){}setInterval(rep,1500);rep()})();
function st(t){var s=document.getElementById('status');s.textContent=t||'';s.style.display=t?'block':'none'}
function fail(m){st(m);post({t:'error',message:m})}
window.addEventListener('error',function(e){post({t:'warn',message:'live js: '+(e&&e.message)})});
window.addEventListener('unhandledrejection',function(e){post({t:'warn',message:'live promise: '+(e&&e.reason&&(e.reason.message||e.reason))})});
function load(src,cb,bad){var s=document.createElement('script');s.src=src;s.onload=cb;s.onerror=bad;document.head.appendChild(s)}
load(${JSON.stringify(LIVEKIT_CLIENT_SRC)},start,function(){load(${JSON.stringify(LIVEKIT_CLIENT_FALLBACK)},start,function(){fail('مقدرناش نحمّل مكتبة البث — اتأكد من النت')})});
var room,L,micOn=true,ended=false,vEl=document.getElementById('v'),gEl=document.getElementById('g');
function isG(p){return pm(p).role==='guest'}
function pm(p){try{return JSON.parse(p.metadata||'{}')}catch(e){return{}}}
function count(){document.getElementById('n').textContent=String(Math.max(0,room.remoteParticipants.size+1-1))}
function heart(k){var d=document.createElement('div');d.className='h';d.style.insetInlineEnd=(Math.random()*30)+'px';d.innerHTML=ico(k||'heart',30);document.getElementById('hearts').appendChild(d);setTimeout(function(){d.remove()},2500)}
function leaveNow(){try{if(room){try{room.localParticipant.setMicrophoneEnabled(false)}catch(e){}try{room.localParticipant.setCameraEnabled(false)}catch(e){}room.disconnect(true)}}catch(e){}try{document.querySelectorAll('audio,video').forEach(function(e){try{e.srcObject=null}catch(x){}e.remove()})}catch(e){}}
function btn(id,html,cls,fn){var b=document.createElement('button');b.id=id;b.className=cls||'';b.innerHTML=html;b.onclick=fn;document.getElementById('bar').appendChild(b);return b}
function start(){
  L=window.LivekitClient;
  room=new L.Room({adaptiveStream:true,dynacast:true,videoCaptureDefaults:{facingMode:'user'},audioCaptureDefaults:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  room.on(L.RoomEvent.ParticipantConnected,count)
   .on(L.RoomEvent.ParticipantDisconnected,function(p){count();if(!CFG.host&&pm(p).role==='host'&&!ended){ended=true;st('البث خلص');post({t:'ended'});setTimeout(function(){leaveNow();post({t:'leave'})},2500)}})
   .on(L.RoomEvent.TrackSubscribed,function(t,pub,p){if(t.kind==='video'){if(p&&isG(p)){t.attach(gEl);gEl.muted=true;document.body.classList.add('split')}else{t.attach(vEl);vEl.muted=true}st('')}else if(t.kind==='audio'){var a=t.attach();a.style.display='none';a.volume=1;document.body.appendChild(a)}})
   .on(L.RoomEvent.TrackUnsubscribed,function(t,pub,p){if(t.kind==='audio')t.detach().forEach(function(e){e.remove()});else if(p&&isG(p)){t.detach(gEl);document.body.classList.remove('split')}else{t.detach(vEl);if(!ended)st('البث واقف لحظة…')}})
   .on(L.RoomEvent.LocalTrackPublished,function(pub){if(pub.kind==='video'&&pub.track){if(CFG.guest){pub.track.attach(gEl);gEl.classList.add('me');document.body.classList.add('split')}else{pub.track.attach(vEl);vEl.classList.add('me')}st('')}})
   .on(L.RoomEvent.DataReceived,function(buf){try{var m=JSON.parse(new TextDecoder().decode(buf));if(m.t==='h')heart(m.k)}catch(e){}})
   .on(L.RoomEvent.Disconnected,function(){if(!ended){ended=true;post({t:'leave'})}});
  room.connect(CFG.url,CFG.token).then(function(){
    post({t:'state',state:'connected'});count();
    if(CFG.host){
      st('بنفتح الكاميرا…');
      room.localParticipant.setCameraEnabled(true).catch(function(e){st('الكاميرا مش متاحة — اسمح بيها من إعدادات الهاتف');post({t:'warn',message:'camera '+(e&&e.message)})});
      room.localParticipant.setMicrophoneEnabled(true).catch(function(e){post({t:'warn',message:'mic '+(e&&e.message)})});
      btn('mic','<span id="ml">المايك</span>','',function(){micOn=!micOn;room.localParticipant.setMicrophoneEnabled(micOn);this.className=micOn?'':'off';document.getElementById('ml').textContent=micOn?'المايك':'المايك مقفول'});
      btn('flip','قلب الكاميرا','',function(){try{L.Room.getLocalDevices('videoinput').then(function(ds){if(ds.length<2)return;var cur=room.getActiveDevice('videoinput');var i=ds.findIndex(function(d){return d.deviceId===cur});room.switchActiveDevice('videoinput',ds[(i+1)%ds.length].deviceId)})}catch(e){}});
      btn('end','إنهاء البث','end',function(){ended=true;leaveNow();post({t:'leave'})});
    }else{
      if(CFG.guest){
        room.localParticipant.setCameraEnabled(true).catch(function(e){post({t:'warn',message:'guest camera '+(e&&e.message)})});
        if(!FL.guestMuted)room.localParticipant.setMicrophoneEnabled(true).catch(function(e){post({t:'warn',message:'guest mic '+(e&&e.message)})});
        btn('mic','<span id="ml">المايك</span>','',function(){if(FL.guestMuted)return;micOn=!micOn;room.localParticipant.setMicrophoneEnabled(micOn);this.className=micOn?'':'off';document.getElementById('ml').textContent=micOn?'المايك':'المايك مقفول'});
        btn('exit','إنهاء مشاركتي','end',function(){post({t:'guestend'})});
        setFlags(FL);return;
      }
      var any=false;room.remoteParticipants.forEach(function(p){if(pm(p).role==='host')any=true});
      st(any?'':'البث لسه ما بدأش… ثواني');
      var rx=document.createElement('div');rx.id='rx';document.getElementById('bar').appendChild(rx);
      ['heart','fire','star','bolt'].forEach(function(k){var b=document.createElement('button');b.className='rb';b.setAttribute('aria-label',k);b.innerHTML=ico(k,26);b.onclick=function(){if(FL.reactions===false)return;heart(k);post({t:'react',k:k});try{room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({t:'h',k:k})),{reliable:false})}catch(e){}};rx.appendChild(b)});setFlags(FL);
      btn('exit','خروج','end',function(){ended=true;leaveNow();post({t:'leave'})});
    }
  }).catch(function(e){fail('مقدرناش ندخل البث: '+(e&&e.message||e))});
}
</script></body></html>`;
}
