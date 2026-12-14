/* =========================================================
   +Dopamina · Pestaña "Dopi" — UI interactiva de la mascota compartida.
   Script clásico (sin imports): app.js le pasa Firestore y utilidades.
     MascotaUI.init({ role, partner, displayName, parejaId, people, fb, push, toast })
     MascotaUI.stop()                    al cerrar sesión
     MascotaUI.show()                    al abrir la pestaña
     MascotaUI.reward(kind)              diary | photoCheck | poke
     MascotaUI.weekly(weekKey, racha)    premio de racha semanal (1 vez/semana)
     MascotaUI.react('poke'|'photo')     reacción visual
   fb = { db, doc, collection, runTransaction, updateDoc, onSnapshot }
   Requiere dopi.js y pet-logic.js cargados antes.

   Interacción (estilo Pou):
     · Comer / Jugar / Arropar / Sorpresa: arrastra el objeto hasta Dopi
       (o tócalo y vuela solo).
     · Limpiar: arrastra la esponja y frota; la suciedad se va y salen burbujas.
     · Caricia: desliza el dedo sobre Dopi (siempre disponible).
     · Tocar a Dopi: cosquillas.
   ========================================================= */
(function (root) {
  'use strict';

  var L = root.PetLogic, D = root.Dopi;
  var ctx = null, state = null, unsub = null, timer = null;
  var acting = false, busy = false, wired = false, svg = null;
  var shopSlot = 'food', shopSel = null, shopKey = '';
  var mode = null, scrub = 0, lastDirt = 0, drag = null, reactCls = '';
  var cleanStep = 0, stepProg = 0, foam = 0, wet = 0, washedUntil = 0;   // baño en 3 pasos

  var RUB_DIST = 240;     // píxeles de caricia para que cuente

  var ICON = {
    feed: 'M4 11h16a8 8 0 0 1-16 0ZM9 3.5c0 1.5 1.5 1.5 1.5 3M13.5 3.5c0 1.5 1.5 1.5 1.5 3',
    play: 'M12 20a8 8 0 1 0 0-16a8 8 0 0 0 0 16ZM4.5 9.5c5 1 10 1 15 0M12 4c-2.5 4-2.5 12 0 16',
    pet: 'M7 13V7a1.5 1.5 0 0 1 3 0v4M10 11V5a1.5 1.5 0 0 1 3 0v6M13 11V6a1.5 1.5 0 0 1 3 0v6M16 12V9a1.5 1.5 0 0 1 3 0v5c0 4-3 7-7 7h-1c-3 0-5-2-6-4l-2-4a1.5 1.5 0 0 1 2.6-1.5L7 13',
    clean: 'M12 3C12 3 6 10 6 14a6 6 0 0 0 12 0c0-4-6-11-6-11ZM9.5 15a2.5 2.5 0 0 0 2.5 2.5',
    sleep: 'M19 14.5A7.5 7.5 0 1 1 9.5 5a6 6 0 0 0 9.5 9.5ZM17 4v3M15.5 5.5h3',
    surprise: 'M4 10h16v10H4ZM3 7h18v3H3ZM12 7v13M12 7C10.5 3.5 6.5 4 7.5 6.5M12 7c1.5-3.5 5.5-3 4.5-.5'
  };
  var ACT_ORDER = ['feed', 'play', 'pet', 'clean', 'sleep', 'surprise'];
  var SHORT = { feed: 'Comer', play: 'Jugar', pet: 'Caricia', clean: 'Bañar', sleep: 'Arropar', surprise: 'Sorpresa' };
  // reacciones de Dopi a cada comida: al acercarla (hover) y al comerla (eat)
  var FOOD_REACT = {
    apple:      { hover: 'hungry', cls: 'pet-r-nod',    say: ['¡ñam!', '🍎 ¡crujiente!'],   eat: 'eat',   burst: ['😋', '✨', '💗'] },
    strawberry: { hover: 'love',   cls: 'pet-r-sway',   say: ['mmm 🍓', '¡qué rica!'],       eat: 'love',  burst: ['💗', '🍓', '✨'] },
    cookie:     { hover: 'drool', cls: 'pet-r-wiggle', say: ['¡galleta!', '🍪 ¡dame!'],     eat: 'eat',   burst: ['🍪', '✨', '😋'] },
    pizza:      { hover: 'drool',  cls: 'pet-r-jump',   say: ['¡¡PIZZA!!', '🤤 ¡ay!'],       eat: 'party', burst: ['🍕', '🎉', '💗'] },
    cake:       { hover: 'amazed', cls: 'pet-r-jump',   say: ['¡¡TARTA!!', '🤩 ¡oh!'],       eat: 'love',  burst: ['🍰', '💗', '🎉'] }
  };
  var COLORS = { hunger: '#F5A524', mood: '#E0508A', energy: '#17A493', love: '#B04E9A', clean: '#4C9FD6' };
  var TITLES = { happy: 'Está contenta', hungry: 'Tiene hambre', sleepy: 'Durmiendo', sad: 'Os echa de menos', love: 'Está enamorada', sick: 'Está apagadita' };
  var SLOTS = [['food', 'Comida'], ['toy', 'Juguetes'], ['hat', 'Gorros'], ['face', 'Gafas'], ['neck', 'Cuello'], ['room', 'Cuarto']];
  var ROOM_SWATCH = { cozy: ['#F7E3DA', '#E7C3AE'], beach: ['#BFE7F1', '#F1DDB0'], garden: ['#CFE8C4', '#9DCB86'], attic: ['#E8CDB4', '#C99B76'] };

  var BLANKET = '<svg viewBox="0 0 48 36" width="52" height="40" aria-hidden="true"><rect x="2" y="4" width="44" height="28" rx="8" fill="#F6A9C6" stroke="#5A1E33" stroke-width="2.5"/><path d="M15 5v26M27 5v26M39 5v26" stroke="#17A493" stroke-width="3"/></svg>';
  var TOWEL = '<svg viewBox="0 0 48 36" width="52" height="40" aria-hidden="true"><rect x="3" y="5" width="42" height="26" rx="5" fill="#9ADBEF" stroke="#1F4E63" stroke-width="2.5"/><path d="M13 5v26M35 5v26" stroke="#fff" stroke-width="3.5"/><path d="M3 31c4 3 8 3 12 0s8-3 12 0 8 3 12 0" stroke="#1F4E63" stroke-width="2" fill="none"/></svg>';
  var STEPS = [
    { key: 'soap',  tool: '{{esponja:44}}',  label: 'Enjabonar', ms: 5000, mood: 'pet',   hint: 'Enjabona a Dopi con la esponja 🫧' },
    { key: 'rinse', tool: '{{ducha:44}}',  label: 'Aclarar',   ms: 5000, mood: 'party', hint: 'Aclara el jabón con la ducha 🚿' },
    { key: 'dry',   tool: TOWEL, label: 'Secar',     ms: 5000, mood: 'love',  hint: 'Sécala con la toalla ☁️' }
  ];
  var TOOLS = {
    feed: null,   // dinámico: según la despensa
    play: null,   // dinámico: juguetes que tenéis
    sleep: [BLANKET],
    surprise: ['{{regalo:44}}'],
    clean: []
  };
  var HINT = {
    feed: 'Arrastra la comida hasta Dopi 🍽️',
    play: 'Elige un juguete para jugar 🎲',
    sleep: 'Arrastra la manta sobre Dopi',
    surprise: 'Entrégale el regalo a Dopi',
    clean: '',
    pet: 'Acaricia a Dopi frotando de lado a lado ✨ hasta que salga un corazón'
  };
  // manchas: x, y, radio, umbral de suciedad (0-100) a partir del cual aparecen
  var DIRT = [[78, 100, 9, 4], [124, 132, 7, 10], [62, 140, 8, 16], [112, 82, 6, 22], [142, 112, 8, 28], [92, 152, 7, 34], [100, 120, 10, 40],
    [70, 120, 7, 46], [130, 98, 7, 52], [88, 78, 6, 58], [118, 150, 8, 64], [74, 156, 7, 70], [104, 100, 9, 76], [136, 142, 7, 82], [96, 138, 11, 88]];
  // espuma: círculos repartidos por el cuerpo (umbral 0-1 según cuánta espuma hay)
  var FOAM = (function () {
    var out = [], seed = 7;
    function rnd() { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; }
    for (var i = 0; i < 26; i++) {
      var a = rnd() * Math.PI * 2, rr = Math.sqrt(rnd());
      out.push([Math.round(100 + Math.cos(a) * 44 * rr), Math.round(122 + Math.sin(a) * 52 * rr), 8 + Math.round(rnd() * 8), +(i / 26 * 0.92).toFixed(2)]);
    }
    return out;
  })();
  // desorden del cuarto: [html, left%, top%, umbral de suciedad]
  var MESS = [
    ['<i class="mess-stain" style="width:64px;height:48px"></i>', 47, 20, 34], ['<i class="mess-stain" style="width:46px;height:36px"></i>', 73, 52, 46],
    ['<i class="mess-stain" style="width:80px;height:56px"></i>', 56, 40, 60], ['<i class="mess-stain" style="width:38px;height:30px"></i>', 84, 18, 72],
    ['<i class="mess-mud" style="width:70px;height:20px"></i>', 16, 84, 14], ['<i class="mess-mud" style="width:56px;height:16px"></i>', 78, 76, 28],
    ['<i class="mess-mud" style="width:90px;height:24px"></i>', 40, 90, 42], ['<i class="mess-mud" style="width:50px;height:15px"></i>', 66, 88, 54],
    ['<span class="mess-it" style="transform:rotate(-14deg)">{{huellas:26}}</span>', 22, 74, 12], ['<span class="mess-it" style="transform:rotate(12deg)">{{huellas:26}}</span>', 30, 82, 20],
    ['<span class="mess-it" style="transform:rotate(-8deg)">{{huellas:26}}</span>', 72, 82, 32],
    ['<span class="mess-it big">{{calcetin:34}}</span>', 14, 70, 38], ['<span class="mess-it big">{{platano:34}}</span>', 84, 86, 50], ['<span class="mess-it big">{{lata:34}}</span>', 28, 90, 58],
    ['<span class="mess-it big">{{pizza:34}}</span>', 62, 94, 66], ['<span class="mess-it big">{{papelera:36}}</span>', 90, 66, 76],
    ['<span class="mess-fly f1">{{mosca:24}}</span>', 38, 44, 62], ['<span class="mess-fly f2">{{mosca:24}}</span>', 62, 48, 74], ['<span class="mess-fly f3">{{mosca:24}}</span>', 50, 36, 86]
  ];

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(ms) { var m = Math.ceil(ms / 60000); return m >= 60 ? Math.round(m / 60) + ' h' : m + ' min'; }
  var CH = '<svg class="dp-ic dp-mn-s16 dp-mn-nb dp-ch" aria-hidden="true"><use href="#ic-chispa"/></svg>';
  function toast(msg) { if (ctx && ctx.toast) ctx.toast(noEmo(msg)); }
  function visible() { var t = $('tab-mascota'); return !!(t && t.classList.contains('active')); }
  function curState() { return state || L.newState(Date.now()); }
  function spOf(s) { return (s && s.species) || 'a'; }
  function hourMadrid(t) { return +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(new Date(t)); }
  function timeOfDay(t) { var h = hourMadrid(t); return h < 7 ? 'night' : h < 12 ? 'morning' : h < 19 ? 'day' : h < 22 ? 'evening' : 'night'; }
  // icono del sprite si existe (iconos2.svg); si no, el emoji de siempre
  function ico(id, fallback, px) {
    if (!id || !document.getElementById('ic-' + id)) return fallback || '';
    return '<svg class="dp-ic" style="--ic:' + (px || 34) + 'px" aria-hidden="true"><use href="#ic-' + id + '"/></svg>';
  }
  var EMO2IC = { '💗': 'carino', '✨': 'brillo', '😋': 'animo', '😊': 'animo', '😄': 'animo', '🤩': 'brillo', '⭐': 'estrella', '🎉': 'brillo', '🍓': 'fresa', '🍪': 'galleta', '🍕': 'pizza', '🍎': 'manzana', '🍰': 'tarta',
    '💤': 'energia', '🌙': 'energia', '🫧': 'limpieza', '💧': 'limpieza', '💦': 'limpieza', '☁️': 'limpieza', '💢': 'brillo', '🎁': 'regalo', '🕷️': 'arana', '🍖': 'hambre', '⚡': 'energia', '🧽': 'esponja', '🚿': 'ducha',
    '🐾': 'huellas', '🧦': 'calcetin', '🍌': 'platano', '🥫': 'lata', '🗑️': 'papelera', '🪰': 'mosca', '⚽': 'pelota' };
  var EMO_RE = /(?![\u2713\u2715\u2726])[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\uFE0F]/gu;
  function noEmo(t) { return String(t == null ? '' : t).replace(EMO_RE, '').replace(/\s{2,}/g, ' ').replace(/\s+([.,!?])/g, '$1').trim(); }
  function emoIc(ch, px) { var id = EMO2IC[ch]; return id ? ico(id, '', px) : ''; }
  function tok(h) { return String(h).replace(/\{\{(\w[\w-]*):?(\d*)\}\}/g, function (m, id, px) { return ico(id, '', +px || 30); }); }
  var NEED_IC_ID2 = { hunger: 'comida', mood: 'animo', energy: 'energia', love: 'carino', clean: 'limpieza' };
  var NEED_IC_ID = { hunger: 'hambre', mood: 'animo', energy: 'energia', love: 'carino', clean: 'limpieza' };
  function needIco(k, px) { return ico(NEED_IC_ID[k], '', px || 22); }
  function recordsOf(toyId) {
    var rec = (curState().records || {})[toyId] || {}, me = ctx.role, other = ctx.people.filter(function (p) { return p.uid !== me; })[0];
    return { me: rec[me] || 0, partner: other ? (rec[other.uid] || 0) : 0, partnerName: other ? other.name : '' };
  }
  function nameOf(uid) { var p = ctx.people.filter(function (x) { return x.uid === uid; })[0]; return p ? p.name : 'Alguien'; }

  function ensureSvg() {
    var holder = $('pet-holder');
    if (!holder) return null;
    if (!svg || !holder.contains(svg)) {
      var s = curState();
      holder.innerHTML = D.svg({ species: spOf(s), stage: s.stage, mood: 'happy', mix: s.harmony.mix }) +
        '<svg class="pet-dirt" viewBox="0 0 200 200" aria-hidden="true">' + DIRT.map(function (d) {
          return '<g class="pet-spot" data-thr="' + d[3] + '" opacity="0"><ellipse cx="' + d[0] + '" cy="' + d[1] + '" rx="' + d[2] + '" ry="' + (d[2] * 0.75) + '" fill="#8A6A3F" opacity=".55"/>' +
            '<circle cx="' + (d[0] + d[2] * 0.6) + '" cy="' + (d[1] - d[2] * 0.5) + '" r="' + (d[2] * 0.35) + '" fill="#6E8A4A" opacity=".6"/></g>';
        }).join('') + FOAM.map(function (f) {
          return '<g class="pet-foamb" data-thr="' + f[3] + '" opacity="0"><circle cx="' + f[0] + '" cy="' + f[1] + '" r="' + f[2] + '" fill="#fff" stroke="#BFE6F5" stroke-width="1.6"/>' +
            '<circle cx="' + (f[0] - f[2] * 0.3) + '" cy="' + (f[1] - f[2] * 0.32) + '" r="' + (f[2] * 0.22) + '" fill="#DFF4FC"/></g>';
        }).join('') + '</svg>';
      svg = holder.querySelector('.dopi');
      if (D.live) D.live(svg);
    }
    ensureMess();
    return svg;
  }
  function ensureMess() {
    var room = $('pet-room'); if (!room || room.querySelector('.pet-mess')) return;
    var m = document.createElement('div'); m.className = 'pet-mess'; m.setAttribute('aria-hidden', 'true');
    m.innerHTML = '<div class="mess-haze"></div>' + MESS.map(function (x) {
      return '<div class="mess-spot" data-thr="' + x[3] + '" style="left:' + x[1] + '%;top:' + x[2] + '%;opacity:0">' + tok(x[0]) + '</div>';
    }).join('');
    room.insertBefore(m, $('pet-holder'));
    var fb = document.createElement('div'); fb.className = 'pet-foodbar'; fb.id = 'pet-foodbar'; fb.hidden = true;
    fb.innerHTML = '<span class="pfb-ico">' + ico('hambre', '', 24) + '</span><div class="pfb-track"><i class="pfb-prev"></i><i class="pfb-fill"></i></div><b class="pfb-num">0</b>';
    room.appendChild(fb);
    var pd = document.createElement('div'); pd.className = 'pet-puddle'; pd.setAttribute('aria-hidden', 'true');
    room.insertBefore(pd, $('pet-holder'));
  }


  /* ---------- barra de comida (estilo Pokémon GO) ---------- */
  var barHunger = 0;
  function hungerNow() { return L.decay(curState(), Date.now()).hunger; }
  function moodNow() { return L.decay(curState(), Date.now()).mood; }
  function barKey() { return mode === 'play' ? 'mood' : 'hunger'; }
  function updateFoodBar(val, gain) {
    var fb = $('pet-foodbar'); if (!fb) return;
    var show = mode === 'feed' || mode === 'play';
    fb.hidden = !show;
    if (!show) return;
    var kind = barKey();
    fb.classList.toggle('is-mood', kind === 'mood');
    fb.querySelector('.pfb-ico').innerHTML = ico(kind === 'mood' ? 'animo' : 'hambre', '', 24);
    if (val != null) barHunger = val; else barHunger = L.decay(curState(), Date.now())[kind];
    var g = gain || 0;
    fb.querySelector('.pfb-fill').style.width = barHunger + '%';
    var pv = fb.querySelector('.pfb-prev');
    pv.style.width = Math.min(100, barHunger + g) + '%'; pv.style.opacity = g ? '1' : '0';
    fb.querySelector('.pfb-num').textContent = g ? barHunger + ' → ' + Math.min(100, barHunger + g) : String(barHunger);
    fb.classList.toggle('is-full', kind === 'hunger' && barHunger >= L.FULL_AT);
  }
  function barPop(n) {
    var fb = $('pet-foodbar'), room = $('pet-room'); if (!fb || !room || fb.hidden || !n) return;
    var el = document.createElement('span'); el.className = 'pfb-pop'; el.textContent = '+' + n;
    var rc = room.getBoundingClientRect(), bc = fb.getBoundingClientRect();
    el.style.left = (bc.left - rc.left + bc.width * 0.55) + 'px'; el.style.top = (bc.top - rc.top + bc.height + 4) + 'px';
    room.appendChild(el); setTimeout(function () { el.remove(); }, 1100);
    fb.classList.remove('is-bump'); void fb.offsetWidth; fb.classList.add('is-bump');
  }
  var feedKey = '';
  function renderFeedTray() {
    var tray = $('pet-tray'); if (!tray) return;
    var food = L.foodOf(curState());
    var list = L.FOODS.filter(function (f) { return (food[f.id] || 0) > 0; });
    var key = JSON.stringify(list.map(function (f) { return [f.id, food[f.id]]; }));
    if (key === feedKey && !tray.hidden) return;
    feedKey = key;
    tray.className = 'pet-tray is-food';
    if (!list.length) {
      tray.innerHTML = '<div class="pet-empty">Sin comida en la despensa<button type="button" data-go-shop="1">Ir a la tienda</button></div>';
    } else {
      tray.innerHTML = list.map(function (f) {
        return '<div class="pet-tool-wrap"><button class="pet-tool" data-food="' + f.id + '" aria-label="' + esc(f.name) + ', quedan ' + food[f.id] + '"><span class="pet-emoji">' + ico(f.ic, f.emoji, 40) + '</span><b class="pet-count">×' + food[f.id] + '</b></button>' +
          '<span class="pet-tool-lbl">' + esc(f.name) + '</span></div>';
      }).join('');
    }
    tray.hidden = false;
  }

  function updateDirt(clean) {
    if (clean != null) lastDirt = 100 - (washedUntil > Date.now() ? 100 : clean);
    washVisuals();
    var k = 1 - scrub, i, thr;
    var spots = document.querySelectorAll('#pet-holder .pet-spot');
    for (i = 0; i < spots.length; i++) {
      thr = +spots[i].getAttribute('data-thr');
      spots[i].setAttribute('opacity', (Math.max(0, Math.min(1, (lastDirt - thr) / 10)) * k).toFixed(2));
    }
    var fb = document.querySelectorAll('#pet-holder .pet-foamb');
    for (i = 0; i < fb.length; i++) {
      thr = +fb[i].getAttribute('data-thr');
      fb[i].setAttribute('opacity', Math.max(0, Math.min(1, (foam - thr) / 0.08)).toFixed(2));
    }
    var ms = document.querySelectorAll('#pet-room .mess-spot');
    for (i = 0; i < ms.length; i++) {
      thr = +ms[i].getAttribute('data-thr');
      ms[i].style.opacity = (Math.max(0, Math.min(1, (lastDirt - thr) / 12)) * k).toFixed(2);
    }
    var haze = document.querySelector('#pet-room .mess-haze');
    if (haze) haze.style.opacity = (Math.max(0, Math.min(1, (lastDirt - 15) / 70)) * k).toFixed(2);
    var h = $('pet-holder'), pd = document.querySelector('#pet-room .pet-puddle');
    if (h) h.classList.toggle('is-wet', wet > 0.15);
    if (pd) pd.style.opacity = Math.min(1, wet * 1.2).toFixed(2), pd.style.transform = 'translateX(-50%) scaleX(' + (0.5 + wet * 0.5).toFixed(2) + ')';
  }
  // reparte el progreso del baño en suciedad / espuma / mojado
  function washVisuals() {
    if (mode !== 'clean') { scrub = 0; foam = 0; wet = 0; return; }
    scrub = (cleanStep + stepProg) / 3;
    foam = cleanStep === 0 ? stepProg : cleanStep === 1 ? 1 - stepProg : 0;
    wet = cleanStep === 0 ? 0 : cleanStep === 1 ? stepProg : 1 - stepProg;
  }

  /* ---------- pintado ---------- */
  function render() {
    if (!ctx) return;
    var s = curState(), t = Date.now();
    var r = L.resolveMood(s, t, ctx.people);
    var dot = $('pet-tab-dot');
    if (dot) dot.hidden = !(r.mood === 'hungry' || r.mood === 'sad' || r.mood === 'sick');
    if (!visible()) return;

    var n = L.decay(s, t), day = s.days && s.days[L.dayId(t)];
    ensureSvg();
    if (!acting) D.set(svg, { mood: r.mood });
    D.set(svg, { species: spOf(s), stage: s.stage, mix: s.harmony.mix, share: s.harmony.share, hat: s.equipped.hat, face: s.equipped.face, neck: s.equipped.neck });
    updateDirt(n.clean);
    if (!game) updateFoodBar(mode === 'play' ? n.mood : n.hunger);
    if (mode === 'feed' && !drag) renderFeedTray();
    if (mode === 'play' && !game) renderPlayTray();

    var room = $('pet-room');
    room.setAttribute('data-time', timeOfDay(t));
    room.setAttribute('data-room', s.equipped.room || 'cozy');
    $('pet-stage').textContent = D.STAGES[s.stage];
    var nm = $('pet-name'); if (nm) nm.textContent = s.name || 'Dopi';
    if (s.nameSet === false && !pickerOpen) openEggPicker('start');
    $('pet-points').innerHTML = CH + ' ' + s.points;
    var team = $('pet-team');
    team.className = 'chip ' + (day && day.team ? 'chip-gold' : 'chip-plain');
    team.textContent = day && day.team ? 'Hoy los dos · XP ×1,5' : 'Falta uno hoy';
    var reason = r.reason;
    if (r.mood === 'happy' && n.clean < 30) reason = 'Necesita un bañito';
    $('pet-mood-title').textContent = TITLES[r.mood] || '';
    $('pet-mood-reason').textContent = reason === $('pet-mood-title').textContent ? '' : reason;

    // progreso hacia la siguiente fase
    var pr = L.progress(s), prog;
    pr.pct = Math.max(0, Math.min(100, pr.pct));
    if (s.stage >= L.STAGE_MAX) {
      prog = '<div class="eyebrow">Evolución</div><div class="pet-prog-text">Ha llegado a su forma final: <b>' + D.STAGES[L.STAGE_MAX] + '</b></div>' +
        (s.cycleAsked ? '' : '<div class="pet-cycle"><p>¿Seguís con ' + esc(s.name || 'Dopi') + ' o empezáis un ciclo nuevo con otro huevo? ' + esc(s.name || 'Dopi') + ' pasaría al álbum y podréis recuperarla con chispas.</p>' +
          '<div class="pet-cycle-btns"><button type="button" class="pc-keep" data-cycle="keep">Seguir con ella</button><button type="button" class="pc-new" data-cycle="new">' + ico('ciclo', '', 18) + ' Ciclo nuevo</button></div></div>');
    } else {
      var falta = [];
      if (pr.xpLeft > 0) falta.push(pr.xpLeft + ' XP');
      if (pr.teamLeft > 0) falta.push(pr.teamLeft + (pr.teamLeft === 1 ? ' día' : ' días') + ' cuidándola los dos');
      prog = '<div class="eyebrow">Fase ' + s.stage + ' de ' + L.STAGE_MAX + ' · hacia «' + D.STAGES[s.stage + 1] + '»</div>' +
        '<div class="dp-nb dp-nb-fino dp-nb-prog" style="--v:' + (pr.pct / 100) + ';--c:var(--d-oro-2)" role="progressbar" aria-label="Progreso de evolución" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pr.pct + '"><div class="dp-nb-pista"><i class="dp-nb-rel"></i></div></div>' +
        '<div class="pet-prog-text">' + (s.evolvePending ? 'Lista para evolucionar, pero primero tiene que recuperarse' : (falta.length ? 'Falta: ' + falta.join(' y ') : '¡Casi!')) + '</div>';
    }
    $('pet-progress').innerHTML = prog;

    renderLives(s, t);
    $('pet-needs').innerHTML = L.NEEDS.map(function (k) {
      var v = n[k], cls = 'dp-nb dp-nb-' + NEED_IC_ID2[k] + (v < 12 ? ' is-critico' : v < 30 ? ' is-bajo' : '');
      return '<div class="need"><div class="need-top"><span>' + L.NEED_LABEL[k] + '</span><b>' + v + '</b></div>' +
        '<div class="' + cls + '" style="--v:' + (v / 100) + '" role="progressbar" aria-label="' + L.NEED_LABEL[k] + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + v + '">' +
        '<svg class="dp-ic dp-nb-ic" viewBox="0 0 48 48" aria-hidden="true"><use href="#ic-nec-' + NEED_IC_ID2[k] + '"/></svg><div class="dp-nb-pista"><i class="dp-nb-rel"></i></div></div></div>';
    }).join('');
    renderAlbum(s);

    $('pet-acts').innerHTML = ACT_ORDER.map(function (k) {
      var left = L.cooldownLeft(s, ctx.role, k, t), cd = L.ACTIONS[k].cd;
      var cls = 'act' + (left ? ' is-cooling' : '') + (k === 'surprise' && !left ? ' is-special' : '') + (mode === k ? ' is-active' : '');
      return '<button class="' + cls + '" data-act="' + k + '" aria-label="' + L.ACTIONS[k].label + (left ? ', disponible en ' + fmt(left) : '') + '">' +
        '<span class="act-btn"><span class="act-ring" style="--cd:' + Math.round(left / (cd || 1) * 100) + '"></span><svg viewBox="0 0 24 24" aria-hidden="true"><path class="ico" d="' + ICON[k] + '"/></svg></span>' +
        '<span class="act-label">' + SHORT[k] + '</span><span class="act-time">' + (left ? 'en ' + fmt(left) : 'listo') + '</span></button>';
    }).join('');

    var lines = ctx.people.map(function (p) { var la = s.lastAction && s.lastAction[p.uid]; return la ? { uid: p.uid, type: la.type, at: la.at } : null; })
      .filter(Boolean).sort(function (a, b) { return b.at - a.at; });
    $('pet-log').innerHTML = '<div class="eyebrow">Últimos cuidados</div>' + (lines.length ? lines.map(function (e) {
      return '<div><span class="dot ' + (e.uid === ctx.people[0].uid ? 'dot-a' : 'dot-b') + '"></span><span>' +
        esc(L.logLine(nameOf(e.uid), e.type, e.at, t).split(' · ')[0]) + '</span><time>' + L.ago(t - e.at) + '</time></div>';
    }).join('') : '<div>Todavía nadie ha cuidado de Dopi. ¡Empieza tú!</div>');

    renderShop(s);
  }

  function renderShop(s) {
    var key = JSON.stringify([s.points, s.owned, s.equipped, s.stage, shopSlot, shopSel, s.food, s.energy]);
    if (key === shopKey) return;
    shopKey = key;
    var tabs = SLOTS.map(function (x) {
      return '<button class="pet-slot' + (x[0] === shopSlot ? ' is-on' : '') + '" data-slot="' + x[0] + '">' + x[1] + '</button>';
    }).join('');
    if (shopSlot === 'food') {
      var fd = L.foodOf(s);
      var fitems = L.FOODS.map(function (f) {
        return '<button class="pet-item pet-fooditem' + (shopSel === f.id ? ' is-sel' : '') + '" data-food-item="' + f.id + '">' +
          '<span class="pet-item-prev pet-foodemoji">' + ico(f.ic, f.emoji, 38) + '</span><span class="pet-item-name">' + esc(f.name) + '</span>' +
          '<span class="pet-item-tag">' + CH + ' ' + f.price + '</span><span class="pet-item-eff">+' + f.hunger + ' ' + ico('hambre', '', 14) + (f.mood >= 10 ? ' +' + f.mood + ' ' + ico('animo', '', 14) : '') + '</span><b class="pet-count">×' + (fd[f.id] || 0) + '</b></button>';
      }).join('');
      var sf = shopSel && L.foodById(shopSel), fbuy = '';
      if (sf) {
        var eff = '+' + sf.hunger + ' comida' + (sf.mood ? ' · +' + sf.mood + ' ánimo' : '') + (sf.love ? ' · +' + sf.love + ' cariño' : '');
        fbuy = '<div class="pet-buy pet-buy-food"><span>«' + esc(sf.name) + '» · ' + eff + '</span><span class="pet-buy-btns">' +
          [1, 5].map(function (q) {
            var cost = sf.price * q, ok = s.points >= cost;
            return '<button class="pet-buy-btn' + (ok ? '' : ' is-miss') + '" data-buy-food="' + sf.id + ':' + q + '"' + (ok ? '' : ' aria-disabled="true"') + '>×' + q + ' · ' + CH + ' ' + cost + '</button>';
          }).join('') + '</span></div>';
      }
      $('pet-shop').innerHTML = '<div class="eyebrow">Armario y tienda</div><div class="pet-slots">' + tabs + '</div><div class="pet-items">' + fitems + '</div>' + fbuy;
      return;
    }
    if (shopSlot === 'toy') {
      var titems = L.TOYS.map(function (t) {
        var own = L.toyOwned(s, t.id);
        return '<button class="pet-item pet-fooditem' + (own ? ' is-owned' : '') + (shopSel === t.id ? ' is-sel' : '') + '" data-toy-item="' + t.id + '">' +
          '<span class="pet-item-prev pet-foodemoji">' + ico(t.ic, t.emoji, 38) + '</span><span class="pet-item-name">' + esc(t.name) + '</span>' +
          '<span class="pet-item-tag">' + (own ? 'Tuyo' : CH + ' ' + t.price) + '</span><span class="pet-item-eff">' + esc(t.label) + ' · +' + t.mood + ' ' + ico('animo', '', 14) + '</span></button>';
      }).join('');
      var st2 = shopSel && L.toyById(shopSel), tbuy = '';
      if (st2) {
        var own2 = L.toyOwned(s, st2.id);
        var miss = st2.price - s.points;
        tbuy = '<div class="pet-buy pet-buy-food"><span>«' + esc(st2.name) + '» · ' + esc(st2.label) + ' · +' + st2.mood + ' ánimo · −' + st2.energy + ' energía</span>' +
          (own2 ? '<span class="pet-buy-miss">Ya lo tenéis · ¡a jugar!</span>' : miss > 0 ? '<span class="pet-buy-miss">Te faltan ' + miss + ' ' + CH + '</span>' : '<span class="pet-buy-btns"><button class="pet-buy-btn" data-buy-toy="' + st2.id + '">Comprar por ' + CH + ' ' + st2.price + '</button></span>') + '</div>';
      }
      $('pet-shop').innerHTML = '<div class="eyebrow">Armario y tienda</div><div class="pet-slots">' + tabs + '</div><div class="pet-items">' + titems + '</div>' + tbuy;
      return;
    }
    var items = L.SHOP.filter(function (i) { return i.slot === shopSlot; }).map(function (i) {
      var owned = s.owned.indexOf(i.id) >= 0, eq = s.equipped[i.slot] === i.id;
      var locked = !owned && i.stage && s.stage < i.stage;
      var prev;
      if (i.slot === 'room') {
        var c = ROOM_SWATCH[i.id] || ['#eee', '#ccc'];
        prev = '<span class="pet-swatch" style="background:linear-gradient(' + c[0] + ' 0 62%,' + c[1] + ' 62%)"></span>';
      } else {
        var o = { species: spOf(s), stage: 8, mood: 'happy', still: true }; o[i.slot] = i.id;
        prev = D.svg(o);
      }
      var label = eq ? 'Puesto' : owned ? 'Tuyo' : locked ? ico('candado', '', 14) + ' Fase ' + i.stage : CH + ' ' + i.price;
      return '<button class="pet-item' + (eq ? ' is-eq' : '') + (owned ? ' is-owned' : '') + (locked ? ' is-locked' : '') + (shopSel === i.id ? ' is-sel' : '') +
        '" data-item="' + i.id + '"><span class="pet-item-prev">' + prev + '</span><span class="pet-item-name">' + esc(i.name) + '</span><span class="pet-item-tag">' + label + '</span></button>';
    }).join('');
    var sel = shopSel && L.SHOP.filter(function (i) { return i.id === shopSel; })[0];
    var buy = '';
    if (sel && s.owned.indexOf(sel.id) < 0) {
      var short = sel.price - s.points;
      buy = '<div class="pet-buy"><span>«' + esc(sel.name) + '»</span>' +
        (short > 0 ? '<span class="pet-buy-miss">Te faltan ' + short + ' ' + CH + '</span>' : '<button class="pet-buy-btn" data-buy="' + sel.id + '">Comprar por ' + CH + ' ' + sel.price + '</button>') + '</div>';
    }
    $('pet-shop').innerHTML = '<div class="eyebrow">Armario y tienda</div><div class="pet-slots">' + tabs + '</div><div class="pet-items">' + items + '</div>' + buy;
  }

  /* ---------- efectos ---------- */
  function floatPts(n) {
    var room = $('pet-room'); if (!room || !n) return;
    var el = document.createElement('span');
    el.className = 'float-pts'; el.innerHTML = '+' + n + ' ' + CH;
    el.style.left = '50%'; el.style.bottom = '170px';
    room.appendChild(el); setTimeout(function () { el.remove(); }, 1500);
  }
  function spawn(x, y, text, cls) {
    var room = $('pet-room'); if (!room) return;
    var rc = room.getBoundingClientRect();
    var el = document.createElement('span');
    el.className = 'pet-fx ' + (cls || ''); var _ic = emoIc(text, 30); if (_ic) el.innerHTML = _ic; else el.textContent = noEmo(text);
    el.style.left = (x - rc.left) + 'px'; el.style.top = (y - rc.top) + 'px';
    room.appendChild(el); setTimeout(function () { el.remove(); }, 1100);
  }
  function bounce() {
    var h = $('pet-holder'); if (!h) return;
    h.classList.remove('pet-bounce'); void h.offsetWidth; h.classList.add('pet-bounce');
    setTimeout(function () { h.classList.remove('pet-bounce'); }, 600);
  }
  function inBody(x, y) {
    if (!svg) return false;
    var r = svg.getBoundingClientRect();
    return x > r.left + r.width * 0.15 && x < r.right - r.width * 0.15 && y > r.top + r.height * 0.18 && y < r.bottom;
  }

  /* chispas estilo Pokémon GO + anillo de progreso de la caricia */
  var SPARK_COLORS = ['#FFD54A', '#FF8FB8', '#7FE3D3', '#FFFFFF', '#FFB347'];
  function sparks(x, y, n) {
    var room = $('pet-room'); if (!room) return;
    var rc = room.getBoundingClientRect();
    for (var i = 0; i < n; i++) {
      var el = document.createElement('span');
      var a = Math.random() * Math.PI * 2, d = 26 + Math.random() * 34;
      el.className = 'pet-spark' + (Math.random() < 0.35 ? ' is-dot' : '');
      el.textContent = el.className.indexOf('is-dot') > -1 ? '' : '✦';
      el.style.left = (x - rc.left) + 'px'; el.style.top = (y - rc.top) + 'px';
      el.style.setProperty('--dx', Math.round(Math.cos(a) * d) + 'px');
      el.style.setProperty('--dy', Math.round(Math.sin(a) * d - 8) + 'px');
      el.style.color = SPARK_COLORS[Math.floor(Math.random() * SPARK_COLORS.length)];
      el.style.fontSize = (10 + Math.floor(Math.random() * 10)) + 'px';
      room.appendChild(el);
      (function (e) { setTimeout(function () { e.remove(); }, 750); })(el);
    }
  }
  function ringShow(on) {
    var room = $('pet-room'); if (!room) return null;
    var r = room.querySelector('.pet-ring');
    if (!on) { if (r) r.remove(); return null; }
    if (r) return r;
    var h = $('pet-holder'), rc = room.getBoundingClientRect(), hc = h.getBoundingClientRect();
    r = document.createElement('div'); r.className = 'pet-ring';
    r.innerHTML = '<svg viewBox="0 0 100 100"><circle class="pr-bg" cx="50" cy="50" r="44"/><circle class="pr-fg" cx="50" cy="50" r="44" pathLength="100" stroke-dasharray="100" stroke-dashoffset="100"/></svg><span class="pr-ico">💗</span>';
    r.style.left = (hc.left - rc.left + hc.width / 2) + 'px'; r.style.top = (hc.top - rc.top + hc.height * 0.17) + 'px';
    room.appendChild(r); return r;
  }
  function ringSet(p) {
    var r = ringShow(true); if (!r) return;
    r.querySelector('.pr-fg').style.strokeDashoffset = String(100 - Math.round(p * 100));
    r.querySelector('.pr-ico').style.transform = 'translate(-50%,-50%) scale(' + (0.55 + p * 0.45).toFixed(2) + ')';
  }
  function bigHeart() {
    var room = $('pet-room'), h = $('pet-holder'); if (!room || !h) return;
    var rc = room.getBoundingClientRect(), hc = h.getBoundingClientRect();
    var el = document.createElement('div'); el.className = 'pet-bigheart'; el.innerHTML = ico('carino', '', 90);
    el.style.left = (hc.left - rc.left + hc.width / 2) + 'px'; el.style.top = (hc.top - rc.top + hc.height * 0.17) + 'px';
    room.appendChild(el); setTimeout(function () { el.remove(); }, 1500);
    sparks(hc.left + hc.width / 2, hc.top + hc.height * 0.4, 14);
  }
  function setTarget(on) { var room = $('pet-room'); if (room) room.classList.toggle('is-target', !!on); }

  function handleEvents(events) {
    (events || []).forEach(function (e) {
      if (e.kind === 'teamDay') toast('Día en equipo: +10 ✦ y XP ×1,5 hoy');
      if (e.kind === 'evolve') {
        toast('¡' + (curState().name || 'Dopi') + ' ha evolucionado! Ahora es ' + D.STAGES[e.stage]);
        if (svg) D.flash(svg, 'amazed', 3200);
        if (ctx.push) ctx.push(ctx.partner, '+Dopamina', '✨ ¡Dopi ha evolucionado! Ahora es ' + D.STAGES[e.stage], 'dopi-evolucion');
      }
      if (e.kind === 'life') toast('¡Día en equipo! Dopi recupera una vida (' + e.lives + ' de ' + L.LIVES_MAX + ')');
      if (e.kind === 'evolveWaiting') toast('Dopi quiere evolucionar, pero primero necesita cuidados 💗');
      if (e.kind === 'record') toast('Nuevo récord: ' + e.score + (e.pts ? ' · +' + e.pts + ' ✦' : '') + (e.beatPartner ? ' · ¡superas a ' + nameOf(ctx.people.filter(function (p) { return p.uid !== ctx.role; })[0].uid) + '!' : ''));
      if (e.reward === 'reunion') toast('¡Reencuentro con Dopi! +10 ✦');
    });
  }

  /* ---------- acciones (escritura en Firestore) ---------- */
  // Si al terminar un juego grande la acción de jugar falla (cansada, sin conexión, ocupada…), el récord se guarda aparte
  var RECS_KEY = 'dopi_records_pend';
  function pendRecs() { try { return JSON.parse(localStorage.getItem(RECS_KEY) || '[]'); } catch (e) { return []; } }
  function setPendRecs(l) { try { localStorage.setItem(RECS_KEY, JSON.stringify(l)); } catch (e) { } }
  function saveRecordOnly(toyId, score, quiet) {
    if (!ctx || !(score > 0)) return Promise.resolve();
    return L.PetStore.recordScore(ctx.fb, ctx.parejaId, ctx.role, toyId, score).then(function (r) {
      if (r && r.saved) {
        var rec = Object.assign({}, curState().records || {}); rec[toyId] = Object.assign({}, rec[toyId] || {}); rec[toyId][ctx.role] = r.score;
        state = Object.assign({}, curState(), { records: rec }); playKey = '';
        if (!quiet) toast('Nuevo récord guardado: ' + r.score);
        render();
      }
    }).catch(function () {
      var l = pendRecs().filter(function (x) { return !(x.toy === toyId && x.role === ctx.role && x.score <= score); });
      l.push({ toy: toyId, role: ctx.role, parejaId: ctx.parejaId, score: score }); setPendRecs(l);
      if (!quiet) toast('Sin conexión: tu récord de ' + score + ' se guardará en cuanto vuelva');
    });
  }
  function reintentarRecords() {
    var l = pendRecs().filter(function (x) { return ctx && x.role === ctx.role && x.parejaId === ctx.parejaId; });
    if (!l.length) return;
    setPendRecs(pendRecs().filter(function (x) { return !(ctx && x.role === ctx.role && x.parejaId === ctx.parejaId); }));
    l.forEach(function (x) { saveRecordOnly(x.toy, x.score, false); });
  }
  function commit(type, opts) {
    if (busy) { if (type === 'play' && opts && opts.score > 0) saveRecordOnly(opts.toy, opts.score); return; }
    busy = true;
    var before = type === 'feed' ? hungerNow() : type === 'play' ? moodNow() : 0;
    L.PetStore.act(ctx.fb, ctx.parejaId, ctx.people, ctx.role, type, opts).then(function (r) {
      busy = false;
      if (r.error && type === 'play' && opts && opts.score > 0 && r.error !== 'sin-juguete') saveRecordOnly(opts.toy, opts.score);
      if (r.error === 'muerta') { maybeDeath(curState()); return toast('Dopi se ha ido…'); }
      if (r.error === 'cooldown') return toast('Aún descansa de eso · vuelve en ' + fmt(r.left));
      if (r.error === 'cansada') return toast('Está muy cansada para jugar 😴 Déjala dormir un poco');
      if (r.error === 'sin-juguete') return toast('Ese juguete no lo tenéis aún');
      if (r.error === 'no-tiene-sueño') return toast('No tiene sueño todavía');
      if (r.error === 'sin-comida') { shopKey = ''; render(); return toast('Ya no te queda de eso · compra más en la tienda'); }
      if (r.error === 'lleno') return toast('No tiene hambre ahora mismo 😊');
      if (r.error) return toast('No se pudo completar. Inténtalo de nuevo');
      state = r.state;
      var ev = r.events.filter(function (e) { return e.kind === 'action'; })[0];
      if (ev) floatPts(ev.pts);
      var fr = type === 'feed' && opts && FOOD_REACT[opts.food];
      var mood = fr ? fr.eat : r.mood;
      if (type === 'play') mood = ['happy', 'play', 'love', 'party'][(ev && ev.stars) || 0];
      if (type === 'feed') barPop(Math.round(r.state.needs.hunger - before));
      if (type === 'play') { updateFoodBar(r.state.needs.mood); barPop(Math.round(r.state.needs.mood - before)); }
      if (r.ms && svg) { acting = true; D.flash(svg, mood, r.ms); setTimeout(function () { acting = false; render(); }, r.ms); }
      handleEvents(r.events);
      if (type === 'surprise' && ctx.push) ctx.push(ctx.partner, '+Dopamina', '🎁 ' + ctx.displayName + ' le ha dado un mimo sorpresa a Dopi', 'dopi-sorpresa');
      shopKey = ''; render();
      if (type === 'feed' && mode === 'feed') {          // se puede seguir dando de comer
        if (r.state.needs.hunger >= L.FULL_AT) { toast('Dopi está llena 😊'); setTimeout(function () { if (mode === 'feed') endMode(); }, 1800); }
        else renderFeedTray();
      }
    }).catch(function () { busy = false; if (type === 'play' && opts && opts.score > 0) saveRecordOnly(opts.toy, opts.score); else toast('Sin conexión. Inténtalo de nuevo'); });
  }

  /* ---------- modos de interacción ---------- */
  function renderCleanTray() {
    var tray = $('pet-tray');
    tray.innerHTML = STEPS.map(function (st, i) {
      var cls = 'pet-tool' + (i < cleanStep ? ' is-done' : i > cleanStep ? ' is-locked' : '');
      return '<div class="pet-tool-wrap"><button class="' + cls + '" data-step="' + i + '" aria-label="' + esc(st.label) + '"' + (i !== cleanStep ? ' aria-disabled="true"' : '') + '>' + tok(st.tool) + (i < cleanStep ? '<b class="pet-tick">✓</b>' : '') + '</button>' +
        '<span class="pet-tool-lbl">' + st.label + '</span></div>';
    }).join('');
    tray.hidden = false;
    $('pet-hint-text').textContent = noEmo(STEPS[cleanStep].hint);
  }
  function showHint(type) {
    var bar = $('pet-hintbar'), tray = $('pet-tray');
    tray.className = 'pet-tray';
    if (!type) { bar.hidden = true; tray.hidden = true; tray.innerHTML = ''; updateFoodBar(); return; }
    bar.hidden = false;
    if (type === 'clean') return renderCleanTray();
    if (type === 'feed') { feedKey = ''; $('pet-hint-text').textContent = noEmo(HINT.feed); return renderFeedTray(); }
    if (type === 'play') { playKey = ''; $('pet-hint-text').textContent = noEmo(HINT.play); return renderPlayTray(); }
    $('pet-hint-text').textContent = noEmo(HINT[type]);
    var tools = TOOLS[type];
    if (tools && tools.length) {
      tray.innerHTML = tools.map(function (t, i) { return '<button class="pet-tool" data-tool="' + i + '" aria-label="' + esc(SHORT[type]) + '">' + tok(t) + '</button>'; }).join('');
      tray.hidden = false;
    } else { tray.hidden = true; tray.innerHTML = ''; }
  }

  function endMode(silent) {
    if (game) endGame(true);
    mode = null; scrub = 0; cleanStep = 0; stepProg = 0;
    clearReact(); setTarget(false);
    showHint(null);
    if (!silent) { acting = false; render(); }
  }

  function startMode(type) {
    if (busy) return;
    if (mode === type) return endMode();
    var s = curState(), t = Date.now(), left = L.cooldownLeft(s, ctx.role, type, t), n = L.decay(s, t);
    if (type === 'pet') {
      endMode(true); mode = 'pet'; showHint('pet');
      if (left > 0) toast('Ya está mimadita ahora mismo, pero le encanta igual 💗');
      return render();
    }
    if (left > 0) return toast('Aún descansa de eso · vuelve en ' + fmt(left));
    if (type === 'sleep') {
      var h = hourMadrid(t);
      if (!(h >= 21 || h < 10) && n.energy >= 70) return toast('No tiene sueño todavía');
    }
    if (type === 'clean' && n.clean >= 90) return toast('Está reluciente ✨');
    endMode(true); mode = type; scrub = 0; cleanStep = 0; stepProg = 0; showHint(type);
    render();
  }


  /* ---------- Jugar: bandeja de juguetes + minijuegos ---------- */
  var game = null, playKey = '';
  function renderPlayTray() {
    var tray = $('pet-tray'); if (!tray) return;
    var s = curState();
    var list = L.TOYS.filter(function (t) { return L.toyOwned(s, t.id); });
    var key = JSON.stringify(list.map(function (t) { return t.id; }));
    if (key === playKey && !tray.hidden && tray.classList.contains('is-toys')) return;
    playKey = key;
    tray.className = 'pet-tray is-food is-toys';
    tray.innerHTML = list.map(function (t) {
      return '<div class="pet-tool-wrap"><button class="pet-tool" data-toy="' + t.id + '" aria-label="' + esc(t.name) + ': ' + esc(t.label) + '"><span class="pet-emoji">' + ico(t.ic, t.emoji, 34) + '</span></button>' +
        '<span class="pet-tool-lbl">' + esc(t.name) + '</span>' + recLabel(t) + '</div>';
    }).join('') + '<div class="pet-tool-wrap"><button type="button" class="pet-tool pet-more" data-go-toys="1" aria-label="Más juguetes">＋</button><span class="pet-tool-lbl">Tienda</span></div>';
    tray.hidden = false;
  }
  function recLabel(t) {
    var r = recordsOf(t.id); if (!r.me && !r.partner) return '';
    return '<span class="pet-tool-rec">' + (r.me ? 'Tú ' + r.me : '') + (r.me && r.partner ? ' · ' : '') + (r.partner ? esc(r.partnerName) + ' ' + r.partner : '') + '</span>';
  }
  function recLineHtml(T, score) {
    var r = recordsOf(T.id), nuevo = score > r.me && score > 0, l = '';
    l += nuevo ? '<small class="pg-rec is-new">¡Nuevo récord tuyo!</small>' : (r.me ? '<small class="pg-rec">Tu récord: ' + r.me + '</small>' : '');
    if (r.partnerName && r.partner) l += '<small class="pg-rec">' + (score > r.partner ? '¡Superas el récord de ' + esc(r.partnerName) + '!' : 'Récord de ' + esc(r.partnerName) + ': ' + r.partner) + '</small>';
    return l;
  }
  function starsFor(T, score) { return score >= T.stars[2] ? 3 : score >= T.stars[1] ? 2 : score >= T.stars[0] ? 1 : 0; }
  function estGain(T, score) { return Math.round(T.mood * (0.55 + 0.15 * starsFor(T, score))); }

  function startGame(toyId) {
    if (game || busy || !ctx) return;
    var T = L.toyById(toyId); if (!T) return;
    var left = L.cooldownLeft(curState(), ctx.role, 'play', Date.now());
    if (left > 0) return toast('Dopi descansa un poco · volved a jugar en ' + fmt(left));
    if (L.decay(curState(), Date.now()).energy < L.MIN_PLAY_ENERGY) return toast('Está muy cansada para jugar 😴 Déjala dormir un poco');
    var room = $('pet-room'), h = $('pet-holder'); if (!room || !h || !svg) return;
    if (T.game.kind === 'car' || T.game.kind === 'jump') return startBigGame(T);
    var rc = room.getBoundingClientRect();
    var layer = document.createElement('div'); layer.className = 'pet-game';
    layer.innerHTML = '<div class="pg-hud"><span class="pg-time">' + Math.round(T.game.ms / 1000) + ' s</span><span class="pg-score">' + ico('estrella', '', 16) + ' 0</span></div><button class="pg-x" aria-label="Salir del juego">✕</button><div class="pg-count"></div>';
    room.appendChild(layer);
    game = { T: T, layer: layer, W: rc.width, H: rc.height, rc: rc, score: 0, items: [], started: false, done: false, t0: 0, last: 0, nextSpawn: 0, spawned: 0, off: 0, target: 0, raf: 0, timers: [] };
    acting = true; D.set(svg, { mood: 'play' });
    $('pet-tray').hidden = true; $('pet-hint-text').textContent = noEmo(T.hint);
    updateFoodBar(moodNow(), 0);
    layer.addEventListener('pointerdown', onGameDown);
    layer.addEventListener('pointermove', onGameMove);
    layer.querySelector('.pg-x').addEventListener('pointerdown', function (ev) { ev.stopPropagation(); ev.preventDefault(); endGame(true); });
    var cnt = layer.querySelector('.pg-count'), seq = ['3', '2', '1', '¡Ya!'];
    seq.forEach(function (t, i) {
      game.timers.push(setTimeout(function () {
        if (!game) return;
        cnt.textContent = t; cnt.classList.remove('is-pop'); void cnt.offsetWidth; cnt.classList.add('is-pop');
        if (i === seq.length - 1) {
          game.timers.push(setTimeout(function () { if (!game) return; cnt.remove(); game.started = true; game.t0 = performance.now(); game.last = game.t0; game.nextSpawn = game.t0; game.raf = requestAnimationFrame(gameLoop); }, 500));
        }
      }, i * 650));
    });
  }
  // Juegos a pantalla completa (coche y saltos): juegos.js dibuja y avisa al terminar; aquí se guardan puntos y récords
  function startBigGame(T) {
    if (!root.DopiJuegos) return toast('El juego no se ha cargado. Recarga la app');
    var s = curState(), rec = recordsOf(T.id);
    acting = true; $('pet-tray').hidden = true;
    root.DopiJuegos.start(T.game.kind, {
      dopi: D.svg({ species: spOf(s), stage: s.stage, mood: 'play', mix: s.harmony.mix }), dopiSad: D.svg({ species: spOf(s), stage: s.stage, mood: 'sad', mix: s.harmony.mix }),
      best: { me: rec.me, partner: rec.partner }, partnerName: rec.partnerName, stars: T.stars,
      onDone: function (score, info) { acting = false; commit('play', { toy: T.id, stars: info.stars, score: score }); },
      onExit: function () { acting = false; showHint('play'); render(); },
      onClose: function () { setTimeout(function () { if (mode === 'play' && !game) endMode(); }, 300); }
    });
  }
  function gameX(e) { return e.clientX - game.rc.left; }
  function onGameMove(e) {
    if (!game || game.T.game.kind !== 'catch') return;
    game.target = Math.max(-(game.W / 2 - 62), Math.min(game.W / 2 - 62, gameX(e) - game.W / 2));
  }
  function onGameDown(e) {
    if (!game) return;
    if (game.T.game.kind === 'catch') { onGameMove(e); return; }
    var it = e.target.closest && e.target.closest('.pg-item');
    if (!it || !game.started) return;
    e.preventDefault();
    for (var i = 0; i < game.items.length; i++) {
      if (game.items[i].el === it) { popItem(game.items[i], e.clientX, e.clientY); game.items.splice(i, 1); break; }
    }
  }
  function gameScore(n) {
    game.score = Math.max(0, game.score + n);
    var sc = game.layer.querySelector('.pg-score');
    if (sc) { sc.innerHTML = ico('estrella', '', 16) + ' ' + game.score; sc.classList.remove('is-bump'); void sc.offsetWidth; sc.classList.add('is-bump'); }
    updateFoodBar(moodNow(), estGain(game.T, game.score));
  }
  var CHEERS = ['¡yupi!', '¡otro!', '¡sí!', '¡toma!'];
  function popItem(it, x, y) {
    it.el.remove(); gameScore(1);
    sparks(x, y, 6); spawn(x, y - 8, game.T.game.mode === 'flash' ? '⭐' : '✨', 'is-heart');
    bounce(); if (Math.random() < 0.22) say(CHEERS[Math.floor(Math.random() * CHEERS.length)]);
  }
  function holderCatchRect() {
    var r = svg.getBoundingClientRect(), rc = game.rc;
    return { cx: r.left - rc.left + r.width / 2, top: r.top - rc.top + r.height * 0.28, bottom: r.top - rc.top + r.height * 0.7 };
  }
  function spawnItem(now) {
    var T = game.T, g = T.game, L2 = game.layer, W = game.W, H = game.H, el = document.createElement('span');
    el.className = 'pg-item'; var it = { el: el, t: now };
    if (g.kind === 'catch') {
      var bad = game.spawned > 0 && game.spawned % 6 === 5;
      it.bad = bad; el.innerHTML = bad ? ico('arana', '', 36) : ico(T.ic, T.emoji, 36);
      it.x = 30 + Math.random() * (W - 60); it.y = -24; it.vy = g.speed * (0.9 + Math.random() * 0.3);
    } else if (g.mode === 'float') {
      el.textContent = '🎈'; el.style.filter = 'hue-rotate(' + Math.floor(Math.random() * 360) + 'deg)';
      it.x = 28 + Math.random() * (W - 56); it.y = H + 24; it.vy = -(75 + Math.random() * 45); it.sw = Math.random() * 6; it.sx = it.x;
    } else if (g.mode === 'roll') {
      el.textContent = '🧶'; var dir = Math.random() < 0.5 ? 1 : -1;
      it.x = dir > 0 ? -24 : W + 24; it.y = H * (0.66 + Math.random() * 0.2); it.vx = dir * (95 + Math.random() * 60); it.rot = 0;
    } else {
      el.innerHTML = ico('estrella', '', 38); it.x = 34 + Math.random() * (W - 68); it.y = 70 + Math.random() * (H - 150); it.life = 950; it.born = now;
    }
    el.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px) translate(-50%,-50%)';
    L2.appendChild(el); game.items.push(it); game.spawned++;
  }
  function gameLoop(now) {
    if (!game || game.done) return;
    var g = game, T = g.T, dt = Math.min(0.05, (now - g.last) / 1000); g.last = now;
    var remain = T.game.ms - (now - g.t0);
    var tm = g.layer.querySelector('.pg-time'); if (tm) tm.textContent = Math.max(0, Math.ceil(remain / 1000)) + ' s';
    if (remain <= 0) return endGame(false);
    if (now >= g.nextSpawn) { spawnItem(now); g.nextSpawn = now + T.game.rate * (0.8 + Math.random() * 0.4); }
    var hr = null;
    if (T.game.kind === 'catch') {                           // Dopi persigue el dedo
      g.off += (g.target - g.off) * Math.min(1, dt * 9);
      $('pet-holder').style.marginLeft = (-105 + g.off) + 'px';
      hr = holderCatchRect();
    }
    for (var i = g.items.length - 1; i >= 0; i--) {
      var it = g.items[i], gone = false;
      if (T.game.kind === 'catch') {
        it.y += it.vy * dt; it.el.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px) translate(-50%,-50%) rotate(' + (it.y * 1.6) + 'deg)';
        if (it.y > hr.top && it.y < hr.bottom && Math.abs(it.x - hr.cx) < 52) {
          gone = true; var rcx = g.rc.left + it.x, rcy = g.rc.top + it.y;
          if (it.bad) { gameScore(-1); D.set(svg, { mood: 'sad' }); say('¡agh! 🕷️'); sparkBad(rcx, rcy); setTimeout(function () { if (game && !game.done) D.set(svg, { mood: 'play' }); }, 500); }
          else { gameScore(1); sparks(rcx, rcy, 6); D.set(svg, { mood: 'party' }); setTimeout(function () { if (game && !game.done) D.set(svg, { mood: 'play' }); }, 350); if (Math.random() < 0.2) say(CHEERS[Math.floor(Math.random() * CHEERS.length)]); }
        } else if (it.y > g.H + 30) gone = true;
      } else if (T.game.mode === 'float') {
        it.y += it.vy * dt; it.x = it.sx + Math.sin(now / 420 + it.sw) * 14;
        it.el.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px) translate(-50%,-50%)';
        if (it.y < -30) gone = true;
      } else if (T.game.mode === 'roll') {
        it.x += it.vx * dt; it.rot += it.vx * dt * 2.2;
        it.el.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px) translate(-50%,-50%) rotate(' + it.rot + 'deg)';
        if (it.x < -40 || it.x > g.W + 40) gone = true;
      } else {
        var age = now - it.born, k = 1 - age / it.life;
        it.el.style.transform = 'translate(' + it.x + 'px,' + it.y + 'px) translate(-50%,-50%) scale(' + (0.5 + 0.6 * Math.min(1, age / 120) * Math.max(0.35, k)).toFixed(2) + ')';
        if (age > it.life) gone = true;
      }
      if (gone) { it.el.remove(); g.items.splice(i, 1); }
    }
    g.raf = requestAnimationFrame(gameLoop);
  }
  function sparkBad(x, y) { spawn(x, y - 6, '💢', 'is-heart'); }
  function endGame(cancel) {
    if (!game || game.done) return;
    var g = game; g.done = true; cancelAnimationFrame(g.raf); g.timers.forEach(clearTimeout);
    var h = $('pet-holder');
    if (h) { h.style.transition = 'margin-left .35s ease'; h.style.marginLeft = '-105px'; setTimeout(function () { h.style.transition = ''; }, 400); }
    game = null;
    if (cancel) { g.layer.remove(); acting = false; showHint('play'); render(); return; }
    var stars = starsFor(g.T, g.score);
    g.layer.innerHTML = '<div class="pg-result"><b>' + ['¡Buen intento!', '¡Bien jugado!', '¡Genial!', '¡Increíble!'][stars] + '</b><span class="pg-stars">' +
      [0, 1, 2].map(function (i) { return '<i class="' + (i < stars ? 'on' : '') + '">★</i>'; }).join('') + '</span><small>' + g.score + ' aciertos</small>' + recLineHtml(g.T, g.score) + '</div>';
    g.layer.style.pointerEvents = 'none';
    setTimeout(function () { g.layer.remove(); }, 2300);
    acting = false; commit('play', { toy: g.T.id, stars: stars, score: g.score });
    setTimeout(function () { if (mode === 'play' && !game) endMode(); }, 2400);
  }

  /* arrastrar herramienta (comida, pelota, manta, regalo, esponja) */
  function startDrag(btn, ev) {
    if (mode === 'play') { var tid = btn.getAttribute('data-toy'); if (tid) startGame(tid); return; }
    if (drag || busy || !mode || !(TOOLS[mode] || mode === 'feed')) return;
    var type = mode, step = -1, food = null;
    if (type === 'feed') { food = btn.getAttribute('data-food'); if (!food) return; }
    if (type === 'clean') { step = +btn.getAttribute('data-step'); if (step < cleanStep) return; if (step > cleanStep) { toast('Primero: ' + STEPS[cleanStep].label.toLowerCase()); return; } }
    var ghost = document.createElement('div');
    ghost.className = 'pet-ghost'; ghost.innerHTML = (btn.querySelector('.pet-emoji') || btn).innerHTML;
    document.body.appendChild(ghost);
    btn.classList.add('is-dragging');
    drag = { type: type, step: step, food: food, ghost: ghost, btn: btn, sx: ev.clientX, sy: ev.clientY, lx: ev.clientX, ly: ev.clientY, moved: false, over: false, dist: 0, tl: 0, bub: 0, id: ev.pointerId };
    place(ev.clientX, ev.clientY);
    window.addEventListener('pointermove', onDragMove);
    window.addEventListener('pointerup', onDragUp);
    window.addEventListener('pointercancel', onDragCancel);
  }
  function place(x, y) { if (drag) { drag.ghost.style.left = x + 'px'; drag.ghost.style.top = (y - 34) + 'px'; } }
  function onDragMove(e) {
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    var d = drag, dx = e.clientX - d.lx, dy = e.clientY - d.ly;
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 8) d.moved = true;
    place(e.clientX, e.clientY);
    var over = inBody(e.clientX, e.clientY - 34);
    if (over !== d.over) {
      d.over = over; setTarget(over);
      if (d.type === 'feed') foodHover(over, d.food);
      if (d.type === 'clean') { acting = over; if (over) reactStart(d.step); else { clearReact(); render(); } }
    }
    if (d.type === 'clean' && over) {
      var st = STEPS[d.step], step = Math.hypot(dx, dy);
      var now = Date.now(), dt = Math.min(120, now - (d.tl || now)); d.tl = now;
      if (step >= 1.5) stepProg = Math.min(1, stepProg + dt / st.ms);   // ~5 s frotando
      d.bub += step; updateDirt();
      if (d.bub > (d.step === 1 ? 14 : 24)) { d.bub = 0; washFx(d.step, e.clientX, e.clientY); }
      if (stepProg >= 1) { stepDone(); return; }
    }
    d.lx = e.clientX; d.ly = e.clientY;
  }
  function say(text) {
    var h = $('pet-holder'); if (!h) return;
    var r = h.getBoundingClientRect();
    spawn(r.left + r.width * 0.2, r.top + r.height * 0.3, noEmo(text), 'is-say');
  }
  function foodHover(over, id) {
    var h = $('pet-holder'), R = FOOD_REACT[id], f = L.foodById(id);
    clearReact(); acting = over;
    if (!over || !h || !svg || !R) { updateFoodBar(hungerNow()); render(); return; }
    if (hungerNow() >= L.FULL_AT) {                      // está llena: rechaza la comida
      reactCls = 'pet-r-no'; h.classList.add(reactCls); D.set(svg, { mood: 'happy' });
      say('no puedo más 🫢'); updateFoodBar(hungerNow()); return;
    }
    reactCls = R.cls; h.classList.add(reactCls); D.set(svg, { mood: R.hover });
    say(R.say[Math.floor(Math.random() * R.say.length)]);
    updateFoodBar(hungerNow(), f.hunger);
  }
  function washFx(step, x, y) {
    if (step === 0) spawn(x + (Math.random() * 40 - 20), y - 14, Math.random() < 0.5 ? '🫧' : '🫧', 'is-bubble');
    else if (step === 1) { spawn(x + (Math.random() * 44 - 22), y - 6, '💧', 'is-drop'); if (Math.random() < 0.3) spawn(x + (Math.random() * 60 - 30), y + 20, '💦', 'is-drop'); }
    else spawn(x + (Math.random() * 40 - 20), y - 14, Math.random() < 0.5 ? '☁️' : '💗', 'is-heart');
  }
  var SAY = [['jiji 🫧', 'cosquillas'], ['¡Brrr!', '💦 ¡fría!'], ['mmm 😌', 'qué suave']];
  function reactStart(step) {
    var h = $('pet-holder'); if (!h || !svg) return;
    clearReact();
    reactCls = 'pet-r-' + STEPS[step].key; h.classList.add(reactCls);
    D.set(svg, { mood: STEPS[step].mood });
    var say = SAY[step][Math.floor(Math.random() * 2)];
    var r = h.getBoundingClientRect();
    spawn(r.left + r.width * 0.2, r.top + r.height * 0.3, say, 'is-say');
  }
  function clearReact() {
    var h = $('pet-holder'); if (h && reactCls) h.classList.remove(reactCls); reactCls = '';
  }
  function stepDone() {
    var d = drag, st = STEPS[cleanStep];
    finishDrag(); clearReact();
    var r = svg.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height * 0.5;
    if (cleanStep >= STEPS.length - 1) {          // baño completo
      washedUntil = Date.now() + 5000; lastDirt = 0;
      bigHeart(); bounce(); sparks(cx, cy, 16);
      acting = false; stepProg = 1; updateDirt();
      commit('clean'); endMode(true);
      return;
    }
    sparks(cx, cy - 20, 8);
    toast(['¡Bien enjabonada! Ahora, la ducha 🚿', 'Aclarada. Ahora, a secarla con la toalla'][cleanStep]);
    cleanStep++; stepProg = 0; acting = false;
    renderCleanTray(); updateDirt(); render();
  }
  function finishDrag() {
    if (!drag) return;
    window.removeEventListener('pointermove', onDragMove);
    window.removeEventListener('pointerup', onDragUp);
    window.removeEventListener('pointercancel', onDragCancel);
    drag.btn.classList.remove('is-dragging');
    drag.ghost.remove();
    setTarget(false);
    drag = null;
  }
  function onDragCancel() { finishDrag(); clearReact(); acting = false; render(); }
  function onDragUp(e) {
    if (!drag || e.pointerId !== drag.id) return;
    var d = drag, type = d.type;
    if (type === 'clean') {          // el progreso se conserva; sigue en modo limpiar
      finishDrag(); clearReact(); acting = false; render(); return;
    }
    var opts = type === 'feed' ? { food: d.food } : undefined;
    if (d.over) {                    // soltado sobre Dopi
      var g = d.ghost; finishDrag(); clearReact(); acting = false;
      g.remove();
      if (type === 'feed' && hungerNow() >= L.FULL_AT) { toast('No tiene hambre ahora mismo 😊'); render(); return; }
      eatBurst(type, e.clientX, e.clientY - 34, opts);
      commit(type, opts); if (type !== 'feed') endMode(true); return;
    }
    if (!d.moved) {                  // toque simple: el objeto vuela solo hasta Dopi
      if (type === 'feed' && hungerNow() >= L.FULL_AT) { finishDrag(); toast('No tiene hambre ahora mismo 😊'); acting = false; render(); return; }
      var r = svg.getBoundingClientRect();
      var tx = r.left + r.width / 2, ty = r.top + r.height * 0.62;
      var ghost = d.ghost;
      ghost.style.transition = 'left .4s ease-in, top .4s ease-in, transform .4s ease-in, opacity .4s';
      void ghost.offsetWidth;
      ghost.style.left = tx + 'px'; ghost.style.top = ty + 'px';
      ghost.style.transform = 'translate(-50%,-50%) scale(.45)'; ghost.style.opacity = '.3';
      var btn = d.btn;
      window.removeEventListener('pointermove', onDragMove); window.removeEventListener('pointerup', onDragUp); window.removeEventListener('pointercancel', onDragCancel);
      drag = null; btn.classList.remove('is-dragging'); setTarget(false);
      if (type === 'feed') foodHover(true, opts.food);
      setTimeout(function () { ghost.remove(); clearReact(); eatBurst(type, tx, ty, opts); commit(type, opts); if (type !== 'feed') endMode(true); }, 420);
      return;
    }
    finishDrag(); clearReact(); acting = false; render();   // soltado fuera: vuelve a la bandeja
  }
  function eatBurst(type, x, y, opts) {
    var e = { feed: ['😋', '✨', '💗'], play: ['⭐', '✨', '💗'], sleep: ['💤', '🌙', '💗'], surprise: ['🎉', '💗', '✨'] }[type] || ['💗'];
    if (type === 'feed' && opts && FOOD_REACT[opts.food]) e = FOOD_REACT[opts.food].burst;
    e.forEach(function (c, i) { setTimeout(function () { spawn(x + (i - 1) * 22, y, c, 'is-heart'); }, i * 90); });
  }

  /* acariciar / cosquillas directamente sobre Dopi */
  var rub = null;
  function onHolderDown(ev) {
    if ((mode && mode !== 'pet') || busy || drag) return;
    ev.preventDefault();
    rub = { id: ev.pointerId, sx: ev.clientX, sy: ev.clientY, lx: ev.clientX, ly: ev.clientY, dist: 0, rev: 0, dir: 0, fx: 0, done: false, moved: false, t0: Date.now(), warned: false };
    acting = true; D.set(svg, { mood: 'pet' });
    window.addEventListener('pointermove', onRubMove);
    window.addEventListener('pointerup', onRubUp);
    window.addEventListener('pointercancel', onRubUp);
  }
  function onRubMove(e) {
    if (!rub || e.pointerId !== rub.id) return;
    e.preventDefault();
    var dx = e.clientX - rub.lx, dy = e.clientY - rub.ly, step = Math.hypot(dx, dy);
    if (Math.hypot(e.clientX - rub.sx, e.clientY - rub.sy) > 8) rub.moved = true;
    if (Math.abs(dx) > 4) { var dir = dx > 0 ? 1 : -1; if (rub.dir && dir !== rub.dir) rub.rev++; rub.dir = dir; }
    rub.dist += step; rub.fx += step; rub.lx = e.clientX; rub.ly = e.clientY;
    if (rub.fx > 22) { rub.fx = 0; sparks(e.clientX, e.clientY, 3); }
    if (rub.rev >= 12 && !rub.dizzy && svg) { rub.dizzy = true; D.express(svg, 'dizzy', 1800); }
    if (!rub.done) {
      var prog = Math.min(1, rub.dist / RUB_DIST);
      ringSet(rub.rev >= 2 ? prog : Math.min(prog, 0.92));
    }
    if (!rub.done && rub.dist >= RUB_DIST && rub.rev >= 2) {
      rub.done = true;
      var left = L.cooldownLeft(curState(), ctx.role, 'pet', Date.now());
      if (left > 0) {
        var rg = ringShow(true); if (rg) rg.classList.add('is-full');
        sparks(e.clientX, e.clientY, 8);
        if (!rub.warned) { rub.warned = true; toast('Ya está mimadita ahora mismo · otra caricia con premio en ' + fmt(left)); }
      } else {
        var rg2 = ringShow(true); if (rg2) rg2.classList.add('is-done');
        bigHeart(); bounce(); if (svg) D.express(svg, 'smitten', 2400); commit('pet'); if (mode === 'pet') endMode(true);
      }
    }
  }
  function onRubUp(e) {
    if (!rub || e.pointerId !== rub.id) return;
    var r = rub; rub = null;
    window.removeEventListener('pointermove', onRubMove);
    window.removeEventListener('pointerup', onRubUp);
    window.removeEventListener('pointercancel', onRubUp);
    var rg3 = document.querySelector('#pet-room .pet-ring');
    if (rg3) { rg3.classList.add('is-out'); setTimeout(function () { ringShow(false); }, r.done ? 900 : 250); }
    if (!r.moved && Date.now() - r.t0 < 400) {      // toque: cosquillas
      bounce(); spawn(r.sx, r.sy - 20, ['💗', '✨', '😄'][Math.floor(Math.random() * 3)], 'is-heart');
      if (svg) D.express(svg, ['surprise', 'smitten', 'curious'][Math.floor(Math.random() * 3)], 1500);
    }
    if (!busy) { acting = false; render(); }
  }

  /* ---------- tienda ---------- */
  function onShopClick(ev) {
    var s = curState();
    var slotBtn = ev.target.closest('[data-slot]');
    if (slotBtn) { shopSlot = slotBtn.getAttribute('data-slot'); shopSel = null; return render(); }
    var bf = ev.target.closest('[data-buy-food]');
    if (bf) {
      var pq = bf.getAttribute('data-buy-food').split(':'), fid = pq[0], q = +pq[1], fo = L.foodById(fid);
      if (!fo || busy) return;
      if (s.points < fo.price * q) return toast('Te faltan ' + (fo.price * q - s.points) + ' ✦');
      busy = true;
      L.PetStore.buyFood(ctx.fb, ctx.parejaId, fid, q).then(function (r) {
        busy = false;
        if (r.error === 'faltan-chispas') return toast('Te faltan ' + r.left + ' ✦');
        if (r.error === 'despensa-llena') return toast('La despensa está llena (máx. 99)');
        if (r.error) return toast('No se pudo comprar');
        state = r.state; shopKey = ''; toast('+' + q + ' ' + fo.emoji + ' ' + fo.name.toLowerCase() + ' en la despensa'); render();
      }).catch(function () { busy = false; toast('Sin conexión. Inténtalo de nuevo'); });
      return;
    }
    var bt = ev.target.closest('[data-buy-toy]');
    if (bt) {
      var tid = bt.getAttribute('data-buy-toy'), to = L.toyById(tid);
      if (!to || busy) return;
      busy = true;
      L.PetStore.buyToy(ctx.fb, ctx.parejaId, tid).then(function (r) {
        busy = false;
        if (r.error === 'faltan-chispas') return toast('Te faltan ' + r.left + ' ✦');
        if (r.error) return toast('No se pudo comprar');
        state = r.state; shopKey = ''; playKey = ''; toast('¡Nuevo juguete: ' + to.emoji + ' ' + to.name + '!'); render();
      }).catch(function () { busy = false; toast('Sin conexión. Inténtalo de nuevo'); });
      return;
    }
    var ti = ev.target.closest('[data-toy-item]');
    if (ti) { var tid2 = ti.getAttribute('data-toy-item'); shopSel = shopSel === tid2 ? null : tid2; return render(); }
    var fi = ev.target.closest('[data-food-item]');
    if (fi) { var fid2 = fi.getAttribute('data-food-item'); shopSel = shopSel === fid2 ? null : fid2; return render(); }
    var buyBtn = ev.target.closest('[data-buy]');
    if (buyBtn) {
      var item = L.SHOP.filter(function (i) { return i.id === buyBtn.getAttribute('data-buy'); })[0];
      if (!item || busy) return;
      busy = true;
      L.PetStore.buy(ctx.fb, ctx.parejaId, item).then(function (r) {
        busy = false;
        if (r.error === 'faltan-chispas') return toast('Te faltan ' + r.left + ' ✦');
        if (r.error === 'etapa') return toast('Se desbloquea en la fase ' + r.stage);
        if (r.error) return toast('No se pudo comprar');
        state = r.state; shopSel = null; toast('¡Comprado: ' + item.name + '!');
        return L.PetStore.equip(ctx.fb, ctx.parejaId, item.slot, item.id).then(function () {
          var eq = {}; eq[item.slot] = item.id;
          state = Object.assign({}, state, { equipped: Object.assign({}, state.equipped, eq) });
          render();
        });
      }).catch(function () { busy = false; toast('Sin conexión. Inténtalo de nuevo'); });
      return;
    }
    var itemBtn = ev.target.closest('[data-item]');
    if (!itemBtn) return;
    var it = L.SHOP.filter(function (i) { return i.id === itemBtn.getAttribute('data-item'); })[0];
    if (!it) return;
    var owned = s.owned.indexOf(it.id) >= 0;
    if (owned) {
      var nuevo = (s.equipped[it.slot] === it.id && it.slot !== 'room') ? 'none' : it.id;
      if (!state) return toast('Cuida primero de Dopi para estrenar el armario');
      L.PetStore.equip(ctx.fb, ctx.parejaId, it.slot, nuevo).catch(function () { toast('Sin conexión. Inténtalo de nuevo'); });
      return;
    }
    if (it.stage && s.stage < it.stage) return toast('Se desbloquea en la fase ' + it.stage + ' («' + D.STAGES[it.stage] + '»)');
    shopSel = it.id; render();
  }

  function wire() {
    if (wired) return; wired = true;
    $('pet-acts').addEventListener('click', function (ev) {
      var b = ev.target.closest('[data-act]'); if (b) startMode(b.getAttribute('data-act'));
    });
    $('pet-tray').addEventListener('pointerdown', function (ev) {
      var b = ev.target.closest('.pet-tool'); if (!b) return;
      ev.preventDefault(); startDrag(b, ev);
    });
    $('pet-hint-cancel').addEventListener('click', function () { endMode(); });
    $('pet-tray').addEventListener('click', function (ev) {
      var gt = ev.target.closest('[data-go-toys]');
      if (!ev.target.closest('[data-go-shop]') && !gt) return;
      endMode(); shopSlot = gt ? 'toy' : 'food'; shopSel = null; shopKey = ''; render();
      var sh = $('pet-shop'); if (sh && sh.scrollIntoView) sh.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    $('pet-holder').addEventListener('pointerdown', onHolderDown);
    $('pet-album').addEventListener('click', onAlbumClick);
    $('pet-progress').addEventListener('click', onAlbumClick);
    $('pet-shop').addEventListener('click', onShopClick);
  }

  /* ---------- elegir huevo + nombre (primera vez y ciclos nuevos) ---------- */
  var pickerOpen = false, albumKey = '', confirmT = null, resetting = false;
  function openEggPicker(kind) {
    if (pickerOpen || document.getElementById('pet-picker')) return;
    pickerOpen = true;
    var first = kind === 'start', chosen = null;
    var ov = document.createElement('div'); ov.className = 'pet-namer'; ov.id = 'pet-picker';
    var cards = Object.keys(D.SPECIES).map(function (k) {
      return '<button type="button" class="pp-card" data-sp="' + k + '"><span class="pp-art">' + D.svg({ species: k, stage: 1, mood: 'happy', still: true }) + '</span><b>' + ico('especie-' + k, '', 18) + ' ' + D.SPECIES[k].name + '</b><small>' + D.SPECIES[k].tag + '</small></button>';
    }).join('');
    ov.innerHTML = '<form class="pet-namer-card pp-card-wrap" autocomplete="off"><h3>' + (first ? 'Elegid vuestro huevo' : 'Un huevo nuevo') + '</h3>' +
      '<p>' + (first ? 'Solo se elige una vez, así que decidlo juntos. Más adelante podréis tener las otras.' : esc(curState().name || 'Dopi') + ' pasará al álbum y podréis recuperarla cuando queráis.') + '</p>' +
      '<div class="pp-grid">' + cards + '</div>' +
      '<input id="pet-namer-in" type="text" maxlength="14" placeholder="Nombre (Dopi)" aria-label="Nombre de la mascota" />' +
      '<div class="pet-namer-btns">' + (first ? '' : '<button type="button" class="pn-skip">Cancelar</button>') + '<button type="submit" class="pn-ok" disabled>Elige un huevo</button></div></form>';
    document.body.appendChild(ov);
    var ok = ov.querySelector('.pn-ok'), inp = ov.querySelector('input');
    function close() { ov.remove(); pickerOpen = false; }
    ov.addEventListener('click', function (ev) {
      var c = ev.target.closest('.pp-card'); if (!c) return;
      chosen = c.getAttribute('data-sp');
      ov.querySelectorAll('.pp-card').forEach(function (x) { x.classList.toggle('is-on', x === c); });
      ok.disabled = false; ok.textContent = 'Empezar con ' + D.SPECIES[chosen].name;
    });
    var cancel = ov.querySelector('.pn-skip'); if (cancel) cancel.addEventListener('click', close);
    ov.querySelector('form').addEventListener('submit', function (ev) {
      ev.preventDefault(); if (!chosen || busy) return; busy = true;
      var req = first ? L.PetStore.start(ctx.fb, ctx.parejaId, chosen, inp.value) : L.PetStore.newCycle(ctx.fb, ctx.parejaId, chosen, inp.value);
      req.then(function (r) {
        busy = false;
        if (r.error) { toast(r.error === 'album-lleno' ? 'El álbum está lleno' : 'Todavía no se puede empezar un ciclo nuevo'); return; }
        state = r.state; close(); albumKey = ''; shopKey = '';
        if (r.already) toast('Ya la habéis elegido: ' + (r.state.name || 'Dopi'));
        else toast('¡Se llama ' + (r.state.name || 'Dopi') + '!');
        render();
      }).catch(function () { busy = false; toast('No se pudo guardar. Inténtalo de nuevo'); });
    });
  }

  /* ---------- álbum ---------- */
  /* ---------- Vidas ---------- */
  var HEART = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.3C1.2 8.6 3 5 6.4 5c2 0 3.4 1.1 4.1 2.4h3C14.2 6.1 15.6 5 17.6 5 21 5 22.8 8.6 21.5 11.7 19.5 16.4 12 21 12 21z"/></svg>';
  function renderLives(s, t) {
    var host = $('pet-needs'); if (!host) return;
    var el = $('pet-lives');
    if (!el) { el = document.createElement('div'); el.id = 'pet-lives'; el.className = 'card pet-lives'; host.parentNode.insertBefore(el, host); }
    var ls = L.lifeStatus(s, t), hearts = '';
    for (var i = 1; i <= ls.max; i++) hearts += '<span class="pl-h' + (i <= ls.lives ? ' on' : '') + '">' + HEART + '</span>';
    var msg;
    if (!ls.anchor) msg = 'Cuidadla entre los dos para que no se sienta sola';
    else if (ls.lives <= 1) msg = '¡Última vida! Si nadie la cuida en ' + fmt(Math.max(0, ls.diesAt - t)) + ', se irá';
    else msg = 'Si nadie la cuida, perderá una vida en ' + fmt(Math.max(0, ls.nextLossAt - t));
    el.className = 'card pet-lives' + (ls.lives <= 1 && ls.anchor ? ' is-peligro' : '');
    el.setAttribute('aria-label', ls.lives + ' de ' + ls.max + ' vidas');
    el.innerHTML = '<div class="pl-top"><span class="pl-t">Vidas</span><span class="pl-hs">' + hearts + '</span></div><div class="pl-m">' + esc(msg) + '</div>';
  }
  var checkingDeath = false;
  function maybeDeath(s) {
    if (!s || checkingDeath || !L.lifeStatus(s, Date.now()).dead) return;
    checkingDeath = true;
    L.PetStore.checkDeath(ctx.fb, ctx.parejaId).then(function (r) { checkingDeath = false; if (r && r.state) { state = r.state; albumKey = ''; shopKey = ''; render(); } }).catch(function () { checkingDeath = false; });
  }
  function avisoMuerte(s) {          // una sola vez por móvil
    var d = s && s.lastDeath; if (!d) return;
    var k = 'dopi-muerte-vista';
    try { if (localStorage.getItem(k) === String(d.at)) return; localStorage.setItem(k, String(d.at)); } catch (e) {}
    toast('💔 ' + (d.name || 'Dopi') + ' se ha ido porque nadie la cuidó. Está en el álbum: recuperarla cuesta ' + L.RECOVER_PRICE + ' chispas');
  }

  function renderAlbum(s) {
    var el = $('pet-album'); if (!el) return;
    var album = s.album || [], done = s.stage >= L.STAGE_MAX;
    var key = JSON.stringify([album.map(function (a) { return a.id; }), s.points >= L.RECOVER_PRICE, done, s.cycleAsked, s.name]);
    if (key === albumKey) return; albumKey = key;
    if (!album.length && !(done && s.cycleAsked)) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    var rows = album.map(function (a) {
      var miss = L.RECOVER_PRICE - (s.points || 0);
      return '<div class="alb-item"><span class="alb-art">' + D.svg({ species: a.species || 'a', stage: a.stage || 1, mood: 'happy', still: true }) + '</span>' +
        '<span class="alb-txt"><b>' + esc(a.name || 'Dopi') + '</b><small>' + D.SPECIES[a.species || 'a'].name + ' · ' + D.STAGES[a.stage || 1] + (a.died ? ' · se fue' : '') + '</small></span>' +
        '<button type="button" class="alb-rec" data-recover="' + a.id + '"' + (miss > 0 ? ' disabled' : '') + '>' + (miss > 0 ? 'Te faltan ' + miss + ' ' + CH : ico('recuperar', '', 18) + ' Recuperar · ' + L.RECOVER_PRICE + ' ' + CH) + '</button></div>';
    }).join('');
    el.innerHTML = '<div class="eyebrow alb-eb">' + ico('album', '', 20) + ' Álbum</div>' +
      (album.length ? '<p class="alb-note">Al recuperar a una, la actual pasa al álbum: no se pierde nada.</p>' + rows : '<p class="alb-note">Aquí aparecerán los Dopi que dejéis atrás. Se recuperan con chispas.</p>') +
      (done ? '<button type="button" class="alb-newcycle" data-cycle="new">' + ico('huevo-nuevo', '', 20) + ' Empezar un ciclo nuevo</button>' : '');
  }
  function onAlbumClick(ev) {
    var b = ev.target.closest('[data-recover],[data-cycle]'); if (!b || busy) return;
    var cyc = b.getAttribute('data-cycle');
    if (cyc === 'keep') { busy = true; L.PetStore.keep(ctx.fb, ctx.parejaId).then(function () { busy = false; state = Object.assign({}, curState(), { cycleAsked: true }); render(); }).catch(function () { busy = false; }); return; }
    if (cyc === 'new') { openEggPicker('cycle'); return; }
    var id = b.getAttribute('data-recover');
    if (!b.classList.contains('is-armed')) {                  // dos toques para confirmar
      clearTimeout(confirmT);
      document.querySelectorAll('.alb-rec.is-armed').forEach(function (x) { x.classList.remove('is-armed'); x.innerHTML = x.getAttribute('data-txt'); });
      b.setAttribute('data-txt', b.innerHTML); b.classList.add('is-armed'); b.textContent = 'Toca otra vez para confirmar';
      confirmT = setTimeout(function () { if (b.isConnected) { b.classList.remove('is-armed'); b.innerHTML = b.getAttribute('data-txt'); } }, 5000);
      return;
    }
    busy = true;
    L.PetStore.recover(ctx.fb, ctx.parejaId, id).then(function (r) {
      busy = false;
      if (r.error) return toast(r.error === 'faltan-chispas' ? 'Te faltan ' + r.left + ' chispas' : 'No se pudo recuperar');
      state = r.state; albumKey = ''; shopKey = ''; toast('¡' + (r.state.name || 'Dopi') + ' ha vuelto a casa!'); render();
    }).catch(function () { busy = false; toast('No se pudo recuperar. Inténtalo de nuevo'); });
  }

  /* ---------- API pública ---------- */
  function init(c) {
    stop();
    ctx = c; state = null; shopKey = ''; acting = false; busy = false; mode = null; scrub = 0;
    wire();
    unsub = ctx.fb.onSnapshot(L.PetStore.ref(ctx.fb, ctx.parejaId), function (snap) {
      state = snap.exists() ? snap.data() : null;
      if (state && (state.ver || 0) < L.RESET_VER && !resetting) {       // nueva versión de Dopi: se reinicia una sola vez
        resetting = true;
        L.PetStore.resetIfOld(ctx.fb, ctx.parejaId).then(function (r) { resetting = false; if (r && r.state) { state = r.state; albumKey = ''; shopKey = ''; render(); } }).catch(function () { resetting = false; });
      }
      maybeDeath(state); avisoMuerte(state);
      render();
    }, function () { /* sin permisos o sin red: se queda con lo último */ });
    timer = setInterval(function () { maybeDeath(state); render(); }, 30000);
    setTimeout(reintentarRecords, 4000);
  }
  function stop() {
    if (unsub) { unsub(); unsub = null; }
    if (timer) { clearInterval(timer); timer = null; }
    if (drag) finishDrag();
    if (game) endGame(true);
    if (svg && svg._live) svg._live();
    ctx = null; state = null; svg = null; mode = null;
    var dot = $('pet-tab-dot'); if (dot) dot.hidden = true;
  }
  function show() { if (!ctx) return; shopKey = ''; render(); }

  function reward(kind) {
    if (!ctx) return Promise.resolve();
    return L.PetStore.reward(ctx.fb, ctx.parejaId, ctx.people, ctx.role, kind).then(function (r) {
      if (!r || r.error) return;
      var ev = r.events.filter(function (e) { return e.kind === 'reward'; })[0];
      if (ev) toast('Dopi: +' + ev.pts + ' ✦ · ' + (L.REWARDS[kind] ? L.REWARDS[kind].label : kind));
      handleEvents(r.events);
    }).catch(function () { /* un premio fallido nunca debe estorbar a la acción original */ });
  }

  function weekly(weekKey, racha) {
    if (!ctx) return Promise.resolve();
    var fb = ctx.fb, ref = L.PetStore.ref(fb, ctx.parejaId), role = ctx.role;
    return fb.runTransaction(fb.db, function (tx) {
      return tx.get(ref).then(function (snap) {
        var now = Date.now(), s = snap.exists() ? snap.data() : L.newState(now);
        if (s.streak && s.streak.lastWeekId === weekKey) return null;
        var ev = L.award(s, role, 'weeklyStreak', now);
        s.streak = { weeks: racha, lastWeekId: weekKey };
        tx.set(ref, s);
        return ev;
      });
    }).then(function (ev) { if (ev) toast('Racha semanal: +' + ev.pts + ' ✦ para Dopi 🔥'); }).catch(function () { });
  }

  function react(kind) { if (ctx && ensureSvg()) D.react(svg, kind); }

  root.MascotaUI = { init: init, stop: stop, show: show, reward: reward, weekly: weekly, react: react };
})(typeof window !== 'undefined' ? window : globalThis);
