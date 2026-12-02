/**
 * مكالمة فيديو 1:1 — صفحة LiveKit مستقلة: الطرف التاني بالشاشة كلها وانت صغير في الركن، من غير نغمات ولا تكبير صوت.
 * مفصولة تمامًا عن باقي أنظمة الصوت في ونس: صفحتها وحالتها وإعدادات صوتها خاصة بيها.
 */
import { LIVEKIT_CLIENT_FALLBACK, LIVEKIT_CLIENT_SRC } from "@/lib/voice-room-html";

export type CallRoomOptions = { url: string; token: string; name: string; peer: string; ns?: boolean; hq?: boolean };

export function buildVideoCallHtml(o: CallRoomOptions): string {
  const cfg = JSON.stringify({ url: o.url, token: o.token, name: o.name }).replace(/</g, "\\u003c");
  const peer = (o.peer || "").replace(/[<>&]/g, "");
  return `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>
:root{--gold:#f2c94c;--bg:#0d0d0f;--card:#1b1b1f;--muted:#9a9aa3}
*{box-sizing:border-box;-webkit-tap-highlight-color:transparent}
html,body{margin:0;height:100%;background:var(--bg);color:#fff;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;overflow:hidden}
button{border:0;border-radius:50%;width:60px;height:60px;display:flex;align-items:center;justify-content:center;background:var(--card);color:#fff}
button.on{background:var(--gold);color:#1a1a1a}
button.off{background:#3a1212;color:#ff8a8a}
button.leave{background:#c0392b}
#bar{position:absolute;left:0;right:0;bottom:0;display:flex;justify-content:center;gap:18px;padding:16px 14px calc(18px + env(safe-area-inset-bottom));z-index:5}
#status{color:var(--muted);font-size:14px;text-align:center}

#remote{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;background:#000;display:none}
#ph{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px}
#local{position:absolute;top:12px;inset-inline-end:12px;width:104px;height:140px;border-radius:14px;object-fit:cover;border:2px solid rgba(255,255,255,.4);transform:scaleX(-1);z-index:4;background:#111;display:none}
#local.back{transform:none}
#nm{font-size:20px;font-weight:700}
</style></head><body>
<video id="remote" autoplay playsinline></video>
<div id="ph"><div id="nm">${peer}</div><div id="status">بنوصّل…</div></div>
<video id="local" autoplay playsinline muted></video>
<div id="bar"><button id="mic" class="on" aria-label="المايك"><i class="ic" data-i="mic"></i></button><button id="cam" class="on" aria-label="الكاميرا"><i class="ic" data-i="cam"></i></button><button id="flip" aria-label="قلب الكاميرا"><i class="ic" data-i="flip"></i></button><button id="leave" class="leave" aria-label="إنهاء"><i class="ic" data-i="end"></i></button></div>
<script>
var CFG=${cfg};

var IC={mic:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>',micoff:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9v2a3 3 0 0 0 4.5 2.6M15 9.5V6a3 3 0 0 0-5.7-1.3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 10.6 5M18.5 11.5c0 .8-.1 1.5-.4 2.2M12 18v3M3.5 3.5l17 17"/></svg>',cam:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="6" width="12" height="12" rx="2.5"/><path d="M15 10.5l6-3.5v10l-6-3.5"/></svg>',camoff:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6H5.5A2.5 2.5 0 0 0 3 8.5v7A2.5 2.5 0 0 0 5.5 18H13M15 10.5l6-3.5v10l-3-1.7M3.5 3.5l17 17"/></svg>',flip:'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12a8 8 0 0 1 13.5-5.8L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.5 5.8L4 15.5M4 20v-4.5h4.5"/></svg>',end:'<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="transform:rotate(135deg)"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/></svg>'};
document.querySelectorAll('.ic[data-i]').forEach(function(e){e.innerHTML=IC[e.getAttribute('data-i')]});
function post(m){try{window.ReactNativeWebView&&window.ReactNativeWebView.postMessage(JSON.stringify(m))}catch(e){}}
function load(src,cb,fail){var s=document.createElement('script');s.src=src;s.onload=cb;s.onerror=fail;document.head.appendChild(s)}
function fail(msg){var s=document.getElementById('status');if(s)s.textContent=msg;post({t:'error',message:msg})}

var room=null,muted=false,camOn=true,front=true,L=null,left=false,hadPeer=false;
function show(){
  var rv=document.getElementById('remote'),lv=document.getElementById('local'),ph=document.getElementById('ph');
  var remote=null;room.remoteParticipants.forEach(function(p){var pub=p.getTrackPublication(L.Track.Source.Camera);if(pub&&pub.track&&!pub.isMuted)remote=pub.track});
  if(remote){remote.attach(rv);rv.style.display='block';ph.style.display='none';try{rv.play()}catch(e){}}
  else{try{rv.srcObject=null}catch(e){}rv.style.display='none';ph.style.display='flex';document.getElementById('status').textContent=room.remoteParticipants.size?'الكاميرا مقفولة عنده':'بنرن عليه…'}
  var lp=room.localParticipant.getTrackPublication(L.Track.Source.Camera);
  if(lp&&lp.track&&!lp.isMuted){lp.track.attach(lv);lv.style.display='block'}else{lv.style.display='none'}
}
function start(){
  L=window.LivekitClient;
  room=new L.Room({adaptiveStream:false,dynacast:false,audioCaptureDefaults:{echoCancellation:true,noiseSuppression:${o.ns !== false},autoGainControl:true,channelCount:1},videoCaptureDefaults:{resolution:L.VideoPresets.h540.resolution,facingMode:'user'},publishDefaults:{dtx:true,audioPreset:(L.AudioPresets?(${o.hq !== false}?L.AudioPresets.music:L.AudioPresets.speech):undefined)}});
  room.on(L.RoomEvent.TrackSubscribed,function(t){if(t.kind==='audio'){var el=t.attach();el.style.display='none';el.volume=1;document.body.appendChild(el)}show()})
   .on(L.RoomEvent.TrackUnsubscribed,function(t){if(t.kind==='audio'){try{t.detach().forEach(function(e){e.remove()})}catch(e){}}show()})
   .on(L.RoomEvent.TrackMuted,show).on(L.RoomEvent.TrackUnmuted,show).on(L.RoomEvent.LocalTrackPublished,show).on(L.RoomEvent.LocalTrackUnpublished,show)
   .on(L.RoomEvent.ParticipantConnected,function(){hadPeer=true;show()})
   .on(L.RoomEvent.ParticipantDisconnected,function(){show();if(hadPeer&&room.remoteParticipants.size===0)setTimeout(function(){if(room&&room.remoteParticipants.size===0)leaveNow()},1200)})
   .on(L.RoomEvent.Disconnected,function(){post({t:'leave'})});
  room.connect(CFG.url,CFG.token).then(function(){
    // المايك أهم من الكاميرا: لو الكاميرا اترفضت المكالمة تفضل شغالة بالصوت
    return room.localParticipant.setMicrophoneEnabled(true).then(function(){
      return room.localParticipant.setCameraEnabled(true).catch(function(){camOn=false;document.getElementById('cam').className='off';document.getElementById('cam').querySelector('.ic').innerHTML=IC.camoff;document.getElementById('status').textContent='الكاميرا مش متاحة — اسمح بالكاميرا من إعدادات الهاتف';post({t:'warn',message:'camera: denied'})})
    })
  }).then(function(){show();post({t:'state'});try{room.startAudio()}catch(e){}})
  .catch(function(e){fail('الكاميرا أو المايك مش متاحين — اسمح بيهم من إعدادات الهاتف')});
}
document.getElementById('mic').onclick=function(){if(!room)return;muted=!muted;room.localParticipant.setMicrophoneEnabled(!muted).catch(function(){});this.className=muted?'off':'on';this.querySelector('.ic').innerHTML=IC[muted?'micoff':'mic']};
document.getElementById('cam').onclick=function(){if(!room)return;camOn=!camOn;room.localParticipant.setCameraEnabled(camOn).then(show).catch(function(){});this.className=camOn?'on':'off';this.querySelector('.ic').innerHTML=IC[camOn?'cam':'camoff']};
document.getElementById('flip').onclick=function(){if(!room)return;front=!front;var lp=room.localParticipant.getTrackPublication(L.Track.Source.Camera);if(lp&&lp.track&&lp.track.restartTrack){lp.track.restartTrack({facingMode:front?'user':'environment'}).then(function(){document.getElementById('local').className=front?'':'back'}).catch(function(){front=!front})}};
function leaveNow(){if(left)return;left=true;try{room&&room.localParticipant.setCameraEnabled(false)}catch(e){}try{room&&room.localParticipant.setMicrophoneEnabled(false)}catch(e){}try{room&&room.disconnect(true)}catch(e){}try{document.querySelectorAll('audio,video').forEach(function(m){try{m.srcObject=null;m.remove()}catch(e){}})}catch(e){}post({t:'leave'})}
document.getElementById('leave').onclick=leaveNow;

load(${JSON.stringify(LIVEKIT_CLIENT_SRC)},start,function(){load(${JSON.stringify(LIVEKIT_CLIENT_FALLBACK)},start,function(){fail('مقدرناش نحمّل مكتبة المكالمة — اتأكد من النت')})});
</script></body></html>`;
}
