/* Calls: ringing, the media, and the window he can drag around.

   The plumbing is the same one the old app proved on his network: a row in the
   calls table to ring, and a realtime broadcast channel per call for the offer,
   the answer, the candidates and the hang-up. The relay comes from rtc.js, TLS
   on 443 first, because Egyptian networks drop UDP.

   Nothing here rings a closed app. That needs push, and it is not this file. */
import { h, icon, esc, toast, avatar } from './ui.js';
import { iceConfig } from './rtc.js';
import { SUPABASE_KEY, apiBase } from './api.js';

export function createCalls(ctx) {
  let sb = null;
  let ring = null; // the postgres subscription that hears an incoming call
  let ch = null; // the broadcast channel for the live call
  let pc = null;
  let localStream = null;
  let call = null; // { id, peer, kind, role, state }
  let ui = null;
  let tick = null;
  let startedAt = 0;
  let facing = 'user';
  let camOn = false;
  let micOn = true;
  let mini = false;
  let pendingIce = [];
  let makingOffer = false;
  let ringTimeout = null;

  /* ---- the realtime client ------------------------------------------- */
  function client() {
    if (sb) return sb;
    const make = window.supabase && window.supabase.createClient;
    if (!make) throw new Error('the call library did not load');
    /* the same backend the rest of the app talks to, so a base override in a
       test is honoured here too */
    sb = make(apiBase(), SUPABASE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const session = ctx.api.session;
    if (session && session.access_token && sb.realtime && sb.realtime.setAuth) {
      sb.realtime.setAuth(session.access_token);
    }
    return sb;
  }

  /* A channel is the only thing the rest of this file knows about, so the test
     harness can hand in its own and drive two tabs on one machine. */
  function openChannel(id) {
    if (typeof window.__hushSignal === 'function') return window.__hushSignal(id);
    const c = client().channel('hush-call-' + id, { config: { broadcast: { self: false } } });
    c.subscribe();
    return {
      on(event, cb) {
        c.on('broadcast', { event }, ({ payload }) => cb(payload));
      },
      send(event, payload) {
        c.send({ type: 'broadcast', event, payload }).catch(() => {});
      },
      close() {
        try {
          client().removeChannel(c);
        } catch (e) {}
      },
    };
  }

  /* ---- the window ---------------------------------------------------- */
  function overlay() {
    if (ui) return ui;
    ui = h(
      '<div class="callwrap" id="callwrap">' +
        '<video class="cremote" id="cremote" autoplay playsinline></video>' +
        '<audio id="caudio" autoplay></audio>' +
        '<div class="cveil"></div>' +
        '<div class="chead"><div class="cav" id="cav"></div>' +
        '<div class="cwho" id="cwho"></div><div class="cstate" id="cstate"></div></div>' +
        '<div class="clocal" id="clocal"><video id="clocalv" autoplay playsinline muted></video>' +
        '<span class="cnoff" id="cnoff">camera off</span></div>' +
        '<div class="cincoming" id="cincoming" hidden>' +
        '<button class="cbtn ok" data-cact="accept">' + icon('call') + '</button>' +
        '<button class="cbtn no" data-cact="decline">' + icon('close') + '</button></div>' +
        '<div class="cbar" id="cbar">' +
        '<button class="cbtn" data-cact="mute">' + icon('mic') + '</button>' +
        '<button class="cbtn" data-cact="cam" hidden>' + icon('camera') + '</button>' +
        '<button class="cbtn" data-cact="flip" hidden>' + icon('flip') + '</button>' +
        '<button class="cbtn hang" data-cact="hang">' + icon('call') + '</button>' +
        '<button class="cbtn" data-cact="mini">' + icon('chev') + '</button>' +
        '</div></div>'
    );
    document.body.appendChild(ui);
    ui.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cact]');
      if (!b) return;
      const act = b.dataset.cact;
      if (act === 'accept') accept();
      else if (act === 'decline') hang('declined');
      else if (act === 'hang') hang('ended');
      else if (act === 'mute') toggleMic();
      else if (act === 'cam') toggleCam();
      else if (act === 'flip') flip();
      else if (act === 'mini') setMini(!mini);
    });
    dragLocal();
    dragMini();
    return ui;
  }

  /* the little self view moves where he puts it, and stays there */
  function dragLocal() {
    const box = ui.querySelector('#clocal');
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false;
    box.addEventListener('pointerdown', (e) => {
      on = true;
      box.setPointerCapture(e.pointerId);
      const r = box.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
      box.classList.add('drag');
    });
    box.addEventListener('pointermove', (e) => {
      if (!on) return;
      const nx = Math.max(8, Math.min(window.innerWidth - box.offsetWidth - 8, ox + e.clientX - sx));
      const ny = Math.max(8, Math.min(window.innerHeight - box.offsetHeight - 8, oy + e.clientY - sy));
      box.style.left = nx + 'px';
      box.style.top = ny + 'px';
      box.style.right = 'auto';
      box.style.bottom = 'auto';
    });
    const end = () => { on = false; box.classList.remove('drag'); };
    box.addEventListener('pointerup', end);
    box.addEventListener('pointercancel', end);
  }

  /* the floating window: the whole call, shrunk, following his thumb */
  function dragMini() {
    let sx = 0, sy = 0, ox = 0, oy = 0, on = false, moved = 0;
    ui.addEventListener('pointerdown', (e) => {
      if (!mini) return;
      on = true; moved = 0;
      const r = ui.getBoundingClientRect();
      sx = e.clientX; sy = e.clientY; ox = r.left; oy = r.top;
    });
    ui.addEventListener('pointermove', (e) => {
      if (!on) return;
      moved += Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy);
      const nx = Math.max(6, Math.min(window.innerWidth - ui.offsetWidth - 6, ox + e.clientX - sx));
      const ny = Math.max(6, Math.min(window.innerHeight - ui.offsetHeight - 6, oy + e.clientY - sy));
      ui.style.left = nx + 'px';
      ui.style.top = ny + 'px';
      ui.style.right = 'auto';
      ui.style.bottom = 'auto';
    });
    const end = (e) => {
      if (on && moved < 6 && mini) setMini(false);
      on = false;
    };
    ui.addEventListener('pointerup', end);
    ui.addEventListener('pointercancel', () => { on = false; });
  }

  function setMini(on) {
    mini = on;
    if (!ui) return;
    ui.classList.toggle('mini', on);
    if (on) {
      ui.style.left = 'auto';
      ui.style.top = 'auto';
      ui.style.right = '12px';
      ui.style.bottom = 'calc(env(safe-area-inset-bottom, 0px) + 96px)';
    } else {
      ui.style.left = ''; ui.style.top = ''; ui.style.right = ''; ui.style.bottom = '';
    }
  }

  function paint() {
    if (!ui || !call) return;
    const person = call.person || { username: call.peer };
    const nm = (ctx.nickFor && ctx.nickFor(call.peer)) || person.display_name || person.username || call.peer;
    ui.querySelector('#cwho').textContent = nm;
    ui.querySelector('#cav').innerHTML = person.avatar_url
      ? '<img src="' + esc(person.avatar_url) + '" alt="">'
      : esc((nm || '?').trim().charAt(0).toUpperCase());
    const states = {
      ringing: call.role === 'caller' ? 'ringing' : 'incoming ' + call.kind + ' call',
      connecting: 'connecting',
      connected: 'connected',
      ended: 'call ended',
      declined: 'declined',
      missed: 'no answer',
      failed: 'could not connect',
    };
    ui.querySelector('#cstate').textContent = states[call.state] || '';
    const isVideo = call.kind === 'video';
    ui.classList.toggle('video', isVideo);
    ui.classList.toggle('live', call.state === 'connected');
    ui.querySelector('[data-cact=cam]').hidden = !isVideo;
    ui.querySelector('[data-cact=flip]').hidden = !isVideo;
    ui.querySelector('[data-cact=cam]').classList.toggle('off', !camOn);
    ui.querySelector('[data-cact=mute]').classList.toggle('off', !micOn);
    ui.querySelector('#cincoming').hidden = !(call.role === 'callee' && call.state === 'ringing');
    ui.querySelector('#cbar').hidden = call.role === 'callee' && call.state === 'ringing';
    ui.querySelector('#clocal').hidden = !isVideo || !camOn;
    ui.querySelector('#cnoff').hidden = camOn;
  }

  function setState(s) {
    if (!call) return;
    call.state = s;
    paint();
    if (s === 'connected' && !startedAt) {
      startedAt = Date.now();
      clearInterval(tick);
      tick = setInterval(() => {
        const secs = Math.floor((Date.now() - startedAt) / 1000);
        const el = ui && ui.querySelector('#cstate');
        if (el && call && call.state === 'connected') {
          el.textContent = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
        }
      }, 1000);
    }
  }

  /* ---- media --------------------------------------------------------- */
  async function getMedia(kind) {
    const want = kind === 'video' ? { audio: true, video: { facingMode: facing } } : { audio: true };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('this browser has no camera or microphone access');
    }
    return navigator.mediaDevices.getUserMedia(want);
  }

  function attachLocal(stream) {
    localStream = stream;
    const v = ui && ui.querySelector('#clocalv');
    if (v && stream) v.srcObject = stream;
  }

  function makePC() {
    const cfg = iceConfig();
    pc = new RTCPeerConnection(cfg);
    pc.onicecandidate = (e) => {
      if (e.candidate) ch && ch.send('ice', e.candidate.toJSON());
    };
    pc.ontrack = (e) => {
      const stream = (e.streams && e.streams[0]) || new MediaStream([e.track]);
      const r = ui.querySelector('#cremote');
      const a = ui.querySelector('#caudio');
      /* the partner's voice plays through the audio element only: a video
         element left unmuted plays it a second time, and iOS refuses to
         autoplay an unmuted element at all */
      if (r) { r.muted = true; if (r.srcObject !== stream) r.srcObject = stream; }
      if (a) { if (a.srcObject !== stream) a.srcObject = stream; }
      if (e.track && e.track.kind === 'video') {
        ui.classList.add('video');
        r.play().catch(() => {});
        setState('connected');
      }
      if (call) call.hasRemote = true;
    };
    pc.onconnectionstatechange = () => {
      const st = pc.connectionState;
      if (st === 'connected') setState('connected');
      if (st === 'failed') setState('failed');
    };
    if (localStream) for (const t of localStream.getTracks()) pc.addTrack(t, localStream);
    return pc;
  }

  async function sendOffer() {
    if (!pc || !ch) return;
    makingOffer = true;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    /* plain values only: an RTCSessionDescription is not something every
       transport can carry, and the broadcast channel is JSON under the hood */
    ch.send('offer', { sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp }, kind: call.kind });
    makingOffer = false;
  }

  async function handleOffer(payload) {
    if (!pc) makePC();
    await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
    for (const c of pendingIce) { try { await pc.addIceCandidate(c); } catch (e) {} }
    pendingIce = [];
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    ch.send('answer', { sdp: { type: pc.localDescription.type, sdp: pc.localDescription.sdp } });
  }

  async function handleAnswer(payload) {
    if (!pc) return;
    try {
      await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
      for (const c of pendingIce) { try { await pc.addIceCandidate(c); } catch (e) {} }
      pendingIce = [];
    } catch (e) {}
  }

  async function handleIce(payload) {
    const cand = new RTCIceCandidate(payload);
    if (pc && pc.remoteDescription && pc.remoteDescription.type) {
      try { await pc.addIceCandidate(cand); } catch (e) {}
    } else {
      pendingIce.push(cand);
    }
  }

  /* ---- the call itself ----------------------------------------------- */
  async function personFor(peer) {
    try {
      const rows = await ctx.api.profiles([peer]);
      return (rows && rows[0]) || { id: peer, username: peer };
    } catch (e) {
      return { id: peer, username: peer };
    }
  }

  function wireChannel() {
    ch.on('accept', () => { if (call.role === 'caller') sendOffer(); });
    ch.on('offer', (p) => handleOffer(p));
    ch.on('answer', (p) => handleAnswer(p));
    ch.on('ice', (p) => handleIce(p));
    ch.on('end', (p) => {
      if (!call) return;
      setState(p && p.reason === 'declined' ? 'declined' : 'ended');
      closeSoon();
    });
  }

  function closeSoon(ms = 1200) {
    setTimeout(teardown, ms);
  }

  async function start(peer, kind = 'audio') {
    if (call) {
      toast('you are already on a call');
      return;
    }
    const id = 'c-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    call = { id, peer, kind, role: 'caller', state: 'ringing' };
    call.person = await personFor(peer);
    overlay();
    paint();
    try {
      attachLocal(await getMedia(kind));
    } catch (e) {
      toast(e.message || 'no camera or microphone');
      teardown();
      return;
    }
    camOn = kind === 'video';
    micOn = true;
    /* the caller has to have its peer connection before the answer comes back:
       the offer is made from it the moment the other side accepts */
    makePC();
    paint();
    ch = openChannel(id);
    wireChannel();
    /* the row is what rings the other phone; the channel carries the media
       handshake once they answer */
    try {
      await client().from('calls').insert({ id, caller: ctx.me.id, callee: peer, kind, status: 'ringing' });
    } catch (e) {
      toast('could not place the call');
      teardown();
      return;
    }
    /* nobody answers: the caller is told, rather than ringing forever */
    ringTimeout = setTimeout(() => {
      if (call && call.id === id && call.state === 'ringing') {
        setState('missed');
        try { client().from('calls').update({ status: 'missed' }).eq('id', id); } catch (e) {}
        closeSoon(1200);
      }
    }, 45000);
  }

  async function incoming(row) {
    if (call) return; // already busy: a second ring is not answered here
    if (!row || !row.id || !row.caller) return;
    call = { id: row.id, peer: row.caller, kind: row.kind || 'audio', role: 'callee', state: 'ringing' };
    call.person = await personFor(row.caller);
    overlay();
    paint();
    ch = openChannel(row.id);
    wireChannel();
  }

  async function accept() {
    if (!call) return;
    setState('connecting');
    try {
      attachLocal(await getMedia(call.kind));
      camOn = call.kind === 'video';
      micOn = true;
    } catch (e) {
      toast(e.message || 'no camera or microphone');
      hang('failed');
      return;
    }
    makePC();
    paint();
    ch.send('accept', { kind: call.kind });
    try {
      await client().from('calls').update({ status: 'accepted' }).eq('id', call.id);
    } catch (e) {}
  }

  function hang(reason = 'ended') {
    if (!call) return;
    ch && ch.send('end', { reason });
    if (call.role === 'callee' && call.state === 'ringing') {
      setState('declined');
    } else {
      setState('ended');
    }
    const id = call.id;
    const status = reason === 'declined' ? 'declined' : 'ended';
    /* the builder is lazy: without the await nothing is sent at all */
    (async () => {
      try {
        await client().from('calls').update({ status }).eq('id', id);
      } catch (e) {}
    })();
    closeSoon(700);
  }

  function teardown() {
    clearTimeout(ringTimeout);
    ringTimeout = null;
    clearInterval(tick);
    tick = null;
    startedAt = 0;
    pendingIce = [];
    makingOffer = false;
    if (pc) {
      try { pc.close(); } catch (e) {}
      pc = null;
    }
    if (localStream) {
      for (const t of localStream.getTracks()) t.stop();
      localStream = null;
    }
    if (ch) {
      try { ch.close(); } catch (e) {}
      ch = null;
    }
    if (ui) {
      ui.remove();
      ui = null;
    }
    call = null;
    mini = false;
    facing = 'user';
    camOn = false;
    micOn = true;
  }

  function toggleMic() {
    if (!localStream) return;
    micOn = !micOn;
    for (const t of localStream.getAudioTracks()) t.enabled = micOn;
    paint();
  }

  function toggleCam() {
    if (!localStream) return;
    const vids = localStream.getVideoTracks();
    if (!vids.length) return;
    camOn = !camOn;
    for (const t of vids) t.enabled = camOn;
    paint();
  }

  /* flipping swaps the camera under the same sender, so the other side keeps
     the same track and the call does not renegotiate */
  async function flip() {
    if (!localStream || call.kind !== 'video') return;
    facing = facing === 'user' ? 'environment' : 'user';
    try {
      const next = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing } });
      const track = next.getVideoTracks()[0];
      const sender = pc && pc.getSenders().find((s) => s.track && s.track.kind === 'video');
      if (sender && track) await sender.replaceTrack(track);
      for (const t of localStream.getVideoTracks()) { localStream.removeTrack(t); t.stop(); }
      localStream.addTrack(track);
      const v = ui.querySelector('#clocalv');
      if (v) v.srcObject = localStream;
      track.enabled = camOn;
      paint();
    } catch (e) {
      toast('could not switch the camera');
    }
  }

  /* ---- hearing a ring ------------------------------------------------ */
  function listen() {
    /* a test harness can hand in its own ring feed, the same way it hands in
       the channel, so two tabs on one machine can ring each other */
    if (window.__hushSignal && typeof window.__hushSignal.onRing === 'function') {
      window.__hushSignal.onRing((row) => incoming(row));
      return;
    }
    try {
      const c = client().channel('hush-calls-' + ctx.me.id);
      c.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls', filter: 'callee=eq.' + ctx.me.id }, (p) => {
        const row = p && p.new;
        if (row && row.status === 'ringing') incoming(row);
      });
      c.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls', filter: 'callee=eq.' + ctx.me.id }, (p) => {
        const row = p && p.new;
        if (!row || !call || row.id !== call.id) return;
        if (call.state === 'ringing' && (row.status === 'ended' || row.status === 'missed')) {
          setState('missed');
          closeSoon(900);
        }
        if (call.state === 'ringing' && row.status === 'declined') {
          setState('declined');
          closeSoon(900);
        }
      });
      c.subscribe();
      ring = c;
    } catch (e) {
      /* no realtime: calls can still be placed, they just cannot be received
         while the app is open on the other side */
    }
  }

  return {
    start,
    incoming,
    listen,
    hang,
    get busy() { return !!call; },
    get state() { return call ? call.state : null; },
    _teardown: teardown,
  };
}
