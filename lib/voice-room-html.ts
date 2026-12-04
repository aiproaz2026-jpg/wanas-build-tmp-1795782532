/**
 * صفحة غرفة الصوت (LiveKit) بشكل ونس — بتتحمّل جوه WebView.
 * ميزات: كتم/فتح المايك، رفع الإيد، المتحدثين بحلقة ذهبية، شريط «بيتسجل»، خروج.
 * الرسائل للتطبيق عبر ReactNativeWebView.postMessage: {t:"state"|"leave"|"error", ...}
 */
export type VoiceRoomOptions = {
  url: string;
  token: string;
  name: string;
  title: string;
  video: boolean;
  recorded: boolean;
  /** host | moderator | speaker | listener (من السيرفر) */
  role?: string;
  sounds?: boolean;
  /** مكالمة ١:١: لو الطرف التاني خرج، المكالمة بتتقفل عندنا كمان */
  pair?: boolean;
};

export const LIVEKIT_CLIENT_SRC = "https://cdn.jsdelivr.net/npm/livekit-client@2.9.9/dist/livekit-client.umd.min.js";
export const LIVEKIT_CLIENT_FALLBACK = "https://unpkg.com/livekit-client@2.9.9/dist/livekit-client.umd.min.js";

export function buildVoiceRoomHtml(o: VoiceRoomOptions): string {
  const cfg = JSON.stringify({ url: o.url, token: o.token, name: o.name, video: o.video, role: o.role ?? "speaker", sounds: o.sounds !== false && !o.pair, pair: !!o.pair }).replace(/</g, "\\u003c");
  const title = o.title.replace(/[<>&]/g, "");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
:root{--gold:#f2c94c;--ink:#1a1a1a;--bg:#0d0d0f;--card:#1b1b1f;--muted:#9a9aa3}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
body{margin:0;background:var(--bg);color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;display:flex;flex-direction:column;height:100vh}
#rec{display:${o.recorded ? "flex" : "none"};align-items:center;gap:8px;justify-content:center;background:#3a1212;color:#ff8a8a;padding:8px;font-size:13px}
#rec i{width:9px;height:9px;border-radius:50%;background:#ff4d4d;animation:p 1.2s infinite}
@keyframes p{50%{opacity:.25}}
#status{text-align:center;color:var(--muted);font-size:13px;padding:10px}
#stage{display:none;background:#000;position:relative;flex:0 0 46vh;max-height:46vh}
#stage video{position:static;width:100%;height:100%;border-radius:0;object-fit:contain;background:#000}
button .ic,.mu .ic{display:inline-flex}
.livedot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#ff4d4d;margin-inline-end:6px}
#stage video.pip{position:absolute;bottom:10px;inset-inline-end:10px;width:92px;height:124px;border-radius:12px;object-fit:cover;border:2px solid rgba(255,255,255,.35);transform:scaleX(-1);z-index:3}
#stage span{position:absolute;bottom:8px;inset-inline-start:10px;background:rgba(0,0,0,.55);padding:3px 9px;border-radius:12px;font-size:12px}
#grid{flex:1;overflow:auto;padding:14px;display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:16px;align-content:start}
.p{display:flex;flex-direction:column;align-items:center;gap:6px;position:relative}
.av{width:72px;height:72px;border-radius:50%;background:var(--card);display:flex;align-items:center;justify-content:center;font-size:30px;border:3px solid transparent;transition:border-color .15s}
.p.sp .av{border-color:var(--gold);box-shadow:0 0 0 4px rgba(242,201,76,.2)}
.nm{font-size:12px;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mu{position:absolute;top:50px;inset-inline-start:calc(50% + 14px);background:#2a2a30;border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;font-size:12px}
.hand{position:absolute;top:-4px;inset-inline-end:calc(50% - 44px);font-size:22px}
video{width:72px;height:72px;border-radius:50%;object-fit:cover;position:absolute;top:0}
#bar{display:flex;justify-content:center;gap:14px;padding:14px 14px calc(14px + env(safe-area-inset-bottom));background:#111;border-top:1px solid #222}
button{border:0;border-radius:28px;padding:0 20px;height:54px;font-size:15px;font-weight:700;display:flex;align-items:center;gap:8px;background:var(--card);color:#fff}
button.on{background:var(--gold);color:var(--ink)}
button.off{background:#3a1212;color:#ff8a8a}
button.leave{background:#c0392b}
button:disabled{opacity:.45}
.role{font-size:10px;color:var(--gold)}
.p.adm .av{cursor:pointer}
#sheet{display:none;position:fixed;inset:0;background:rgba(0,0,0,.6);align-items:flex-end;justify-content:center;z-index:9}
#sheet>div{background:#1b1b1f;width:100%;border-radius:18px 18px 0 0;padding:14px;display:flex;flex-direction:column;gap:8px}
#sheet button{justify-content:center;height:46px;font-size:14px}
#sheet h4{margin:0 0 4px;text-align:center;font-size:14px}
</style></head><body>
<div id="rec"><i></i><span>المجلس بيتسجل</span></div>
<div id="status">بنجهّز الغرفة…</div>
<div id="stage"></div>
<div id="grid"></div>
<div id="sheet"><div><h4 id="sh"></h4><button id="a-mute"><i class="ic" data-i="micoff"></i>اكتم المايك</button><button id="a-pro"><i class="ic" data-i="up"></i>رفع للمسرح</button><button id="a-dem"><i class="ic" data-i="down"></i>إنزال للمدرّج</button><button id="a-kick" class="leave"><i class="ic" data-i="door"></i>طرد من المجلس</button><button id="a-x">إلغاء</button></div></div>
<div id="bar">
<button id="mic" class="on"><i class="ic" data-i="mic"></i><span>المايك شغّال</span></button>
<button id="hand"><i class="ic" data-i="hand"></i><span>ارفع إيدك</span></button>
<button id="leave" class="leave">خروج</button>
</div>
<script>
var CFG=${cfg};
var IC={mic:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',micoff:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9v2a3 3 0 0 0 4.5 2.6M15 9.5V6a3 3 0 0 0-5.7-1.3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 10.6 5M18.5 11.5c0 .8-.1 1.5-.4 2.2M12 18v3M3.5 3.5l17 17"/></svg>',hand:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11M11 10V4.5a1.5 1.5 0 0 1 3 0V11M14 10V6a1.5 1.5 0 0 1 3 0v6M8 12.5 6.4 10.9a1.5 1.5 0 0 0-2.2 2L8.5 19a5 5 0 0 0 4 2h1.2A4.8 4.8 0 0 0 18.5 16v-4"/></svg>',up:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',down:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',door:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 8l-4 4 4 4M6 12h9"/></svg>',live:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/></svg>'};function ic(k,sz){return IC[k]}
document.querySelectorAll('.ic[data-i]').forEach(function(e){e.innerHTML=IC[e.getAttribute('data-i')]});
function post(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}}
function load(src,cb,fail){var s=document.createElement('script');s.src=src;s.onload=cb;s.onerror=fail;document.head.appendChild(s)}
load(${JSON.stringify(LIVEKIT_CLIENT_SRC)},start,function(){load(${JSON.stringify(LIVEKIT_CLIENT_FALLBACK)},start,function(){fail('مقدرناش نحمّل مكتبة الصوت — اتأكد من النت')})});
function fail(msg){document.getElementById('status').textContent=msg;post({t:'error',message:msg})}
var room,hands={},muted=false,handUp=false,myRole=CFG.role,sheetId=null;
var isStaff=function(){return myRole==='host'||myRole==='moderator'};
var canTalk=function(){return myRole!=='listener'};
var AC=null;
function beep(seq){if(!CFG.sounds)return;try{AC=AC||new (window.AudioContext||window.webkitAudioContext)();var t=AC.currentTime;seq.forEach(function(n,i){var o=AC.createOscillator(),g=AC.createGain();o.type='sine';o.frequency.value=n;g.gain.setValueAtTime(0,t+i*.09);g.gain.linearRampToValueAtTime(.12,t+i*.09+.01);g.gain.exponentialRampToValueAtTime(.001,t+i*.09+.2);o.connect(g);g.connect(AC.destination);o.start(t+i*.09);o.stop(t+i*.09+.22)})}catch(e){}}
var SND={join:[440,587],leave:[587,440],on:[523,659],off:[440,370],hand:[659,784,988],up:[392,523,659,784],down:[659,523,392],err:[300,260]};
function pm(p){try{return JSON.parse(p.metadata||'{}')}catch(e){return{}}}
function roleOf(p){return p===room.localParticipant?myRole:(pm(p).role||'speaker')}
function admin(action,id){post({t:'admin',action:action,target:id})}
function start(){
  var L=window.LivekitClient;
  room=new L.Room({adaptiveStream:true,dynacast:true,audioCaptureDefaults:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1},publishDefaults:{dtx:true}});
  room.on(L.RoomEvent.ParticipantConnected,function(){beep(SND.join);render()}).on(L.RoomEvent.ParticipantDisconnected,function(p){delete hands[p.identity];beep(SND.leave);render();if(CFG.pair&&room.remoteParticipants.size===0)setTimeout(function(){if(room&&room.remoteParticipants.size===0)leaveNow()},2500)})
   .on(L.RoomEvent.ParticipantMetadataChanged,render)
   .on(L.RoomEvent.ParticipantPermissionsChanged,function(prev,p){if(p===room.localParticipant){var can=!!(p.permissions&&p.permissions.canPublish);myRole=can?(myRole==='listener'?'speaker':myRole):'listener';if(can){beep(SND.up);muted=false;setMic();room.localParticipant.setMicrophoneEnabled(true).then(function(){muted=false;setMic();render()}).catch(function(e){muted=true;setMic();document.getElementById('status').textContent='المايك مش متاح — اسمح بالميكروفون من الإعدادات';post({t:'warn',message:'promote-mic: '+(e&&(e.name+' '+e.message)||e)})});document.getElementById('status').textContent='اتنقلت للمسرح — تقدر تتكلم دلوقتي'}else{beep(SND.down);muted=true;setMic();document.getElementById('status').textContent='رجعت للمدرّج — سامع بس'}setTimeout(function(){document.getElementById('status').textContent=''},3000);render()}})
   .on(L.RoomEvent.ParticipantMetadataChanged,function(prev,p){if(p===room.localParticipant){var r=pm(p).role;if(r&&r!=='listener'&&myRole==='listener'){myRole=r;muted=false;setMic();room.localParticipant.setMicrophoneEnabled(true).catch(function(){muted=true;setMic()});render()}}})
   .on(L.RoomEvent.ActiveSpeakersChanged,render).on(L.RoomEvent.TrackMuted,function(pub,p){if(p===room.localParticipant){muted=true;setMic();beep(SND.off)}render()}).on(L.RoomEvent.TrackUnmuted,render)
   .on(L.RoomEvent.TrackSubscribed,function(t){if(t.kind==='audio'){var k=t.sid||'x';if(AUD[k]){try{AUD[k].srcObject=null;AUD[k].remove()}catch(e){}}t.detach().forEach(function(e){e.remove()});var el=t.attach();el.style.display='none';el.volume=1;document.body.appendChild(el);AUD[k]=el}render()})
   .on(L.RoomEvent.TrackUnsubscribed,function(t){if(t.kind==='audio'){t.detach().forEach(function(e){e.remove()});delete AUD[t.sid||'x']}else stageSid=null;render()})
   .on(L.RoomEvent.LocalTrackPublished,render)
   .on(L.RoomEvent.DataReceived,function(buf,p){try{var m=JSON.parse(new TextDecoder().decode(buf));if(m.t==='hand'&&p){hands[p.identity]=!!m.up;if(m.up)beep(SND.hand);render()}}catch(e){}})
   .on(L.RoomEvent.Disconnected,function(){document.getElementById('status').textContent='انقطع الاتصال';post({t:'state',connected:false})});
  room.connect(CFG.url,CFG.token).then(function(){
    document.getElementById('status').textContent='';
    post({t:'state',connected:true,count:room.remoteParticipants.size+1});
    return (canTalk()?room.localParticipant.setMicrophoneEnabled(true):Promise.resolve().then(function(){muted=true;setMic()})).catch(function(e){muted=true;setMic();document.getElementById('status').textContent='المايك مش متاح — اسمح بالميكروفون من الإعدادات'});
  }).then(function(){if(CFG.video)room.localParticipant.setCameraEnabled(true).catch(function(e){document.getElementById('status').textContent='الكاميرا مش متاحة — اسمح بالكاميرا من إعدادات الهاتف';post({t:'warn',message:'camera: '+(e&&(e.name+' '+e.message)||e)})});render()}).catch(function(e){fail('مقدرناش ندخل الغرفة: '+(e&&e.message||e))});
}
function setMic(){var b=document.getElementById('mic');b.disabled=!canTalk();b.className=muted?'off':'on';b.querySelector('span').textContent=!canTalk()?'مستمع':muted?'المايك مقفول':'المايك شغّال';b.querySelector('.ic').innerHTML=muted?IC.micoff:IC.mic}
document.getElementById('mic').onclick=function(){if(!room||!canTalk())return;muted=!muted;beep(muted?SND.off:SND.on);room.localParticipant.setMicrophoneEnabled(!muted).catch(function(){});setMic()};
document.getElementById('hand').onclick=function(){if(!room)return;handUp=!handUp;if(handUp)beep(SND.hand);hands[room.localParticipant.identity]=handUp;this.className=handUp?'on':'';this.querySelector('span').textContent=handUp?'نزّل إيدك':'ارفع إيدك';room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({t:'hand',up:handUp})),{reliable:true});render()};
var AUD={};/* مسار تشغيل واحد عادي (من غير WebAudio/Gain): عشان إلغاء الصدى بتاع المتصفح يشوف الصوت اللي بيتشغّل، وعنصر واحد لكل مسار */
function leaveNow(){try{if(room){try{room.localParticipant.setMicrophoneEnabled(false)}catch(e){}try{room.localParticipant.setCameraEnabled(false)}catch(e){}room.disconnect(true)}}catch(e){}try{document.querySelectorAll('audio,video').forEach(function(m){try{m.srcObject=null;m.remove()}catch(e){}})}catch(e){}post({t:'leave'})}
document.getElementById('leave').onclick=leaveNow;
window.addEventListener('error',function(e){post({t:'warn',message:'js: '+(e&&e.message)})});
window.addEventListener('unhandledrejection',function(e){post({t:'warn',message:'promise: '+(e&&e.reason&&(e.reason.message||e.reason))})});
function closeSheet(){document.getElementById('sheet').style.display='none';sheetId=null}
document.getElementById('a-x').onclick=closeSheet;
['mute','pro','dem','kick'].forEach(function(k){document.getElementById('a-'+k).onclick=function(){var id=sheetId;closeSheet();if(id)admin({mute:'mute',pro:'promote',dem:'demote',kick:'kick'}[k],id)}});
window.__wanas={admin:function(){}};
var stageSid=null;
function renderStage(all){
  var L=window.LivekitClient,st=document.getElementById('stage'),remote=null,local=null;
  all.forEach(function(p){var pub=p.getTrackPublication&&p.getTrackPublication(L.Track.Source.Camera);if(!(pub&&pub.track&&!pub.isMuted))return;var o={p:p,t:pub.track,sid:pub.trackSid||p.identity};if(p===room.localParticipant)local=o;else if(!remote||roleOf(p)==='host')remote=o});
  var main=remote||local,pip=remote&&local?local:null;
  if(!main){st.style.display='none';st.innerHTML='';stageSid=null;return}
  st.style.display='block';if(CFG.video){st.style.flex='0 0 62vh';st.style.maxHeight='62vh'}
  var key=main.sid+'|'+(pip?pip.sid:'');
  if(stageSid!==key){st.innerHTML='';var el=main.t.attach();el.setAttribute('playsinline','');el.muted=main.p===room.localParticipant;st.appendChild(el);var l=document.createElement('span');l.innerHTML='<b class="livedot"></b>'+((main.p.name||main.p.identity||'').replace(/[<>&]/g,''));st.appendChild(l);
    if(pip){var pe=pip.t.attach();pe.setAttribute('playsinline','');pe.muted=true;pe.className='pip';st.appendChild(pe)}
    stageSid=key}
}
function render(){
  if(!room)return;var g=document.getElementById('grid');var all=[room.localParticipant].concat(Array.from(room.remoteParticipants.values()));
  var sp={};room.activeSpeakers.forEach(function(p){sp[p.identity]=1});
  g.innerHTML='';renderStage(all);
  all.forEach(function(p){
    var d=document.createElement('div');var rl=roleOf(p);var tapAdmin=isStaff()&&p!==room.localParticipant&&rl!=='host'&&!(myRole==='moderator'&&rl==='moderator');d.className='p'+(sp[p.identity]?' sp':'')+(tapAdmin?' adm':'');if(tapAdmin)d.onclick=function(){sheetId=p.identity;document.getElementById('sh').textContent=(p.name||p.identity);document.getElementById('a-pro').style.display=rl==='listener'?'':'none';document.getElementById('a-dem').style.display=rl==='listener'?'none':'';document.getElementById('sheet').style.display='flex'};
    var nm=(p.name||p.identity||'؟');var av=document.createElement('div');av.className='av';av.textContent=nm.trim().charAt(0)||'؟';d.appendChild(av);
    var t=document.createElement('div');t.className='nm';t.textContent=(p===room.localParticipant?'أنت · ':'')+nm;d.appendChild(t);var rr=document.createElement('div');rr.className='role';rr.textContent={host:'المضيف',moderator:'مشرف',speaker:'متحدث',listener:'مستمع'}[rl]||'';d.appendChild(rr);
    if(rl!=='listener'&&!p.isMicrophoneEnabled){var m=document.createElement('div');m.className='mu';m.innerHTML=IC.micoff.replace(/20/g,'13');d.appendChild(m)}
    if(hands[p.identity]){var h=document.createElement('div');h.className='hand';h.innerHTML=IC.hand.replace(/20/g,'22');d.appendChild(h)}
    g.appendChild(d);
  });
  setMic();post({t:'presence',speaking:Object.keys(sp),muted:all.filter(function(p){return roleOf(p)!=='listener'&&!p.isMicrophoneEnabled}).map(function(p){return p.identity})});post({t:'state',connected:true,count:all.length,role:myRole});
}
</script></body></html>`;
}
