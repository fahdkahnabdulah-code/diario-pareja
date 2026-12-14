/* =========================================================
   DOPI — lógica de juego (pura, sin DOM) + helper de Firestore
   Principio: romántica. Las necesidades tienen suelo (FLOOR) y los puntos nunca bajan.
   Vidas: 3. Si NADIE cuida de Dopi, pierde 1 vida cada 48 h; sin vidas se va al álbum
   (se recupera con chispas). Un día en equipo (los dos la cuidáis) devuelve 1 vida.
   El tiempo se calcula "en perezoso": se guarda el valor y la hora
   (lastTick) y al leer se aplica el desgaste hasta ahora. Sin cron.
   ========================================================= */
(function (root) {
  'use strict';

  var H = 3600 * 1000, MIN = 60 * 1000;
  var NEEDS = ['hunger', 'mood', 'energy', 'love', 'clean'];
  var NEED_LABEL = { hunger: 'Comida', mood: 'Ánimo', energy: 'Energía', love: 'Cariño', clean: 'Limpieza' };
  var FLOOR = 5;                       // nunca llega a 0
  var DECAY = { hunger: 4, mood: 3, energy: 2.5, love: 2, clean: 5 };   // puntos por hora (se ensucia rápido)
  var SLEEP_GAIN = 10;                 // energía por hora mientras duerme

  // Alimentos: precio en ✦ y lo que suben a las barras (más caro = más sacia / anima)
  var FOODS = [
    { id: 'apple',      emoji: '🍎', ic: 'manzana', name: 'Manzana', price: 4,  hunger: 12, mood: 2 },
    { id: 'strawberry', emoji: '🍓', ic: 'fresa', name: 'Fresa',   price: 7,  hunger: 15, mood: 6 },
    { id: 'cookie',     emoji: '🍪', ic: 'galleta', name: 'Galleta', price: 10, hunger: 9,  mood: 16 },
    { id: 'pizza',      emoji: '🍕', ic: 'pizza', name: 'Pizza',   price: 24, hunger: 38, mood: 8 },
    { id: 'cake',       emoji: '🍰', ic: 'tarta', name: 'Tarta',   price: 40, hunger: 28, mood: 28, love: 8 }
  ];
  // Juguetes: cada uno lanza un minijuego distinto. 'ball' viene de serie.
  var TOYS = [
    { id: 'ball',    emoji: '⚽', ic: 'pelota',  name: 'Pelota',  price: 0,  mood: 14, energy: 6,  game: { kind: 'catch', ms: 15000, rate: 800, speed: 150 }, stars: [5, 9, 13],     hint: 'Mueve a Dopi con el dedo y atrapa las pelotas', label: 'Atrapa' },
    { id: 'car',     emoji: '🚗', ic: 'coche',   name: 'Coche',   price: 0,  mood: 30, energy: 8,  game: { kind: 'car' },                                      stars: [150, 400, 800], hint: 'Conduce a Dopi: acelera, frena y recoge chispas y gasolina', label: 'Conduce' },
    { id: 'jump',    emoji: '☁️', ic: 'plataforma-nube', name: 'Saltos', price: 0, mood: 26, energy: 8, game: { kind: 'jump' },                                  stars: [60, 150, 300],  hint: 'Salta de plataforma en plataforma sin caer', label: 'Salta' },
    { id: 'console', emoji: '🎮', ic: 'estrella', name: 'Reflejos', price: 50, mood: 38, energy: 10, game: { kind: 'pop', mode: 'flash', ms: 15000, rate: 560 },    stars: [8, 13, 18],    hint: 'Toca las estrellas, ¡rápido!', label: 'Reflejos' }
  ];
  var FREE_TOYS = ['ball', 'car', 'jump'];
  var MIN_PLAY_ENERGY = 15;
  var RECORD_BONUS = 3;                // ✦ extra por batir tu propio récord
  function toyById(id) { return TOYS.filter(function (t) { return t.id === id; })[0]; }
  function toyOwned(state, id) { return FREE_TOYS.indexOf(id) >= 0 || !!(state && state.owned && state.owned.indexOf('toy-' + id) >= 0); }
  var START_FOOD = { apple: 10 };
  var FULL_AT = 96;                    // a partir de aquí no quiere más comida
  function foodById(id) { return FOODS.filter(function (f) { return f.id === id; })[0]; }
  function foodOf(state) { return (state && state.food) || Object.assign({}, START_FOOD); }

  var ACTIONS = {
    feed:     { label: 'Dar de comer', mood: 'eat',   ms: 2400, cd: 0,      delta: {},                                   pts: 2, xp: 4, dailyMax: 4 },
    play:     { label: 'Jugar',        mood: 'play',  ms: 3000, cd: 0, delta: {},                                pts: 2, xp: 4, dailyMax: 6 },
    pet:      { label: 'Acariciar',    mood: 'pet',   ms: 2200, cd: 30 * MIN, delta: { love: 20, mood: 5 },              pts: 1, xp: 2, dailyMax: 6 },
    clean:    { label: 'Bañar',        mood: 'love',  ms: 2600, cd: 3 * H,  delta: { clean: 100, mood: 8 },              pts: 5, xp: 8 },
    sleep:    { label: 'Arropar',      mood: 'sleepy',ms: 0,    cd: 8 * H,  delta: { energy: 10 },                       pts: 3, xp: 5 },
    surprise: { label: 'Mimo sorpresa',mood: 'party', ms: 3200, cd: 24 * H, delta: { hunger: 15, mood: 15, energy: 15, love: 15 }, pts: 5, xp: 10, notify: true }
  };

  // Puntos (chispas ✦) por usar la app de pareja
  var REWARDS = {
    diary:        { pts: 12, xp: 10, dailyMax: 1, label: 'Escribir tu parte del diario' },
    photoCheck:   { pts: 10, xp: 8,  dailyMax: 1, label: 'Completar el check de fotos' },
    poke:         { pts: 1,  xp: 1,  dailyMax: 3, label: 'Enviar un poke' },
    wishDone:     { pts: 15, xp: 12, dailyMax: 1, label: 'Cumplir un deseo de tu pareja' },
    teamDay:      { pts: 10, xp: 0,  dailyMax: 1, label: 'Día en equipo (los dos la cuidáis)' },
    weeklyStreak: { pts: 100, xp: 40, uncapped: true, label: 'Racha semanal completa' },
    reunion:      { pts: 10, xp: 0,  uncapped: true, label: 'Reencuentro tras 3+ días' }
  };

  // Evolución: XP acumulada (nunca baja) + requisito de días en equipo
  // 10 fases: del huevo al "alma gemela". Mucho más lento que antes (≈ 4-5 meses cuidándola los dos).
  var STAGE_MAX = 10;
  var STAGE_XP = [null, 0, 60, 400, 1000, 2000, 3500, 5500, 8000, 11000, 15000];
  var STAGE_TEAMDAYS = [null, 0, 1, 4, 10, 20, 34, 52, 75, 100, 130];
  var SPECIES = ['a', 'b', 'c'];
  var RESET_VER = 3;                   // sube este número para reiniciar a Dopi una vez (la primera vez que alguien abra la app)
  var RECOVER_PRICE = 600;             // ✦ para recuperar un Dopi del álbum
  var ALBUM_MAX = 8;
  var DAILY_PTS_CAP = 60;              // ✦ máx. por persona y día (rachas y logros quedan fuera)
  var DAILY_XP_CAP = { solo: 40, team: 80 };
  var TEAM_MULT = 1.5;
  var LIVES_MAX = 3;
  var LIFE_MS = 48 * H;                // 1 vida por cada 48 h sin que nadie la cuide
  var LIFE_START = Date.UTC(2026, 10, 29, 12, 0, 0);   // las vidas empiezan a contar desde aquí (no castiga el pasado)

  function clamp(v) { return Math.max(FLOOR, Math.min(100, Math.round(v))); }
  function dayId(t) {          // día en Europe/Madrid: 'YYYY-MM-DD'
    return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date(t));
  }
  function hourMadrid(t) {
    return +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hour12: false }).format(new Date(t));
  }

  /* Aplica el desgaste desde lastTick hasta now. Devuelve necesidades nuevas. */
  function decay(state, now) {
    var n = Object.assign({ clean: 80 }, state.needs);   // clean: docs antiguos sin limpieza
    var from = state.lastTick, to = now;
    if (to <= from) return n;
    var sleepEnd = state.sleepingUntil || 0;
    var sleptH = Math.max(0, Math.min(to, sleepEnd) - from) / H;
    var awakeH = (to - from) / H - sleptH;
    NEEDS.forEach(function (k) {
      var rate = DECAY[k];
      var v = n[k] - rate * awakeH - (k === 'energy' ? -SLEEP_GAIN * sleptH : rate * 0.5 * sleptH);
      n[k] = clamp(v);
    });
    return n;
  }

  function isSick(n) {
    var avg = (n.hunger + n.mood + n.energy + n.love) / 4;
    var low = ['hunger', 'mood', 'energy', 'love'].filter(function (k) { return n[k] < 12; }).length;
    return avg < 20 || low >= 3;
  }

  /* Estado de fondo (sin acción en curso). Orden de prioridad documentado. */
  function resolveMood(state, now, people) {
    var n = decay(state, now);
    if (isSick(n)) return { mood: 'sick', reason: 'Necesita a los dos un ratito' };
    if (state.sleepingUntil && state.sleepingUntil > now) return { mood: 'sleepy', reason: 'Está dormida' };
    if (n.hunger < 30) return { mood: 'hungry', reason: 'Tiene hambre' };
    var missing = (people || []).filter(function (p) {
      var la = state.lastAction && state.lastAction[p.uid];
      return !la || now - la.at > 48 * H;
    });
    if (n.love < 30 || missing.length === 1) return { mood: 'sad', reason: missing.length === 1 ? 'Echa de menos a ' + missing[0].name : 'Quiere mimos', missing: missing[0] && missing[0].uid };
    if (n.energy < 25) return { mood: 'sleepy', reason: 'Está cansada' };
    var today = state.days && state.days[dayId(now)];
    if (today && today.team && NEEDS.every(function (k) { return n[k] > 60; })) return { mood: 'love', reason: 'Hoy la habéis cuidado los dos' };
    return { mood: 'happy', reason: 'Está contenta' };
  }

  /* Vidas: se calculan "en perezoso" desde el último cuidado de cualquiera de los dos. */
  function lifeAnchor(s) {
    var a = Math.max(s.lifeAt || 0, LIFE_START), la = s.lastAction || {};
    Object.keys(la).forEach(function (k) { if (la[k] && la[k].at > a) a = la[k].at; });
    return a;
  }
  function lifeStatus(s, now) {
    var base = s.lives == null ? LIVES_MAX : s.lives;
    if (!s.species || s.nameSet === false) return { lives: base, max: LIVES_MAX, anchor: 0, idle: 0, lost: 0, dead: false, nextLossAt: null, diesAt: null };
    var anchor = lifeAnchor(s), idle = Math.max(0, now - anchor), lost = Math.floor(idle / LIFE_MS);
    var lives = Math.max(0, base - lost);
    return { lives: lives, max: LIVES_MAX, anchor: anchor, idle: idle, lost: lost, dead: lives <= 0,
             nextLossAt: lives > 0 ? anchor + (lost + 1) * LIFE_MS : null, diesAt: anchor + base * LIFE_MS };
  }

  function cooldownLeft(state, uid, type, now) {
    var c = state.cooldowns && state.cooldowns[uid] && state.cooldowns[uid][type];
    return c ? Math.max(0, c - now) : 0;
  }


  /* ✦ ganadas hoy por persona con tope diario. 'uncapped' (racha, logros) no cuenta. */
  function earn(s, d, uid, pts, uncapped) {
    if (uncapped) { s.points += pts; return pts; }
    d[uid] = d[uid] || { actions: 0, pets: 0 };
    var left = Math.max(0, DAILY_PTS_CAP - (d[uid].earned || 0));
    var g = Math.min(pts, left);
    d[uid].earned = (d[uid].earned || 0) + g;
    s.points += g;
    return g;
  }

  /* Aplica una acción de cuidado. Puro: devuelve { state, events } o { error } */
  function applyAction(state, uid, type, now, people, opts) {
    var A = ACTIONS[type];
    if (!A) return { error: 'acción desconocida' };
    var life = lifeStatus(state, now);
    if (life.dead) return { error: 'muerta' };
    var left = cooldownLeft(state, uid, type, now);
    if (left > 0) return { error: 'cooldown', left: left };
    if (type === 'sleep') {
      var h = hourMadrid(now), n0 = decay(state, now);
      if (!(h >= 21 || h < 10) && n0.energy >= 70) return { error: 'no-tiene-sueño' };
    }
    var s = JSON.parse(JSON.stringify(state));
    var events = [];
    s.needs = decay(state, now);
    var delta = A.delta, food = null, bonus = 0, toy = null, stars = 0;
    if (type === 'feed') {
      food = foodById(opts && opts.food);
      if (!food) return { error: 'alimento-desconocido' };
      s.food = s.food || Object.assign({}, START_FOOD);
      if ((s.food[food.id] || 0) < 1) return { error: 'sin-comida' };
      if (s.needs.hunger >= FULL_AT) return { error: 'lleno' };
      s.food[food.id]--;
      delta = { hunger: food.hunger, mood: food.mood || 0, love: food.love || 0 };
    }
    if (type === 'play') {
      toy = toyById(opts && opts.toy);
      if (!toy) return { error: 'juguete-desconocido' };
      if (!toyOwned(state, toy.id)) return { error: 'sin-juguete' };
      if (s.needs.energy < MIN_PLAY_ENERGY) return { error: 'cansada' };
      stars = Math.max(0, Math.min(3, (opts.stars | 0)));
      bonus = stars;
      delta = { mood: Math.round(toy.mood * (0.55 + 0.15 * stars)), energy: -toy.energy, hunger: -3, love: Math.round((toy.love || 0) * stars / 3) };
    }
    Object.keys(delta).forEach(function (k) { s.needs[k] = clamp(s.needs[k] + delta[k]); });
    s.lastTick = now;
    if (type === 'sleep') s.sleepingUntil = now + 6 * H;
    else if (s.sleepingUntil && s.sleepingUntil > now && type !== 'pet') s.sleepingUntil = now; // despertarla

    s.cooldowns = s.cooldowns || {}; s.cooldowns[uid] = s.cooldowns[uid] || {};
    s.cooldowns[uid][type] = now + A.cd;

    // reencuentro: vuelve tras ≥3 días
    var prev = s.lastAction && s.lastAction[uid];
    if (prev && now - prev.at > 72 * H) events.push(award(s, uid, 'reunion', now));
    s.lastAction = s.lastAction || {}; s.lastAction[uid] = { type: type, at: now };
    s.lives = life.lives; s.lifeAt = now;                // cuidar reinicia la cuenta atrás de las vidas

    // registro del día
    var d = dayFor(s, now);
    d[uid] = d[uid] || { actions: 0, pets: 0 };
    d[uid].actions++;
    var counter = type === 'pet' ? 'pets' : type === 'feed' ? 'feeds' : type === 'play' ? 'plays' : null;
    var counts = !counter || (d[uid][counter] = (d[uid][counter] || 0) + 1) <= A.dailyMax;
    var gained = counts ? earn(s, d, uid, A.pts + bonus) : 0;
    if (type === 'play' && toy) {                       // récords por juguete: s.records[juguete][uid]
      var sc = Math.max(0, Math.min(99999, (opts && opts.score) | 0));
      if (sc > 0) {
        s.records = s.records || {}; var rec = s.records[toy.id] = s.records[toy.id] || {};
        var prevBest = rec[uid] || 0, other = (people || []).filter(function (p) { return p.uid !== uid; })[0], otherBest = other ? (rec[other.uid] || 0) : 0;
        if (sc > prevBest) {
          rec[uid] = sc;
          var extra = prevBest > 0 ? earn(s, d, uid, RECORD_BONUS) : 0; gained += extra;
          events.push({ kind: 'record', toy: toy.id, score: sc, prev: prevBest, partner: otherBest, beatPartner: otherBest > 0 && sc > otherBest && prevBest <= otherBest, pts: extra });
        }
      }
    }
    if (counts) events.push(addXp(s, d, A.xp + bonus, now));
    events.push({ kind: 'action', type: type, uid: uid, pts: gained, food: food ? food.id : null, toy: toy ? toy.id : null, stars: stars });

    // ¿hoy ya habéis cuidado los dos? -> bonus visible una vez
    var both = (people || []).every(function (p) { return d[p.uid] && d[p.uid].actions > 0; });
    if (both && !d.team) {
      d.team = true; s.teamDaysTotal = (s.teamDaysTotal || 0) + 1; events.push(award(s, uid, 'teamDay', now)); events.push({ kind: 'teamDay' });
      if (s.lives < LIVES_MAX) { s.lives++; events.push({ kind: 'life', lives: s.lives }); }   // día en equipo: +1 vida
    }

    updateHarmony(s, now, people);
    var evo = checkEvolution(s, now);
    if (evo) events.push(evo);
    return { state: s, events: events.filter(Boolean), mood: A.mood, ms: A.ms };
  }

  /* Recompensa por usar la app (diario, fotos, poke, racha) */
  function award(s, uid, kind, now) {
    var R = REWARDS[kind]; if (!R) return null;
    var d = dayFor(s, now);
    d.rewards = d.rewards || {}; var key = uid + ':' + kind;
    if (R.dailyMax && (d.rewards[key] || 0) >= R.dailyMax) return null;
    d.rewards[key] = (d.rewards[key] || 0) + 1;
    var g = earn(s, d, uid, R.pts, R.uncapped);
    if (R.xp) addXp(s, d, R.xp, now);
    return { kind: 'reward', reward: kind, uid: uid, pts: g };
  }

  function dayFor(s, now) {
    s.days = s.days || {};
    var id = dayId(now);
    s.days[id] = s.days[id] || { xp: 0 };
    // conserva solo 21 días en el documento (el histórico va a petDays/)
    var keys = Object.keys(s.days).sort();
    while (keys.length > 21) delete s.days[keys.shift()];
    return s.days[id];
  }

  function addXp(s, d, base, now) {
    var team = !!d.team;
    var gain = Math.round(base * (team ? TEAM_MULT : 1));
    var cap = team ? DAILY_XP_CAP.team : DAILY_XP_CAP.solo;
    gain = Math.max(0, Math.min(gain, cap - d.xp));
    d.xp += gain; s.xp += gain;
    return gain ? { kind: 'xp', gain: gain, team: team } : null;
  }

  /* Armonía: mix = días en equipo / días con actividad (14 días)
              share = parte de acciones de la persona A */
  function updateHarmony(s, now, people) {
    var ids = Object.keys(s.days || {}).sort().slice(-14);
    var active = 0, team = 0, a = 0, b = 0;
    var A = people && people[0] && people[0].uid, B = people && people[1] && people[1].uid;
    ids.forEach(function (id) {
      var d = s.days[id];
      var acts = (d[A] ? d[A].actions : 0) + (d[B] ? d[B].actions : 0);
      if (acts) active++;
      if (d.team) team++;
      a += d[A] ? d[A].actions : 0; b += d[B] ? d[B].actions : 0;
    });
    var target = active ? team / active : 0.5;
    s.harmony = {
      mix: +(0.6 * target + 0.4 * ((s.harmony && s.harmony.mix) || 0.5)).toFixed(2),   // suavizado
      share: a + b ? +(a / (a + b)).toFixed(2) : 0.5,
      teamDays14: team
    };
  }

  function checkEvolution(s, now) {
    var next = s.stage + 1;
    if (next > STAGE_MAX) return null;
    if (s.xp < STAGE_XP[next] || (s.teamDaysTotal || 0) < STAGE_TEAMDAYS[next]) return null;
    if (isSick(s.needs)) { s.evolvePending = true; return { kind: 'evolveWaiting' }; }   // espera a que se recupere
    s.stage = next; s.evolvePending = false;
    s.evolvedAt = s.evolvedAt || {}; s.evolvedAt[next] = now;
    if (next >= STAGE_MAX) markDone(s, now);
    return { kind: 'evolve', stage: next };
  }

  function markDone(s, now) {
    var sp = s.species || 'a';
    s.speciesDone = s.speciesDone || [];
    if (s.speciesDone.indexOf(sp) < 0) s.speciesDone.push(sp);
    s.finishedAt = s.finishedAt || now;
  }

  function progress(s) {
    if (s.stage >= STAGE_MAX) return { pct: 100, xpLeft: 0, teamLeft: 0 };
    var a = STAGE_XP[s.stage], b = STAGE_XP[s.stage + 1];
    return {
      pct: Math.min(100, Math.round((s.xp - a) / (b - a) * 100)),
      xpLeft: Math.max(0, b - s.xp),
      teamLeft: Math.max(0, STAGE_TEAMDAYS[s.stage + 1] - (s.teamDaysTotal || 0))
    };
  }

  function newState(now) {
    return {
      ver: RESET_VER, species: null, name: 'Dopi', nameSet: false, stage: 1, xp: 0, points: 0, album: [], cycles: 0, recovered: 0, speciesDone: [],
      needs: { hunger: 80, mood: 80, energy: 80, love: 80, clean: 80 }, lastTick: now, sleepingUntil: 0, lives: LIVES_MAX, lifeAt: now,
      harmony: { mix: 0.5, share: 0.5, teamDays14: 0 }, teamDaysTotal: 0,
      equipped: { hat: 'none', face: 'none', neck: 'none', room: 'cozy' }, owned: ['cozy'],
      cooldowns: {}, lastAction: {}, days: {}, streak: { weeks: 0, lastWeekId: null }, food: Object.assign({}, START_FOOD)
    };
  }

  /* "Abdu la alimentó hace 2 h" */
  var VERB = { feed: 'le dio de comer', play: 'jugó con ella', pet: 'la acarició', clean: 'la bañó', sleep: 'la arropó', surprise: 'le dio un mimo sorpresa' };
  function ago(ms) {
    var m = Math.round(ms / MIN);
    if (m < 1) return 'ahora mismo';
    if (m < 60) return 'hace ' + m + ' min';
    var h = Math.round(m / 60);
    if (h < 24) return 'hace ' + h + ' h';
    var d = Math.round(h / 24); return d === 1 ? 'ayer' : 'hace ' + d + ' días';
  }
  function logLine(name, type, at, now) { return name + ' ' + VERB[type] + ' · ' + ago(now - at); }

  /* -------- Firestore (SDK modular v9+). Pasa las funciones que uses:
     import { doc, runTransaction, collection, addDoc, serverTimestamp, setDoc } from 'firebase/firestore'
     PetStore.act({ db, doc, runTransaction, collection }, coupleId, people, uid, 'feed')         */

  function cleanName(n) { return String(n || '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'Dopi'; }
  var PER_DOPI = ['species', 'name', 'nameSet', 'stage', 'xp', 'teamDaysTotal', 'evolvedAt', 'evolvePending', 'finishedAt', 'cycleAsked'];
  function snapOf(s) {
    var o = { id: 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), savedAt: Date.now() };
    PER_DOPI.forEach(function (k) { if (s[k] !== undefined) o[k] = s[k]; });
    return o;
  }
  function applySnap(s, o) {
    PER_DOPI.forEach(function (k) { if (o[k] !== undefined) s[k] = o[k]; else delete s[k]; });
    s.nameSet = true;
  }
  function freshFrom(s, species, name) {
    var n = newState(Date.now());
    PER_DOPI.forEach(function (k) { if (n[k] !== undefined) s[k] = n[k]; else delete s[k]; });
    s.species = species; s.name = name; s.nameSet = true;
  }

  /* Sin vidas: la Dopi pasa al álbum (con marca de que se fue) y llega un huevo nuevo sin elegir. */
  function applyDeath(state, now) {
    var s = JSON.parse(JSON.stringify(state));
    var album = (s.album || []).slice();
    var snap = snapOf(s); snap.died = true; snap.diedAt = now;
    album.push(snap);
    while (album.length > ALBUM_MAX) album.shift();
    var n = newState(now);
    PER_DOPI.forEach(function (k) { if (n[k] !== undefined) s[k] = n[k]; else delete s[k]; });
    s.nameSet = false; s.species = null; s.name = 'Dopi';
    s.needs = n.needs; s.lastTick = now; s.sleepingUntil = 0; s.harmony = n.harmony;
    s.lives = LIVES_MAX; s.lifeAt = now; delete s.avisosVida;
    s.album = album; s.deaths = (s.deaths || 0) + 1;
    s.lastDeath = { name: state.name || 'Dopi', species: state.species || 'a', stage: state.stage || 1, at: now, notified: false };
    return s;
  }

  var PetStore = {
    ref: function (fb, coupleId) { return fb.doc(fb.db, 'parejas', coupleId, 'mascota', 'estado'); },
    act: function (fb, coupleId, people, uid, type, opts) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var now = Date.now();
          var s = snap.exists() ? snap.data() : newState(now);
          var r = applyAction(s, uid, type, now, people, opts);
          if (r.error) return r;
          tx.set(ref, r.state);
          var logRef = fb.doc(fb.collection(fb.db, 'parejas', coupleId, 'mascotaLog'));
          tx.set(logRef, { uid: uid, type: type, at: now, pts: (r.events.find(function (e) { return e.kind === 'action'; }) || {}).pts || 0 });
          var d = r.state.days[dayId(now)];
          tx.set(fb.doc(fb.db, 'parejas', coupleId, 'mascotaDias', dayId(now)), d, { merge: true });
          return r;
        });
      });
    },
    // Guarda solo el récord de un juguete (sin cuidar a Dopi): red de seguridad por si la acción de jugar
    // falla al terminar la partida (cansada, sin conexión, muerta…) y el récord se perdería.
    recordScore: function (fb, coupleId, uid, toyId, score) {
      var ref = PetStore.ref(fb, coupleId);
      var sc = Math.max(0, Math.min(99999, score | 0));
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          if (!snap.exists() || !toyById(toyId) || sc <= 0) return { saved: false };
          var s = snap.data(), prev = ((s.records || {})[toyId] || {})[uid] || 0;
          if (sc <= prev) return { saved: false, prev: prev };
          var rec = {}; rec[toyId] = {}; rec[toyId][uid] = sc;
          tx.set(ref, { records: rec }, { merge: true });
          return { saved: true, prev: prev, score: sc };
        });
      });
    },
    reward: function (fb, coupleId, people, uid, kind) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var now = Date.now(); var s = snap.exists() ? snap.data() : newState(now);
          var ev = award(s, uid, kind, now); if (!ev) return { error: 'límite-diario' };
          var evo = checkEvolution(s, now);
          tx.set(ref, s); return { state: s, events: [ev, evo].filter(Boolean) };
        });
      });
    },
    buy: function (fb, coupleId, item) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.data();
          if (s.owned.indexOf(item.id) >= 0) return { error: 'ya-lo-tenéis' };
          if (s.points < item.price) return { error: 'faltan-chispas', left: item.price - s.points };
          if (item.stage && s.stage < item.stage) return { error: 'etapa', stage: item.stage };
          s.points -= item.price; s.owned.push(item.id);
          tx.update(ref, { points: s.points, owned: s.owned }); return { state: s };
        });
      });
    },
    buyToy: function (fb, coupleId, toyId) {
      var ref = PetStore.ref(fb, coupleId), t = toyById(toyId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.exists() ? snap.data() : newState(Date.now());
          if (!t) return { error: 'juguete-desconocido' };
          if (toyOwned(s, t.id)) return { error: 'ya-lo-tenéis' };
          if (s.points < t.price) return { error: 'faltan-chispas', left: t.price - s.points };
          s.points -= t.price; s.owned = (s.owned || []).concat('toy-' + t.id);
          tx.set(ref, s); return { state: s };
        });
      });
    },
    buyFood: function (fb, coupleId, foodId, qty) {
      var ref = PetStore.ref(fb, coupleId), f = foodById(foodId);
      qty = Math.max(1, qty | 0);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.exists() ? snap.data() : newState(Date.now());
          if (!f) return { error: 'alimento-desconocido' };
          var cost = f.price * qty;
          if (s.points < cost) return { error: 'faltan-chispas', left: cost - s.points };
          s.food = s.food || Object.assign({}, START_FOOD);
          if ((s.food[f.id] || 0) + qty > 99) return { error: 'despensa-llena' };
          s.points -= cost; s.food[f.id] = (s.food[f.id] || 0) + qty;
          tx.set(ref, s); return { state: s };
        });
      });
    },
    reset: function (fb, coupleId) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var old = snap.exists() ? snap.data() : {};
          var s = newState(Date.now()); s.resetAt = Date.now();
          if (old.records) s.records = old.records;            // los récords de los juegos se conservan
          tx.set(ref, s); return { state: s };
        });
      });
    },
    /* reinicio de una sola vez cuando sube RESET_VER (nueva versión de Dopi) */
    resetIfOld: function (fb, coupleId) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          if (!snap.exists()) return { skipped: true };
          var old = snap.data();
          if ((old.ver || 0) >= RESET_VER) return { skipped: true, state: old };
          var s = newState(Date.now()); s.resetAt = Date.now();
          if (old.records) s.records = old.records;
          tx.set(ref, s); return { state: s, reset: true };
        });
      });
    },
    /* elegir huevo (especie) y nombre: solo la primera vez de cada Dopi; gana quien lo guarde antes */
    start: function (fb, coupleId, species, name) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.exists() ? snap.data() : newState(Date.now());
          if (s.species && s.nameSet) return { state: s, already: true };
          s.species = SPECIES.indexOf(species) >= 0 ? species : 'a';
          s.name = cleanName(name); s.nameSet = true; s.ver = RESET_VER;
          tx.set(ref, s); return { state: s };
        });
      });
    },
    /* ya la tenéis crecida: seguir con ella (no volver a preguntar) */
    keep: function (fb, coupleId) {
      return fb.updateDoc(PetStore.ref(fb, coupleId), { cycleAsked: true });
    },
    /* si se quedó sin vidas (nadie la cuidó), pasa al álbum; lo comprueba quien abra la app */
    checkDeath: function (fb, coupleId) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          if (!snap.exists()) return { skipped: true };
          var s = snap.data(), now = Date.now();
          if (!lifeStatus(s, now).dead) return { skipped: true, state: s };
          var ns = applyDeath(s, now);
          tx.set(ref, ns); return { died: true, state: ns };
        });
      });
    },
    /* terminar el ciclo: la Dopi actual pasa al álbum y llega un huevo nuevo */
    newCycle: function (fb, coupleId, species, name) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.data();
          if (!s || s.stage < STAGE_MAX) return { error: 'no-crecida' };
          var album = (s.album || []).slice();
          if (album.length >= ALBUM_MAX) return { error: 'album-lleno' };
          markDone(s, Date.now());
          album.push(snapOf(s));
          freshFrom(s, SPECIES.indexOf(species) >= 0 ? species : 'a', cleanName(name));
          s.album = album; s.cycles = (s.cycles || 0) + 1;
          tx.set(ref, s); return { state: s };
        });
      });
    },
    /* recuperar del álbum: se intercambia con la actual (la actual no se pierde) */
    recover: function (fb, coupleId, albumId) {
      var ref = PetStore.ref(fb, coupleId);
      return fb.runTransaction(fb.db, function (tx) {
        return tx.get(ref).then(function (snap) {
          var s = snap.data(); if (!s) return { error: 'sin-estado' };
          var album = (s.album || []).slice();
          var i = album.findIndex(function (a) { return a.id === albumId; });
          if (i < 0) return { error: 'no-existe' };
          if ((s.points || 0) < RECOVER_PRICE) return { error: 'faltan-chispas', left: RECOVER_PRICE - (s.points || 0) };
          var back = album[i], cur = snapOf(s);
          if (s.species && s.nameSet !== false) album[i] = cur; else album.splice(i, 1);   // huevo sin elegir: no se guarda
          s.points -= RECOVER_PRICE;
          applySnap(s, back);
          s.lives = LIVES_MAX; s.lifeAt = Date.now(); delete s.avisosVida;
          s.album = album; s.recovered = (s.recovered || 0) + 1;
          tx.set(ref, s); return { state: s };
        });
      });
    },
    equip: function (fb, coupleId, slot, id) {
      var patch = {}; patch['equipped.' + slot] = id;
      return fb.updateDoc(PetStore.ref(fb, coupleId), patch);
    }
  };

  /* Catálogo de la tienda (estático en código; en Firestore solo "owned") */
  var SHOP = [
    { id: 'beanie',  slot: 'hat',  name: 'Gorro de lana',     price: 270 },
    { id: 'beret',   slot: 'hat',  name: 'Boina',             price: 360 },
    { id: 'cap',     slot: 'hat',  name: 'Gorra',             price: 270 },
    { id: 'flowers', slot: 'hat',  name: 'Diadema de flores', price: 420 },
    { id: 'horns',   slot: 'hat',  name: 'Cuernitos',         price: 480 },
    { id: 'party',   slot: 'hat',  name: 'Gorro de fiesta',   price: 300 },
    { id: 'crown',   slot: 'hat',  name: 'Corona',            price: 1350, stage: 8 },
    { id: 'round',   slot: 'face', name: 'Gafas redondas',    price: 330 },
    { id: 'hearts',  slot: 'face', name: 'Gafas corazón',     price: 480 },
    { id: 'stache',  slot: 'face', name: 'Bigote postizo',    price: 240 },
    { id: 'scarf',   slot: 'neck', name: 'Bufanda a rayas',   price: 360 },
    { id: 'bowtie',  slot: 'neck', name: 'Pajarita',          price: 270 },
    { id: 'collar',  slot: 'neck', name: 'Collar con corazón',price: 660, stage: 5 },
    { id: 'bandana', slot: 'neck', name: 'Pañuelo',           price: 270 },
    { id: 'cozy',    slot: 'room', name: 'Cuarto acogedor',   price: 0 },
    { id: 'beach',   slot: 'room', name: 'Playa',             price: 960 },
    { id: 'garden',  slot: 'room', name: 'Jardín',            price: 840 },
    { id: 'attic',   slot: 'room', name: 'Buhardilla de estrellas', price: 1200, stage: 5 }
  ];

  root.PetLogic = {
    TOYS: TOYS, MIN_PLAY_ENERGY: MIN_PLAY_ENERGY, toyById: toyById, toyOwned: toyOwned,
    FOODS: FOODS, FULL_AT: FULL_AT, foodById: foodById, foodOf: foodOf,
    NEEDS: NEEDS, NEED_LABEL: NEED_LABEL, ACTIONS: ACTIONS, REWARDS: REWARDS, SHOP: SHOP,
    STAGE_XP: STAGE_XP, STAGE_TEAMDAYS: STAGE_TEAMDAYS, STAGE_MAX: STAGE_MAX, SPECIES: SPECIES, RESET_VER: RESET_VER, RECOVER_PRICE: RECOVER_PRICE, ALBUM_MAX: ALBUM_MAX,
    LIVES_MAX: LIVES_MAX, LIFE_MS: LIFE_MS, lifeStatus: lifeStatus, applyDeath: applyDeath,
    newState: newState, decay: decay, resolveMood: resolveMood, applyAction: applyAction, award: award,
    cooldownLeft: cooldownLeft, progress: progress, isSick: isSick, logLine: logLine, ago: ago, dayId: dayId,
    PetStore: PetStore
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PetLogic;
})(typeof window !== 'undefined' ? window : globalThis);
