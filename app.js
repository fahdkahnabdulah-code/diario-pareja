// ─────────────────────────────────────────────
// Configuración de Firebase
// ─────────────────────────────────────────────
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-auth.js";
import {
  getFirestore, collection, doc, setDoc, addDoc, deleteDoc,
  getDocs, getDoc, query, orderBy, onSnapshot, arrayUnion, runTransaction, updateDoc
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { Deseos } from "./deseos.js";
import { Nosotros } from "./nosotros.js";
import {
  getStorage, ref as storageRef, uploadBytes, getDownloadURL
} from "https://www.gstatic.com/firebasejs/10.12.0/firebase-storage.js";

const firebaseConfig = {
  apiKey: "AIzaSyAmU2l0p_o1JGeDkereu3uUFDhAVpEYlAw",
  authDomain: "planning-with-ai-7a738.firebaseapp.com",
  projectId: "planning-with-ai-7a738",
  storageBucket: "planning-with-ai-7a738.firebasestorage.app",
  messagingSenderId: "686867753267",
  appId: "1:686867753267:web:1c3b67cd135494b711f646"
};

const firebaseApp = initializeApp(firebaseConfig);
const auth = getAuth(firebaseApp);
const db = getFirestore(firebaseApp);
const storage = getStorage(firebaseApp);

// ─────────────────────────────────────────────
// Roles fijos — solo estos correos tienen acceso
// ─────────────────────────────────────────────
const EMAIL_ROLES = {
  'ciliagomezalba@gmail.com': { role: 'cilia', partner: 'fahd', parejaId: 'nuestra-pareja', displayName: 'Alba' },
  'fahdkahnabdulah@gmail.com': { role: 'fahd', partner: 'cilia', parejaId: 'nuestra-pareja', displayName: 'Abdu' },
  'prueba@test.com': { role: 'fahd', partner: 'cilia', parejaId: 'demo', displayName: 'Cuenta de prueba' }
};

function nombrePorRol(rol) {
  const info = Object.values(EMAIL_ROLES).find(r => r.role === rol);
  return info?.displayName || '';
}

let currentRole = null; // se rellena en onAuthStateChanged
let pokeUnsub = null; // desuscriptor del listener de pokes

// ─────────────────────────────────────────────
// Utilidades DOM
// ─────────────────────────────────────────────
const $ = id => document.getElementById(id);

function showScreen(name) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  $(`screen-${name}`).classList.add('active');
}

function showTab(name) {
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('active'));
  document.querySelector(`.tab[data-tab="${name}"]`).classList.add('active');
  $(`tab-${name}`).classList.add('active');
  if (name === 'historial') cargarHistorialActivo();
  if (name === 'mascota' && window.MascotaUI) MascotaUI.show();
  if (name === 'nosotros') Nosotros.mostrar();
  if (name === 'fechas') {
    calMonthOffset = 0;
    renderDiasJuntos();
    renderCalendar();
    loadFechasImportantes();
    loadEventosCustom().then(() => { renderCalendar(); loadFechasImportantes(); });
  }
}

function setMsg(id, text, color = 'var(--text-muted)') {
  const el = $(id);
  if (!el) return;
  el.textContent = text;
  el.style.color = color;
}

// ─────────────────────────────────────────────
// Autenticación
// ─────────────────────────────────────────────
$('btn-login').addEventListener('click', async () => {
  const email = $('login-email').value.trim().toLowerCase();
  const pass = $('login-password').value;
  if (!EMAIL_ROLES[email]) {
    setMsg('login-error', 'Este correo no tiene acceso a esta app.', '#a32d2d');
    return;
  }
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    setMsg('login-error', 'Correo o contraseña incorrectos.', '#a32d2d');
  }
});

$('btn-register').addEventListener('click', async () => {
  const email = $('login-email').value.trim().toLowerCase();
  const pass = $('login-password').value;
  if (!EMAIL_ROLES[email]) {
    setMsg('login-error', 'Este correo no tiene acceso a esta app.', '#a32d2d');
    return;
  }
  if (pass.length < 6) { setMsg('login-error', 'La contraseña debe tener al menos 6 caracteres.', '#a32d2d'); return; }
  try {
    await createUserWithEmailAndPassword(auth, email, pass);
  } catch (e) {
    setMsg('login-error', 'No se pudo crear la cuenta. ¿Ya existe?', '#a32d2d');
  }
});

// Cerrar sesión pide confirmación (la ✕ de arriba se pulsa fácil sin querer)
function abrirConfirmLogout() { $('modal-logout').hidden = false; $('btn-logout-cancel').focus(); }
function cerrarConfirmLogout() { $('modal-logout').hidden = true; }
$('btn-logout').addEventListener('click', abrirConfirmLogout);
$('btn-logout-cancel').addEventListener('click', cerrarConfirmLogout);
$('btn-logout-ok').addEventListener('click', () => { cerrarConfirmLogout(); signOut(auth); });
$('modal-logout').addEventListener('click', e => { if (e.target.id === 'modal-logout') cerrarConfirmLogout(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modal-logout').hidden) cerrarConfirmLogout(); });

// Si Firebase tarda demasiado (sin conexión, red lenta), no dejar la pantalla de carga para siempre
const cargaTimeout = setTimeout(() => {
  const el = $('screen-cargando');
  if (el && el.classList.contains('active')) {
    const t = $('cargando-texto');
    if (t) t.textContent = 'Tarda más de lo normal… comprueba tu conexión';
  }
}, 8000);

onAuthStateChanged(auth, user => {
  clearTimeout(cargaTimeout);
  if (user) {
    const email = (user.email || '').toLowerCase();
    const roleInfo = EMAIL_ROLES[email];
    if (!roleInfo) {
      // Correo no autorizado — se cierra sesión inmediatamente
      signOut(auth);
      setMsg('login-error', 'Este correo no tiene acceso a esta app.', '#a32d2d');
      return;
    }
    currentRole = roleInfo;
    showScreen('app');
    initApp();
  } else {
    currentRole = null;
    if (pokeUnsub) { pokeUnsub(); pokeUnsub = null; }
    if (window.MascotaUI) MascotaUI.stop();
    showScreen('login');
  }
});

// ─────────────────────────────────────────────
// Teclado: tocar en cualquier parte fuera de un campo lo oculta
// (pointerdown para zonas no interactivas — iOS no dispara click ahí —
//  y click para botones, así no se desplaza el botón antes de pulsarlo)
// ─────────────────────────────────────────────
(function setupOcultarTeclado() {
  const esCampo = el => el && el.closest && el.closest('input, textarea, select, [contenteditable="true"]');
  const cerrar = () => {
    const ae = document.activeElement;
    if (ae && ae !== document.body && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) ae.blur();
  };
  document.addEventListener('pointerdown', ev => {
    if (esCampo(ev.target)) return;
    if (ev.target.closest && ev.target.closest('button, a, label, [role="button"]')) return;
    cerrar();
  }, true);
  document.addEventListener('click', ev => {
    if (esCampo(ev.target)) return;
    cerrar();
  });
})();

// ─────────────────────────────────────────────
// Inicialización de la app tras login
// ─────────────────────────────────────────────
async function initApp() {
  prefillNames();
  setupAvatars();
  setupTabs();
  setupHistorialSubtabs();
  setupSaveExport();
  setupEntryDateReload();
  setupVolverHoy();
  setupLockJuntos();
  Deseos.init({
    db, role: () => currentRole, nombre: nombrePorRol, enviarPush, premio: mascotaPremio,
    escapeHtml, escapeAttr, isoWeekKey
  });
  Nosotros.init({
    db, role: () => currentRole, nombre: nombrePorRol, enviarPush,
    escapeHtml, isoWeekKey, inicio: '2024-02-10'
  });
  setupCheckinModal();
  iniciarMascota();
  setupBloqueadaModal();
  setupPoke();
  setupCalendar();
  setupEventos();
  setupAutoGrowTextareas();
  suscribirsePush(); if ('Notification' in window && Notification.permission === 'default') document.addEventListener('pointerup', () => pedirPermisoYSuscribirPush(), { once: true });
  if (currentRole.parejaId === 'demo') await seedDemoData();
  loadCheckinBadge();
  loadRacha();
  await enterComposeForDate(todayISO());
}

// ─────────────────────────────────────────────
// Nombres por defecto según la cuenta (tú siempre a la izquierda)
// ─────────────────────────────────────────────
function prefillNames() {
  const nombreSelf = currentRole.displayName || '';
  const nombrePartner = nombrePorRol(currentRole.partner);
  $('name-self').value = nombreSelf;
  $('name-partner').value = nombrePartner;
  $('avatar-self').textContent = nombreSelf ? nombreSelf[0].toUpperCase() : '?';
  $('avatar-partner').textContent = nombrePartner ? nombrePartner[0].toUpperCase() : '?';
}

// ─────────────────────────────────────────────
// Textareas que crecen solas con el contenido
// ─────────────────────────────────────────────
function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = Math.max(el.scrollHeight, 72) + 'px';
}

function setupAutoGrowTextareas() {
  document.querySelectorAll('textarea').forEach(t => {
    t.addEventListener('input', () => autoGrow(t));
  });
}

// ─────────────────────────────────────────────
// Fecha de hoy
// ─────────────────────────────────────────────
function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function setTodayDate() {
  $('entry-date').value = todayISO();
}

// ─────────────────────────────────────────────
// Avatares dinámicos según nombre
// ─────────────────────────────────────────────
function setupAvatars() {
  ['name-self', 'name-partner'].forEach(id => {
    const avId = id === 'name-self' ? 'avatar-self' : 'avatar-partner';
    $(id).addEventListener('input', () => {
      const val = $(id).value.trim();
      $(avId).textContent = val ? val[0].toUpperCase() : '?';
    });
  });
}

// ─────────────────────────────────────────────
// Navegación por tabs
// ─────────────────────────────────────────────
function setupTabs() {
  document.querySelectorAll('.tab').forEach(btn => {
    btn.addEventListener('click', () => {
      showTab(btn.dataset.tab);
      // Al pulsar la pestaña "Entrada" desde el menú (no al ver una entrada
      // pasada desde el Historial) siempre volvemos al modo de escribir hoy.
      if (btn.dataset.tab === 'nueva') enterComposeForDate(todayISO());
    });
  });
}

function setupEntryDateReload() {
  $('entry-date')?.addEventListener('change', () => {
    if (!$('tab-nueva').classList.contains('viewing-full')) {
      enterComposeForDate($('entry-date').value || todayISO());
    }
  });
}

function setupVolverHoy() {
  $('btn-volver-hoy')?.addEventListener('click', () => {
    showTab('nueva');
    enterComposeForDate(todayISO());
  });
}

function setupBloqueadaModal() {
  const modal = $('modal-bloqueada');
  $('btn-close-bloqueada')?.addEventListener('click', () => { if (modal) modal.hidden = true; });
  modal?.addEventListener('click', (ev) => { if (ev.target === modal) modal.hidden = true; });
}

function mostrarBloqueada(msg) {
  const modal = $('modal-bloqueada');
  if (!modal) return;
  $('bloqueada-msg').textContent = msg;
  modal.hidden = false;
}

// ─────────────────────────────────────────────
// Recoger datos del formulario de entrada
// ─────────────────────────────────────────────
function getFormData() {
  return {
    date: $('entry-date').value,
    nombreSelf: $('name-self').value.trim(),
    nombrePartner: $('name-partner').value.trim(),
    self: {
      sentimiento: $('self_sentimiento').value,
      gracias: $('self_gracias').value,
      pendiente: $('self_pendiente').value,
      pregunta: $('self_pregunta').value
    },
    partner: {
      sentimiento: $('partner_sentimiento').value,
      gracias: $('partner_gracias').value,
      pendiente: $('partner_pendiente').value,
      pregunta: $('partner_pregunta').value
    },
    preguntaDia: ($('pd-question')?.textContent || '').trim(),
    shared: {
      hacer: $('shared_hacer').value,
      recuerdo: $('shared_recuerdo').value,
      sueno: $('shared_sueno').value,
      logro: $('shared_logro').value
    },
    savedAt: new Date().toISOString()
  };
}

// Datos de una entrada (nueva o antigua) vistos desde el rol actual:
// siempre devuelve { nombreSelf, nombrePartner, self, partner } sin importar
// qué cuenta guardó qué — así cada uno ve siempre su lado a la izquierda.
function entradaSegunRol(e) {
  const selfRole = currentRole.role;
  const partnerRole = currentRole.partner;
  if (e.respuestas) {
    return {
      nombreSelf: e.autores?.[selfRole] || nombrePorRol(selfRole),
      nombrePartner: e.autores?.[partnerRole] || nombrePorRol(partnerRole),
      self: e.respuestas[selfRole] || {},
      partner: e.respuestas[partnerRole] || {}
    };
  }
  // Formato antiguo (posición fija p1/p2, sin rol) — se muestra tal cual quedó guardado
  return {
    nombreSelf: e.names?.n1 || '',
    nombrePartner: e.names?.n2 || '',
    self: e.p1 || {},
    partner: e.p2 || {}
  };
}

// ¿Quién ha completado ya su parte de esta entrada? Las entradas del
// formato antiguo (sin "respuestas"/"completado") vienen siempre con las
// dos partes ya escritas de una sola vez, así que se tratan como completas.
function estadoCompletado(e) {
  if (!e.respuestas) return { self: true, partner: true, ambos: true };
  const self = !!e.completado?.[currentRole.role];
  const partner = !!e.completado?.[currentRole.partner];
  return { self, partner, ambos: self && partner };
}

// ─────────────────────────────────────────────
// Guardar entrada en Firestore (espacio compartido)
// ─────────────────────────────────────────────
async function saveEntry() {
  const data = getFormData();
  if (!data.date) { setMsg('save-msg', 'Selecciona una fecha primero.', '#a32d2d'); return; }
  try {
    const ref = doc(db, 'parejas', currentRole.parejaId, 'entradas', data.date);
    // Miramos si ya estaba marcada como completada por mi parte ANTES de
    // guardar, para solo avisar por push la primera vez que la completo
    // (y no cada vez que vuelvo a guardar/editar el mismo día).
    let antesData = null;
    try { antesData = (await getDoc(ref)).data() || null; } catch (e) { /* si falla la lectura previa se guarda igualmente */ }
    const yaCompletadaAntes = !!antesData?.completado?.[currentRole.role];
    const parejaYaCompleta = !!antesData?.completado?.[currentRole.partner];

    // Solo se escribe el propio lado (lo compartido de «Juntos» tiene su propio botón)
    // para no pisar lo que haya guardado ya la otra persona en esta misma fecha.
    const cuerpo = {
      date: data.date,
      autores: { [currentRole.role]: data.nombreSelf },
      respuestas: { [currentRole.role]: data.self },
      completado: { [currentRole.role]: true },
      savedAt: data.savedAt
    };
    // La pregunta del día se guarda con su texto, para que el historial la
    // muestre tal cual fue ese día aunque cambie la lista de preguntas.
    if (data.preguntaDia) cuerpo.preguntaDia = data.preguntaDia;
    await setDoc(ref, cuerpo, { merge: true });
    const esHoy = data.date === todayISO();
    const cuando = esHoy ? 'de hoy' : `del ${fechaLegible(data.date).toLowerCase()}`;
    setMsg('save-msg', `✓ Entrada ${esHoy ? '' : cuando + ' '}guardada y sincronizada`, '#0f6e56');
    Nosotros.registrar('entrada').then(() => Nosotros.evaluar());
    setTimeout(() => setMsg('save-msg', ''), 5000);
    if (!yaCompletadaAntes) {
      // Etiqueta distinta por día: así un aviso nuevo no sustituye en silencio a otro anterior.
      const texto = parejaYaCompleta
        ? `✓ ${currentRole.displayName} ha completado su parte ${cuando}. Ya podéis verla en Historial`
        : `✓ ${currentRole.displayName} ya escribió su parte ${cuando}`;
      enviarPush(currentRole.partner, '+Dopamina', texto, 'entrada-' + data.date);
    }
    if (data.date === todayISO()) mascotaPremio('diary');
    loadRacha();
    // refresca el banner de estado sin recargar el formulario (así no se pierde lo que lleves escrito en «Juntos»)
    editandoEntrada = false;
    try { pintarBannerEstado((await getDoc(ref)).data() || null, data.date); } catch (e2) { /* el banner se actualizará al volver a abrir */ }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (e) {
    setMsg('save-msg', `Error al guardar (${(e && (e.code || e.message)) || 'sin conexión'}). Comprueba tu conexión e inténtalo de nuevo.`, '#a32d2d');
  }
}

// ─────────────────────────────────────────────
// "Juntos": aviso de que tu pareja lo está editando.
// Un aviso suave en juntosLock/{fecha}: caduca solo a los 3 min sin escribir.
// ─────────────────────────────────────────────
const LOCK_MS = 3 * 60 * 1000;     // cuánto dura el aviso sin actividad
const LOCK_LATIDO_MS = 45 * 1000;  // cada cuánto se renueva mientras escribes
const SHARED_IDS = ['shared_hacer', 'shared_recuerdo', 'shared_sueno', 'shared_logro'];
let lockUnsub = null, lockTimer = null, lockData = null, lockPartner = null, lockLatidoAt = 0, sharedDirty = false;
const sharedCampos = new Set();   // campos de «Juntos» que has tocado desde que se abrió la entrada

function lockRef(date) { return doc(db, 'parejas', currentRole.parejaId, 'juntosLock', date); }
function lockVigente(l) {
  return !!(l && l.role === currentRole.partner && Date.now() - new Date(l.at).getTime() < LOCK_MS);
}

function pintarLockJuntos() {
  const tab = $('tab-nueva');
  const sec = $('shared-section');
  if (!sec || !tab || tab.classList.contains('viewing-full')) return;
  let aviso = $('juntos-lock-msg');
  if (!aviso) {
    aviso = document.createElement('p');
    aviso.id = 'juntos-lock-msg';
    aviso.className = 'juntos-lock-msg';
    aviso.hidden = true;
    const ref = $('juntos-aviso');
    ref ? ref.insertAdjacentElement('afterend', aviso) : sec.prepend(aviso);
  }
  const ocupado = !!lockPartner;
  SHARED_IDS.forEach(id => { const el = $(id); if (el) el.disabled = ocupado; });
  sec.classList.toggle('juntos-ocupado', ocupado);
  aviso.hidden = !ocupado;
  if (ocupado) {
    const nombre = lockPartner.name || nombrePorRol(currentRole.partner) || 'Tu pareja';
    const hayTexto = SHARED_IDS.some(id => ($(id)?.value || '').trim());
    aviso.textContent = sharedDirty && hayTexto
      ? `✏️ ${nombre} también está editando «Juntos». Lo que escribiste ahí no se guardará hasta que termine.`
      : `✏️ ${nombre} está editando «Juntos». Se desbloquea solo cuando termine.`;
  }
}

function evaluarLockJuntos() {
  const estabaOcupado = !!lockPartner;
  lockPartner = lockVigente(lockData) ? lockData : null;
  pintarLockJuntos();
  // Al terminar tu pareja, se recoge lo que escribió (si tú no habías tocado nada)
  if (estabaOcupado && !lockPartner && !sharedDirty) recargarSharedJuntos();
}

async function recargarSharedJuntos() {
  try {
    const fecha = $('entry-date').value;
    if (!fecha) return;
    const e = (await getDoc(doc(db, 'parejas', currentRole.parejaId, 'entradas', fecha))).data();
    if (!e || sharedDirty || lockPartner) return;
    SHARED_IDS.forEach(id => { const k = id.replace('shared_', ''); $(id).value = e.shared?.[k] || ''; autoGrow($(id)); });
  } catch (err) { /* se verá al volver a abrir la entrada */ }
}

function vigilarLockJuntos(fecha) {
  if (lockUnsub) { lockUnsub(); lockUnsub = null; }
  if (lockTimer) { clearInterval(lockTimer); lockTimer = null; }
  lockData = null; lockPartner = null; lockLatidoAt = 0; sharedDirty = false; sharedCampos.clear();
  if (!fecha) return;
  lockUnsub = onSnapshot(lockRef(fecha), snap => {
    lockData = snap.exists() ? snap.data() : null;
    evaluarLockJuntos();
  }, () => {});
  lockTimer = setInterval(evaluarLockJuntos, 15000);
}

async function tomarLockJuntos(ev) {
  sharedDirty = true;
  if (ev && ev.target && ev.target.id) sharedCampos.add(ev.target.id);
  const fecha = $('entry-date').value;
  if (!fecha || lockPartner || Date.now() - lockLatidoAt < LOCK_LATIDO_MS) return;
  lockLatidoAt = Date.now();
  try { await setDoc(lockRef(fecha), { role: currentRole.role, name: currentRole.displayName, at: new Date().toISOString() }); }
  catch (e) { lockLatidoAt = 0; }
}

function liberarLockJuntos(fecha) {
  lockLatidoAt = 0;
  if (!fecha) return;
  if (lockPartner) return; // el aviso vigente es de la otra persona
  deleteDoc(lockRef(fecha)).catch(() => {});
}

// Guarda solo «Juntos», y solo los campos que has tocado (no pisa lo que haya escrito tu pareja en los demás)
async function saveJuntos() {
  const MSG = 'save-msg-juntos';
  const fecha = $('entry-date').value;
  if (!fecha) { setMsg(MSG, 'Selecciona una fecha primero.', '#a32d2d'); return; }
  if (lockPartner) { setMsg(MSG, `${nombrePorRol(currentRole.partner)} está editando «Juntos». Espera a que termine.`, '#a32d2d'); return; }
  const campos = [...sharedCampos];
  if (!campos.length) { setMsg(MSG, 'No hay cambios nuevos en «Juntos».', '#6b6b6b'); setTimeout(() => setMsg(MSG, ''), 3000); return; }
  try {
    const ref = doc(db, 'parejas', currentRole.parejaId, 'entradas', fecha);
    let existe = false;
    try { existe = (await getDoc(ref)).exists(); } catch (e) { existe = true; /* si no se puede leer, no se crea estructura nueva */ }
    const shared = {};
    campos.forEach(id => { shared[id.replace('shared_', '')] = $(id).value; });
    const cuerpo = { date: fecha, shared };
    if (!existe) cuerpo.respuestas = {}; // para que el historial no la dé por completa
    await setDoc(ref, cuerpo, { merge: true });
    const escribio = campos.some(id => ($(id).value || '').trim());
    sharedCampos.clear();
    sharedDirty = false;
    liberarLockJuntos(fecha);
    const esHoy = fecha === todayISO();
    setMsg(MSG, `✓ «Juntos» ${esHoy ? '' : 'del ' + fechaLegible(fecha).toLowerCase() + ' '}guardado y sincronizado`, '#0f6e56');
    setTimeout(() => setMsg(MSG, ''), 5000);
    if (escribio) enviarPush(currentRole.partner, '+Dopamina', `✨ ${currentRole.displayName} ha escrito en «Juntos»`, 'juntos-' + fecha);
  } catch (e) {
    setMsg(MSG, `Error al guardar (${(e && (e.code || e.message)) || 'sin conexión'}). Inténtalo de nuevo.`, '#a32d2d');
  }
}

function setupLockJuntos() {
  $('btn-save-juntos')?.addEventListener('click', saveJuntos);
  SHARED_IDS.forEach(id => $(id)?.addEventListener('input', tomarLockJuntos));
  // Si cierras o minimizas la app, se libera enseguida en vez de esperar a que caduque
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && lockLatidoAt) liberarLockJuntos($('entry-date').value);
  });
}

// ─────────────────────────────────────────────
// Exportar a texto plano
// ─────────────────────────────────────────────
function exportEntry() {
  const d = getFormData();
  const n1 = d.nombreSelf || 'Persona 1';
  const n2 = d.nombrePartner || 'Persona 2';
  const text = [
    `Diario de pareja — ${d.date}`,
    ``,
    `=== ${n1} ===`,
    `Cómo me siento: ${d.self.sentimiento || '—'}`,
    `Te agradezco: ${d.self.gracias || '—'}`,
    `Algo que quiero decirte: ${d.self.pendiente || '—'}`,
    `Pregunta del día${d.preguntaDia ? ' (' + d.preguntaDia + ')' : ''}: ${d.self.pregunta || '—'}`,
    ``,
    `=== ${n2} ===`,
    `Cómo me siento: ${d.partner.sentimiento || '—'}`,
    `Te agradezco: ${d.partner.gracias || '—'}`,
    `Algo que quiero decirte: ${d.partner.pendiente || '—'}`,
    `Pregunta del día: ${d.partner.pregunta || '—'}`,
    ``,
    `=== Juntos ===`,
    `Qué nos gustaría hacer: ${d.shared.hacer || '—'}`,
    `Recuerdo favorito: ${d.shared.recuerdo || '—'}`,
    `Nuevo sueño / meta: ${d.shared.sueno || '—'}`,
    `Objetivo cumplido: ${d.shared.logro || '—'}`
  ].join('\n');

  const blob = new Blob([text], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `diario-pareja-${d.date}.txt`;
  a.click();
  URL.revokeObjectURL(url);
}

function setupSaveExport() {
  $('btn-save').addEventListener('click', saveEntry);
  $('btn-export').addEventListener('click', exportEntry);
}

// ─────────────────────────────────────────────
// Cargar historial desde Firestore
// ─────────────────────────────────────────────
async function loadHistory() {
  const list = $('history-list');
  list.innerHTML = '<p class="empty-state">Cargando...</p>';
  try {
    const ref = collection(db, 'parejas', currentRole.parejaId, 'entradas');
    const q = query(ref, orderBy('date', 'desc'));
    const snap = await getDocs(q);

    if (snap.empty) {
      list.innerHTML = '<p class="empty-state">Aún no hay entradas guardadas.</p>';
      return;
    }

    list.innerHTML = '';
    snap.forEach(docSnap => {
      const e = docSnap.data();
      const card = document.createElement('div');
      card.className = 'entry-card';

      const { nombreSelf: n1, nombrePartner: n2, self } = entradaSegunRol(e);
      const { self: yo, ambos } = estadoCompletado(e);

      if (ambos) {
        const preview = self.sentimiento || e.shared?.hacer || '';
        card.innerHTML = `
          <div class="entry-date">${e.date}</div>
          <div class="entry-names">${[n1, n2].filter(Boolean).join(' & ')}</div>
          <div class="entry-preview">${preview || 'Sin texto'}</div>
          <div class="entry-reactions" data-date="${e.date}">${renderReactions(e.reacciones)}</div>
        `;
        card.querySelector('.entry-date').addEventListener('click', () => verEntradaCompleta(e));
        card.querySelector('.entry-names').addEventListener('click', () => verEntradaCompleta(e));
        card.querySelector('.entry-preview').addEventListener('click', () => verEntradaCompleta(e));
        wireReactionButtons(card.querySelector('.entry-reactions'), e.date, e.reacciones);
      } else {
        // Bloqueada: hasta que los dos hayan escrito su parte, nadie ve el
        // contenido del otro (ni siquiera un avance en la vista previa).
        card.classList.add('blocked');
        const texto = yo
          ? `<svg class="dp-ic dp-lbl-ic" style="--ic:16px" aria-hidden="true"><use href="#ic-candado"/></svg>Esperando a que ${n2 || 'tu pareja'} complete su parte`
          : `<svg class="dp-ic dp-lbl-ic" style="--ic:16px" aria-hidden="true"><use href="#ic-pluma"/></svg>Te toca completar tu parte`;
        card.innerHTML = `
          <div class="entry-date">${e.date}</div>
          <div class="entry-lock actionable">${texto}</div>
        `;
        card.querySelector('.entry-lock').addEventListener('click', () => {
          if (yo) {
            mostrarBloqueada(`Ya escribiste tu parte del ${e.date}. En cuanto ${n2 || 'tu pareja'} complete la suya, os llegará un aviso y podréis leerla los dos.`);
          } else {
            showTab('nueva');
            enterComposeForDate(e.date);
          }
        });
      }
      list.appendChild(card);
    });
  } catch (err) {
    list.innerHTML = '<p class="empty-state">Error al cargar. Comprueba tu conexión.</p>';
  }
}

// ─────────────────────────────────────────────
// Pestaña "Entrada" — dos modos:
//  · compose: solo se ve tu propia columna, para escribir/editar tu parte
//    de una fecha (por defecto, hoy).
//  · vista completa: una entrada ya cerrada por los dos, de solo lectura,
//    con las dos columnas visibles (se abre desde el Historial).
// ─────────────────────────────────────────────
async function enterComposeForDate(dateStr) {
  const fecha = dateStr || todayISO();
  editandoEntrada = false;
  $('entry-date').value = fecha;

  const tab = $('tab-nueva');
  tab.classList.remove('viewing-full');
  document.querySelectorAll('#tab-nueva .person-col').forEach(col => col.classList.remove('readonly'));
  document.querySelectorAll('#tab-nueva input, #tab-nueva textarea').forEach(el => { el.disabled = false; });
  $('btn-save').hidden = false;
  $('btn-save-juntos').hidden = false;
  $('btn-volver-hoy').hidden = true;

  prefillNames();
  ['self_sentimiento', 'self_gracias', 'self_pendiente',
   'partner_sentimiento', 'partner_gracias', 'partner_pendiente',
   'self_pregunta', 'partner_pregunta',
   'shared_hacer', 'shared_recuerdo', 'shared_sueno', 'shared_logro'].forEach(id => { $(id).value = ''; });
  fijarPreguntaDia(null);

  let e = null;
  try {
    const ref = doc(db, 'parejas', currentRole.parejaId, 'entradas', fecha);
    const snap = await getDoc(ref);
    if (snap.exists()) e = snap.data();
  } catch (err) {
    // si falla la carga, se deja el formulario en blanco listo para escribir
  }

  if (e) {
    const { self } = entradaSegunRol(e);
    $('self_sentimiento').value = self.sentimiento || '';
    $('self_gracias').value = self.gracias || '';
    $('self_pendiente').value = self.pendiente || '';
    $('self_pregunta').value = self.pregunta || '';
    $('shared_hacer').value = e.shared?.hacer || '';
    $('shared_recuerdo').value = e.shared?.recuerdo || '';
    $('shared_sueno').value = e.shared?.sueno || '';
    $('shared_logro').value = e.shared?.logro || '';
    if (e.preguntaDia) fijarPreguntaDia(e.preguntaDia);
  }

  pintarBannerEstado(e, fecha);
  document.querySelectorAll('#tab-nueva textarea').forEach(autoGrow);
  vigilarLockJuntos(fecha);
  pintarLockJuntos();
}

// Estado de la entrada del día. Si ya enviaste tu parte, en vez del formulario se ve una
// tarjeta «Entrada enviada» (con «Ver / editar mi entrada»); el formulario sigue debajo, oculto.
let editandoEntrada = false;   // true tras pulsar «Ver / editar mi entrada»
let estadoEntradaActual = null; // { e, dateStr } para repintar sin volver a leer

function pintarBannerEstado(e, dateStr) {
  estadoEntradaActual = { e, dateStr };
  const banner = $('entry-status-banner');
  const tab = $('tab-nueva');
  if (!banner) return;
  banner.classList.remove('status-done', 'entry-done');
  tab?.classList.remove('entrada-hecha');
  if (!e) { banner.hidden = true; return; }
  const { self, ambos } = estadoCompletado(e);
  const nombreOtro = nombrePorRol(currentRole.partner) || 'tu pareja';
  const esHoy = dateStr === todayISO();
  const cuando = esHoy ? 'de hoy' : `del ${fechaLegible(dateStr).toLowerCase()}`;
  if (!self) { banner.hidden = true; return; }

  if (editandoEntrada) {
    // Estás viendo/editando tu parte: el formulario se enseña y se deja una nota
    banner.textContent = ambos
      ? `✏️ Editando tu parte ${cuando}. ${nombreOtro} ya escribió la suya.`
      : `✏️ Editando tu parte ${cuando}. Guarda para que se actualice.`;
    banner.classList.add('status-done');
    banner.hidden = false;
    return;
  }

  tab?.classList.add('entrada-hecha');
  banner.classList.add('status-done', 'entry-done');
  banner.innerHTML = `
    <div class="entry-done-check">✓</div>
    <div class="entry-done-title">${ambos ? `Entrada ${cuando} completa` : `Entrada ${cuando} enviada`}</div>
    <p class="entry-done-text">${ambos
      ? `${escapeHtml(nombreOtro)} y tú ya habéis escrito. ¡Ya podéis verla!`
      : `Esperando a que ${escapeHtml(nombreOtro)} escriba la suya. Te avisaremos cuando la complete.`}</p>
    <div class="entry-done-actions">
      ${ambos ? '<button type="button" class="btn-primary" data-ed="ver">Ver entrada completa</button>' : ''}
      <button type="button" class="${ambos ? 'btn-secondary' : 'btn-primary'}" data-ed="editar">Ver / editar mi entrada</button>
      <button type="button" class="btn-secondary" data-ed="historial">Ir al historial</button>
    </div>`;
  banner.hidden = false;
  banner.querySelector('[data-ed="editar"]').addEventListener('click', () => {
    editandoEntrada = true;
    pintarBannerEstado(e, dateStr);
    document.querySelectorAll('#tab-nueva textarea').forEach(autoGrow);
  });
  banner.querySelector('[data-ed="historial"]').addEventListener('click', () => showTab('historial'));
  banner.querySelector('[data-ed="ver"]')?.addEventListener('click', () => verEntradaCompleta(e));
}

function verEntradaCompleta(e) {
  const { nombreSelf, nombrePartner, self, partner } = entradaSegunRol(e);
  $('entry-date').value = e.date || '';
  $('name-self').value = nombreSelf;
  $('name-partner').value = nombrePartner;
  $('avatar-self').textContent = nombreSelf?.[0]?.toUpperCase() || '?';
  $('avatar-partner').textContent = nombrePartner?.[0]?.toUpperCase() || '?';
  $('self_sentimiento').value = self.sentimiento || '';
  $('self_gracias').value = self.gracias || '';
  $('self_pendiente').value = self.pendiente || '';
  $('partner_sentimiento').value = partner.sentimiento || '';
  $('partner_gracias').value = partner.gracias || '';
  $('partner_pendiente').value = partner.pendiente || '';
  $('self_pregunta').value = self.pregunta || '';
  $('partner_pregunta').value = partner.pregunta || '';
  $('pd-label-self').textContent = nombreSelf || 'Tú';
  $('pd-label-partner').textContent = nombrePartner || 'Tu pareja';
  fijarPreguntaDia(e.preguntaDia || '', !!(e.preguntaDia || self.pregunta || partner.pregunta));
  $('shared_hacer').value = e.shared?.hacer || '';
  $('shared_recuerdo').value = e.shared?.recuerdo || '';
  $('shared_sueno').value = e.shared?.sueno || '';
  $('shared_logro').value = e.shared?.logro || '';

  const tab = $('tab-nueva');
  tab.classList.remove('entrada-hecha');
  tab.classList.add('viewing-full');
  document.querySelectorAll('#tab-nueva .person-col').forEach(col => col.classList.add('readonly'));
  document.querySelectorAll('#tab-nueva input, #tab-nueva textarea').forEach(el => { el.disabled = true; });
  $('btn-save').hidden = true;
  $('btn-save-juntos').hidden = true;
  $('btn-volver-hoy').hidden = false;
  $('entry-status-banner').hidden = true;
  vigilarLockJuntos(null);
  const lm = $('juntos-lock-msg'); if (lm) lm.hidden = true;

  showTab('nueva');
  document.querySelectorAll('#tab-nueva textarea').forEach(autoGrow);
}

// La pregunta del día la rellena ideas.js según la fecha. Si la entrada ya
// tiene guardada la suya, se "fija" para que no se cambie por la de hoy.
// null = vuelve al modo automático; texto = esa pregunta; visible=false oculta
// el apartado (entradas antiguas sin pregunta).
function fijarPreguntaDia(texto, visible = true) {
  const q = $('pd-question');
  const sec = $('pregunta-section');
  if (!q || !sec) return;
  if (texto === null) { delete q.dataset.fija; return; }
  q.dataset.fija = '1';
  q.textContent = texto;
  sec.hidden = !(texto && visible);
}

// ─────────────────────────────────────────────
// HISTORIAL: pestañas "Entradas" / "Fotos"
// ─────────────────────────────────────────────
let histSub = 'entradas';

function setupHistorialSubtabs() {
  document.querySelectorAll('.hist-subtab').forEach(btn => {
    btn.addEventListener('click', () => {
      histSub = btn.dataset.sub;
      cargarHistorialActivo();
    });
  });
}

function cargarHistorialActivo() {
  document.querySelectorAll('.hist-subtab').forEach(b => {
    const on = b.dataset.sub === histSub;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  $('history-list').hidden = histSub !== 'entradas';
  $('history-fotos').hidden = histSub !== 'fotos';
  if (histSub === 'fotos') loadFotos(); else loadHistory();
}

const MESES_LARGO = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

function fechaLegible(dateKey) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey || '');
  if (!m) return dateKey || '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  const t = `${DIAS_SEMANA[d.getUTCDay()]} ${+m[3]} de ${MESES_LARGO[+m[2] - 1]}`;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Todas las fotos del check del día, agrupadas por mes. Mientras no hayas
// subido la tuya de ese día no se enseña la de tu pareja (como en el check).
async function loadFotos() {
  const box = $('history-fotos');
  box.innerHTML = '<p class="empty-state">Cargando...</p>';
  try {
    const snap = await getDocs(collection(db, 'parejas', currentRole.parejaId, 'checkins'));
    const dias = [];
    snap.forEach(docSnap => {
      const x = docSnap.data() || {};
      const yo = x[currentRole.role];
      const suya = x[currentRole.partner];
      if (!yo || !yo.publicado || !yo.fotoUrl) {
        // Día ya cerrado en el que tu pareja subió la suya y tú no: se puede subir atrasada.
        const cerrado = docSnap.id < todayKey() || (x.ventanaCierre && Date.now() > new Date(x.ventanaCierre).getTime());
        if (cerrado && suya && suya.publicado && suya.fotoUrl) dias.push({ id: docSnap.id, falta: true });
        return;
      }
      dias.push({
        id: docSnap.id,
        yo,
        suya: suya && suya.publicado && suya.fotoUrl ? suya : null,
        reacciones: x.reacciones || {},
        comentarios: Array.isArray(x.comentarios) ? x.comentarios : []
      });
    });
    if (!dias.length) {
      box.innerHTML = '<p class="empty-state">Aún no hay fotos. Aparecerán aquí las del check del día.</p>';
      return;
    }
    dias.sort((a, b) => b.id.localeCompare(a.id));
    const nombreOtro = nombrePorRol(currentRole.partner) || 'tu pareja';
    let html = '';
    let mesActual = '';
    dias.forEach(d => {
      const mes = d.id.slice(0, 7);
      if (mes !== mesActual) {
        mesActual = mes;
        const [yy, mm] = mes.split('-');
        html += `<h3 class="fotos-mes">${MESES_LARGO[+mm - 1] || mes} ${yy}</h3>`;
      }
      if (d.falta) {
        html += `
        <div class="foto-dia">
          <div class="foto-dia-fecha">${escapeHtml(fechaLegible(d.id))}</div>
          <div class="foto-par">
            <div class="foto-espera foto-falta">
              <span>📷 ${escapeHtml(nombreOtro)} subió su foto este día y tú no. Sube la tuya (saldrá marcada como tarde) para ver la suya.</span>
              <button type="button" class="btn-secondary btn-foto-tarde" data-dia="${escapeAttr(d.id)}">Subir foto atrasada</button>
            </div>
          </div>
        </div>`;
        return;
      }
      // Reacciones y comentarios, como en el check (solo cuando las dos fotos ya están)
      const reac = d.suya ? Object.entries(d.reacciones).filter(([, em]) => !!em).map(([rol, em]) =>
        `<span class="foto-reac">${escapeHtml(em)} <small>${escapeHtml(rol === currentRole.role ? 'Tú' : nombreOtro)}</small></span>`).join('') : '';
      const coms = d.suya ? [...d.comentarios].sort((a, b) => String(a.ts).localeCompare(String(b.ts))).map(c => {
        const mio = c.autor === currentRole.role;
        return `<div class="checkin-bubble ${mio ? 'b-me' : 'b-her'}"><small>${escapeHtml(mio ? 'Tú' : nombreOtro)}</small>${escapeHtml(c.texto)}</div>`;
      }).join('') : '';
      const foto = (f, quien) => `
        <figure class="foto-item">
          <img src="${escapeAttr(f.fotoUrl)}" alt="Foto de ${escapeAttr(quien)}" loading="lazy" data-full="${escapeAttr(f.fotoUrl)}" data-front="${escapeAttr(f.fotoFrontalUrl || '')}" data-back="${escapeAttr(f.fotoTraseraUrl || '')}" />
          <figcaption>${escapeHtml(quien)}${f.tarde ? ' <svg class="dp-ic dp-lbl-ic" style="--ic:14px" aria-hidden="true"><use href="#ic-reloj-tarde"/></svg>' : ''}</figcaption>
          ${f.pie ? `<div class="foto-pie">“${escapeHtml(f.pie)}”</div>` : ''}
        </figure>`;
      html += `
        <div class="foto-dia">
          <div class="foto-dia-fecha">${escapeHtml(fechaLegible(d.id))}</div>
          <div class="foto-par">
            ${foto(d.yo, 'Tú')}
            ${d.suya ? foto(d.suya, nombreOtro) : `<div class="foto-espera">⏳ Esperando la foto de ${escapeHtml(nombreOtro)}</div>`}
          </div>
          ${reac ? `<div class="foto-reacs">${reac}</div>` : ''}
          ${coms ? `<div class="foto-comentarios">${coms}</div>` : ''}
        </div>`;
    });
    box.innerHTML = html;
    box.querySelectorAll('.btn-foto-tarde').forEach(b => {
      b.addEventListener('click', () => abrirCheckinAtrasado(b.dataset.dia));
    });
    box.querySelectorAll('img[data-full]').forEach(img => {
      img.addEventListener('click', () => abrirFotoGrande(img.dataset.full, img.dataset.front, img.dataset.back));
    });
  } catch (err) {
    box.innerHTML = '<p class="empty-state">No se pudieron cargar las fotos. Comprueba tu conexión.</p>';
  }
}

function abrirFotoGrande(url, front, back) {
  let ov = $('foto-lightbox');
  if (!ov) {
    ov = document.createElement('div');
    ov.id = 'foto-lightbox';
    ov.className = 'foto-lightbox';
    ov.innerHTML = '<img alt="Foto" /><div class="foto-lb-bar"><button type="button" class="foto-lb-btn" data-lb="front">Delantera</button><button type="button" class="foto-lb-btn" data-lb="back">Trasera</button><button type="button" class="foto-lb-btn" data-lb="both">Las dos</button></div><p class="foto-lb-msg" hidden></p>';
    ov.addEventListener('click', (e) => {
      const b = e.target.closest('[data-lb]');
      if (!b) { ov.hidden = true; return; }
      e.stopPropagation();
      verFotoLado(ov, b.dataset.lb);
    });
    document.body.appendChild(ov);
  }
  ov.dataset.url = url; ov.dataset.front = front || ''; ov.dataset.back = back || '';
  ov.querySelector('.foto-lb-msg').hidden = true;
  ov.querySelector('img').src = url;
  ov.hidden = false;
}

// Las fotos nuevas se guardan también por separado (delantera y trasera).
// En las antiguas solo existe la composición: la trasera de fondo y la delantera
// pequeña arriba a la izquierda (32 % del ancho, margen 4 %), que se recorta aquí.
async function verFotoLado(ov, lado) {
  const msg = ov.querySelector('.foto-lb-msg'), img = ov.querySelector('img');
  const url = ov.dataset.url, sep = ov.dataset[lado];
  const nota = t => { msg.hidden = !t; msg.textContent = t || ''; };
  if (lado === 'both') { img.src = url; nota(''); return; }
  if (sep) { img.src = sep; nota('Mantén pulsada la foto para guardarla.'); return; }
  if (lado === 'back') { img.src = url; nota('Esta foto es antigua: la trasera sale con la delantera encima (no se guardó por separado). Mantén pulsada para guardarla.'); return; }
  nota('Recortando…');
  try {
    const blob = await (await fetch(url)).blob();
    const bmp = await createImageBitmap(blob);
    const W = bmp.width, H = bmp.height;
    const pad = W * 0.04, w = W * 0.32, h = Math.min(H - pad, w * (H / W));
    const c = document.createElement('canvas');
    c.width = Math.round(w); c.height = Math.round(h);
    c.getContext('2d').drawImage(bmp, pad, pad, w, h, 0, 0, c.width, c.height);
    const out = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.95));
    img.src = URL.createObjectURL(out);
    nota('Mantén pulsada la foto para guardarla.');
  } catch (e) {
    nota('No se pudo recortar. Haz captura de pantalla o recórtala desde Fotos.');
  }
}

// ─────────────────────────────────────────────
// REACCIONES a entradas del historial
// ─────────────────────────────────────────────
const REACTION_EMOJIS = ['❤️', '😂', '🥰', '👏', '😮'];

function renderReactions(reacciones) {
  const r = reacciones || {};
  const chips = Object.entries(r).filter(([rol, emoji]) => !!emoji).map(([rol, emoji]) => `<span class="reaction-chip">${emoji}</span>`).join('');
  return `<div class="reaction-chips">${chips}</div><div class="reaction-picker">${REACTION_EMOJIS.map(em => `<button class="reaction-btn" data-emoji="${em}">${em}</button>`).join('')}</div>`;
}

function wireReactionButtons(container, date, reaccionesActuales) {
  if (!container) return;
  container.querySelectorAll('.reaction-btn').forEach(btn => {
    btn.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const emoji = btn.dataset.emoji;
      try {
        const ref = doc(db, 'parejas', currentRole.parejaId, 'entradas', date);
        const actual = (reaccionesActuales && reaccionesActuales[currentRole.role]) || null;
        const nuevo = actual === emoji ? null : emoji; // tocar el mismo emoji lo quita
        await setDoc(ref, { reacciones: { [currentRole.role]: nuevo } }, { merge: true });
        loadHistory();
      } catch (e) {
        // silencioso
      }
    });
  });
}

// ─────────────────────────────────────────────
// RACHA — semanas ISO consecutivas con entrada
// ─────────────────────────────────────────────
function isoWeekKey(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = (date.getUTCDay() + 6) % 7;
  date.setUTCDate(date.getUTCDate() - dayNum + 3);
  const firstThursday = new Date(Date.UTC(date.getUTCFullYear(), 0, 4));
  const week = 1 + Math.round(((date - firstThursday) / 86400000 - 3 + ((firstThursday.getUTCDay() + 6) % 7)) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

// La mascota va evolucionando con las semanas seguidas de racha (estilo "Pou")
const ETAPAS_MASCOTA = [
  { min: 0,  nombre: 'Recién nacido' },
  { min: 2,  nombre: 'Despierto' },
  { min: 4,  nombre: 'Feliz' },
  { min: 8,  nombre: 'Enamorado' },
  { min: 12, nombre: 'Alma gemela' },
];

function mascotaRacha(racha) {
  let idx = 0;
  ETAPAS_MASCOTA.forEach((e, i) => { if (racha >= e.min) idx = i; });
  return { ...ETAPAS_MASCOTA[idx], idx };
}

// ── Dibujo de la mascota en SVG (sin imágenes externas, evoluciona por etapas) ──
function mascotaCorazon(cx, cy, s, color) {
  const w = s, h = s;
  return `<path d="M ${cx} ${(cy + h * 0.35).toFixed(2)} C ${(cx - w).toFixed(2)} ${(cy - h * 0.55).toFixed(2)} ${(cx - w * 1.5).toFixed(2)} ${(cy + h * 0.45).toFixed(2)} ${cx} ${(cy + h * 1.3).toFixed(2)} C ${(cx + w * 1.5).toFixed(2)} ${(cy + h * 0.45).toFixed(2)} ${(cx + w).toFixed(2)} ${(cy - h * 0.55).toFixed(2)} ${cx} ${(cy + h * 0.35).toFixed(2)} Z" fill="${color}"/>`;
}

function mascotaFlor(cx, cy, scale, petalo, borde, centro) {
  const pts = [[0, -3.6], [3.42, -1.11], [2.12, 2.91], [-2.12, 2.91], [-3.42, -1.11]];
  const rPetalo = (3 * scale).toFixed(2);
  const rCentro = (2.2 * scale).toFixed(2);
  const petalos = pts.map(([dx, dy]) =>
    `<circle cx="${(cx + dx * scale).toFixed(2)}" cy="${(cy + dy * scale).toFixed(2)}" r="${rPetalo}" fill="${petalo}" stroke="${borde}" stroke-width="0.6"/>`
  ).join('');
  return `${petalos}<circle cx="${cx}" cy="${cy}" r="${rCentro}" fill="${centro}"/>`;
}

function mascotaOjosAbiertos(color) {
  return `<g class="mascota-ojos"><circle cx="24" cy="31" r="3.1" fill="${color}"/><circle cx="25" cy="29.8" r="1" fill="#fff"/><circle cx="40" cy="31" r="3.1" fill="${color}"/><circle cx="41" cy="29.8" r="1" fill="#fff"/></g>`;
}

function mascotaOjosCorazon(color) {
  return `<g class="mascota-ojos">${mascotaCorazon(24, 30, 2.6, color)}${mascotaCorazon(40, 30, 2.6, color)}</g>`;
}

function mascotaSVG(idx) {
  const cuerpos = ['#f6d9e3', '#f2c2d4', '#eba9c4', '#e08cae', '#cf6a91'];
  const bordes  = ['#e3a9c2', '#d1789f', '#b8567f', '#993556', '#7a1f3d'];
  let fondo = '', cara = '', decoracion = '';

  if (idx === 0) {
    cara = `<path d="M19 30 q5 5 10 0" stroke="#99415f" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M35 30 q5 5 10 0" stroke="#99415f" stroke-width="2.4" fill="none" stroke-linecap="round"/><ellipse cx="32" cy="42" rx="2" ry="1.6" fill="#99415f" opacity=".5"/>`;
  } else if (idx === 1) {
    cara = `${mascotaOjosAbiertos('#5b2233')}<path d="M27 41 Q32 45 37 41" stroke="#7a2e46" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
  } else if (idx === 2) {
    cara = `<ellipse cx="19" cy="39" rx="4" ry="2.5" fill="#ffb3c6" opacity=".6"/><ellipse cx="45" cy="39" rx="4" ry="2.5" fill="#ffb3c6" opacity=".6"/>${mascotaOjosAbiertos('#5b2233')}<path d="M25 41 Q32 47 39 41" stroke="#7a2e46" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    decoracion = `<line x1="32" y1="19" x2="32" y2="13" stroke="#6fae6f" stroke-width="2" stroke-linecap="round"/><circle cx="32" cy="11" r="3.4" fill="#e78fb0" stroke="#c9698f" stroke-width="1"/>`;
  } else if (idx === 3) {
    cara = `<ellipse cx="18" cy="39" rx="4.3" ry="2.7" fill="#ff9dbd" opacity=".7"/><ellipse cx="46" cy="39" rx="4.3" ry="2.7" fill="#ff9dbd" opacity=".7"/>${mascotaOjosAbiertos('#5b2233')}<path d="M24 41 Q32 48 40 41" stroke="#7a2e46" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
    decoracion = `<line x1="32" y1="18" x2="32" y2="12" stroke="#6fae6f" stroke-width="2" stroke-linecap="round"/>${mascotaFlor(32, 10, 1, '#ffd9e6', '#c9698f', '#f5c451')}${mascotaCorazon(53, 20, 2.6, '#e0607f')}`;
  } else {
    fondo = `<circle cx="32" cy="38" r="24" fill="#f5c451" opacity=".28" class="mascota-brillo" style="filter:blur(4px)"/>`;
    cara = `<ellipse cx="17" cy="40" rx="4.6" ry="2.9" fill="#ff7fa8" opacity=".75"/><ellipse cx="47" cy="40" rx="4.6" ry="2.9" fill="#ff7fa8" opacity=".75"/>${mascotaOjosCorazon('#7a1f3d')}<path d="M23 41 Q32 49 41 41" stroke="#5c1530" stroke-width="2.3" fill="none" stroke-linecap="round"/>`;
    decoracion = `<line x1="18" y1="17" x2="16" y2="11" stroke="#6fae6f" stroke-width="1.8" stroke-linecap="round"/><line x1="46" y1="17" x2="48" y2="11" stroke="#6fae6f" stroke-width="1.8" stroke-linecap="round"/><line x1="32" y1="16" x2="32" y2="9" stroke="#6fae6f" stroke-width="1.8" stroke-linecap="round"/>${mascotaFlor(16, 9, 0.75, '#ffd9e6', '#c9698f', '#f5c451')}${mascotaFlor(32, 7, 0.85, '#ffd9e6', '#c9698f', '#f5c451')}${mascotaFlor(48, 9, 0.75, '#ffd9e6', '#c9698f', '#f5c451')}${mascotaCorazon(55, 24, 2.4, '#e0607f')}${mascotaCorazon(9, 24, 2.2, '#e0607f')}`;
  }

  const cuerpo = `<ellipse cx="32" cy="38" rx="22" ry="19" fill="${cuerpos[idx]}" stroke="${bordes[idx]}" stroke-width="2"/>`;
  return `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" role="img" aria-hidden="true">${fondo}${cuerpo}${cara}${decoracion}</svg>`;
}

async function loadRacha() {
  const el = $('racha-indicador');
  if (!el) return;
  try {
    const ref = collection(db, 'parejas', currentRole.parejaId, 'entradas');
    const snap = await getDocs(ref);
    const semanas = new Set();
    snap.forEach(d => {
      const data = d.data();
      if (data.date) semanas.add(isoWeekKey(new Date(data.date + 'T00:00:00')));
    });
    let racha = 0;
    let cursor = new Date();
    // margen de gracia: si esta semana aún no hay entrada, empieza a contar desde la semana pasada
    if (!semanas.has(isoWeekKey(cursor))) cursor.setDate(cursor.getDate() - 7);
    while (semanas.has(isoWeekKey(cursor))) {
      racha++;
      cursor.setDate(cursor.getDate() - 7);
    }
    if (racha > 0) {
      if (semanas.has(isoWeekKey(new Date())) && window.MascotaUI) MascotaUI.weekly(isoWeekKey(new Date()), racha);
    }
    el.innerHTML = '';
    el.title = '';
    el.style.display = 'none'; // el chip de "N semanas seguidas" ya no se muestra; la racha sigue dando puntos a Dopi
  } catch (e) {
    el.style.display = 'none';
  }
}

// ─────────────────────────────────────────────
// BUZÓN DE DESEOS
// ─────────────────────────────────────────────
function wishesRef() {
  return collection(db, 'parejas', currentRole.parejaId, 'deseos');
}

// El buzón de deseos (llaves, míos y añadir) vive en deseos.js

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// Para meter texto dentro de un atributo HTML (comillas incluidas)
function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

// ─────────────────────────────────────────────
// POKE — "pensando en ti" en tiempo real (sin backend)
// ─────────────────────────────────────────────
function pokeDocRef() {
  return doc(db, 'parejas', currentRole.parejaId, 'pokes', 'latest');
}

function showPokeToast(texto) {
  let toast = $('poke-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'poke-toast';
    toast.className = 'poke-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = '';
  String(texto).split('✦').forEach((trozo, i) => {
    if (i > 0) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'dp-ic dp-mn-s16 dp-mn-nb'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#ic-chispa'); s.appendChild(u); toast.appendChild(s); }
    toast.appendChild(document.createTextNode(trozo));
  });
  toast.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => toast.classList.remove('show'), 4000);
}

function setupPoke() {
  const btn = $('btn-poke');
  if (btn) {
    btn.addEventListener('click', async () => {
      pedirPermisoYSuscribirPush(); // gesto del usuario — buen momento para pedir permiso si aún no lo dio
      try {
        await setDoc(pokeDocRef(), { de: currentRole.role, ts: Date.now() });
        showPokeToast('Le has dicho que piensas en ella/él');
        enviarPush(currentRole.partner, '+Dopamina', `💕 ${currentRole.displayName} está pensando en ti`, 'poke');
        mascotaPremio('poke');
        Nosotros.registrar('poke').then(() => Nosotros.evaluar());
      } catch (e) {
        // silencioso
      }
    });
  }

  if (pokeUnsub) pokeUnsub();
  pokeUnsub = onSnapshot(pokeDocRef(), snap => {
    if (!snap.exists()) return;
    const data = snap.data();
    if (!data || data.de === currentRole.role) return;
    if (Date.now() - data.ts > 15000) return; // ignora pokes viejos al cargar la app
    const nombre = EMAIL_ROLES[Object.keys(EMAIL_ROLES).find(k => EMAIL_ROLES[k].role === data.de)]?.displayName || 'Tu pareja';
    showPokeToast(`${nombre} está pensando en ti`);
    if (window.MascotaUI) MascotaUI.react('poke');
    // La notificación del sistema mientras la pestaña está en segundo plano ya
    // llega por el push real (ver más abajo) — aquí solo queda el toast en
    // pantalla para cuando la app está en primer plano.
  });
}

// ─────────────────────────────────────────────
// MASCOTA (Dopi) — la UI vive en mascota-ui.js; aquí solo el pegamento
// ─────────────────────────────────────────────
const MASCOTA_PERSONAS = [
  { uid: 'fahd', name: 'Abdu' },   // rosa
  { uid: 'cilia', name: 'Alba' }   // verde azulado
];

function iniciarMascota() {
  if (!window.MascotaUI || !currentRole) return;
  MascotaUI.init({
    role: currentRole.role,
    partner: currentRole.partner,
    displayName: currentRole.displayName,
    parejaId: currentRole.parejaId,
    people: MASCOTA_PERSONAS,
    fb: { db, doc, collection, runTransaction, updateDoc, onSnapshot },
    push: enviarPush,
    toast: showPokeToast
  });
}

function mascotaPremio(tipo) {
  if (window.MascotaUI) MascotaUI.reward(tipo);
}

// ─────────────────────────────────────────────
// PUSH REAL — notificaciones que llegan aunque la app esté cerrada.
// Sustituye el antiguo aviso por email al completar una entrada, y
// complementa el poke de arriba para cuando la pestaña no está abierta.
// ─────────────────────────────────────────────
const VAPID_PUBLIC_KEY = 'BE-d7ziVSPHsyvF1z5s9RhE7Iu2vrGQ3g1ZZXIAns0b9pEp9um5_KQH3NcnGSvvt9Gu9Bgpf-ksV_O29up3bCs4';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function pushSubDocRef(rol) {
  return doc(db, 'parejas', currentRole.parejaId, 'push_subs', rol);
}

async function suscribirsePush() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }
    await setDoc(pushSubDocRef(currentRole.role), { sub: sub.toJSON(), actualizado: new Date().toISOString() });
  } catch (e) {
    // silencioso — puede fallar si el navegador no soporta push, el permiso
    // se retiró, o (en iPhone) la app aún no está añadida a pantalla de inicio
  }
}

async function pedirPermisoYSuscribirPush() {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch (e) { return; }
  }
  if (Notification.permission === 'granted') await suscribirsePush();
}

async function enviarPush(rolDestino, title, body, tag) {
  try {
    const snap = await getDoc(pushSubDocRef(rolDestino));
    const sub = snap.data()?.sub;
    if (!sub) return; // esa persona aún no ha activado las notificaciones en su móvil
    await fetch('/.netlify/functions/send-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub, title, body, tag })
    });
  } catch (e) {
    // un fallo al enviar el push nunca debe bloquear la acción que lo disparó
  }
}

// ─────────────────────────────────────────────
// FECHAS IMPORTANTES
// ─────────────────────────────────────────────
const CUMPLEANOS = [
  { nombre: 'Cumpleaños de Alba', mes: 3, dia: 5 },   // 5 de abril
  { nombre: 'Cumpleaños de Abdu', mes: 11, dia: 12 }  // 12 de diciembre
];

// ── Eventos personalizados (creados desde la app, guardados en Firestore) ──
let eventosCustomCache = [];

function eventosRef() {
  return collection(db, 'parejas', currentRole.parejaId, 'eventos');
}

async function loadEventosCustom() {
  try {
    const snap = await getDocs(eventosRef());
    const propios = [];
    snap.forEach(d => propios.push({ id: d.id, ...d.data() }));
    eventosCustomCache = propios;
  } catch (e) {
    eventosCustomCache = [];
  }
}

function eventosVisiblesParaMi() {
  // Los aniversarios ya son fechas fijas: si alguna vez se creó uno a mano, se oculta para no verlo duplicado
  return eventosCustomCache.filter(ev => !/aniversario/i.test(ev.nombre || '') && (ev.visibilidad !== 'propio' || ev.autor === currentRole.role));
}

// Días del mes (year, month) en los que cae un evento personalizado, según su frecuencia
function diasDelEventoEnMes(ev, year, month) {
  if (!ev.fecha) return [];
  const base = new Date(ev.fecha + 'T00:00:00');
  const diasEnMes = new Date(year, month + 1, 0).getDate();
  if (ev.frecuencia === 'unico') {
    return (base.getFullYear() === year && base.getMonth() === month) ? [base.getDate()] : [];
  }
  if (ev.frecuencia === 'anual') {
    return (base.getMonth() === month) ? [Math.min(base.getDate(), diasEnMes)] : [];
  }
  if (ev.frecuencia === 'mensual') {
    return [Math.min(base.getDate(), diasEnMes)];
  }
  if (ev.frecuencia === 'semanal') {
    const targetDow = base.getDay();
    const dias = [];
    for (let d = 1; d <= diasEnMes; d++) {
      if (new Date(year, month, d).getDay() === targetDow) dias.push(d);
    }
    return dias;
  }
  return [];
}

// Próxima fecha (a partir de hoy) en la que cae un evento personalizado
function proximaOcurrenciaEvento(ev) {
  const base = new Date(ev.fecha + 'T00:00:00');
  const hoy = new Date();
  const hoySinHora = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  if (ev.frecuencia === 'unico') return base;
  if (ev.frecuencia === 'anual') return proximaFecha(base.getMonth(), base.getDate());
  if (ev.frecuencia === 'mensual') {
    let candidata = new Date(hoy.getFullYear(), hoy.getMonth(), base.getDate());
    if (candidata < hoySinHora) candidata = new Date(hoy.getFullYear(), hoy.getMonth() + 1, base.getDate());
    return candidata;
  }
  if (ev.frecuencia === 'semanal') {
    const targetDow = base.getDay();
    let candidata = new Date(hoySinHora);
    while (candidata.getDay() !== targetDow) candidata.setDate(candidata.getDate() + 1);
    return candidata;
  }
  return base;
}

function proximaFecha(mes, dia) {
  const hoy = new Date();
  const y = hoy.getFullYear();
  let fecha = new Date(y, mes, dia);
  if (fecha < new Date(y, hoy.getMonth(), hoy.getDate())) fecha = new Date(y + 1, mes, dia);
  return fecha;
}

function proximoAniversarioMensual() {
  const hoy = new Date();
  let fecha = new Date(hoy.getFullYear(), hoy.getMonth(), 10);
  if (fecha < new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) {
    fecha = new Date(hoy.getFullYear(), hoy.getMonth() + 1, 10);
  }
  return fecha;
}

function diasHasta(fecha) {
  const hoy = new Date();
  const a = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const b = new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate());
  return Math.round((b - a) / 86400000);
}

function fmtFecha(fecha) {
  return fecha.toLocaleDateString('es-ES', { day: 'numeric', month: 'long' });
}

// ─────────────────────────────────────────────
// DÍAS JUNTOS — contador desde el inicio de la relación
// ─────────────────────────────────────────────
const INICIO_RELACION = new Date(2024, 1, 10); // 10 de febrero de 2024

function calcularTiempoJuntos() {
  const hoy = new Date();
  const inicio = INICIO_RELACION;
  const hoySinHora = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  const inicioSinHora = new Date(inicio.getFullYear(), inicio.getMonth(), inicio.getDate());
  const totalDias = Math.round((hoySinHora - inicioSinHora) / 86400000);

  let years = hoy.getFullYear() - inicio.getFullYear();
  let months = hoy.getMonth() - inicio.getMonth();
  let days = hoy.getDate() - inicio.getDate();
  if (days < 0) {
    months--;
    const mesAnterior = new Date(hoy.getFullYear(), hoy.getMonth(), 0);
    days += mesAnterior.getDate();
  }
  if (months < 0) {
    years--;
    months += 12;
  }
  return { totalDias, years, months, days };
}

function renderDiasJuntos() {
  const numEl = $('dias-juntos-numero');
  const detEl = $('dias-juntos-detalle');
  if (!numEl || !detEl) return;
  const t = calcularTiempoJuntos();
  numEl.textContent = t.totalDias.toLocaleString('es-ES');
  const partes = [];
  if (t.years > 0) partes.push(`${t.years} año${t.years === 1 ? '' : 's'}`);
  if (t.months > 0) partes.push(`${t.months} mes${t.months === 1 ? '' : 'es'}`);
  if (t.days > 0 || partes.length === 0) partes.push(`${t.days} día${t.days === 1 ? '' : 's'}`);
  detEl.textContent = partes.join(', ');
}

// ─────────────────────────────────────────────
// CALENDARIO — vista tipo calendario para las fechas importantes
// ─────────────────────────────────────────────
let calMonthOffset = 0;

function eventosDelMes(year, month) {
  // month: 0 = enero ... 11 = diciembre
  // Aniversario fijo: cada mes el día 10 (mensual) y, en el mes de febrero, el aniversario anual
  const eventos = month === INICIO_RELACION.getMonth()
    ? [{ dia: INICIO_RELACION.getDate(), nombre: 'Aniversario', emoji: '💞' }]
    : [{ dia: 10, nombre: 'Aniversario mensual', emoji: '💞' }];
  if (month === 1) eventos.push({ dia: 14, nombre: 'San Valentín', emoji: '💘' });
  if (month === 8) eventos.push({ dia: 21, nombre: 'Día de las Flores Amarillas', emoji: '🌼' });
  if (month === 7) eventos.push({ dia: 1, nombre: 'Día de la novia', emoji: '👰' });
  CUMPLEANOS.forEach(c => {
    if (c.mes === month) eventos.push({ dia: c.dia, nombre: c.nombre, emoji: '🎂' });
  });
  eventosVisiblesParaMi().forEach(ev => {
    diasDelEventoEnMes(ev, year, month).forEach(dia => {
      eventos.push({ dia, nombre: ev.nombre, emoji: ev.emoji || '⭐' });
    });
  });
  return eventos;
}

function renderCalendar() {
  const grid = $('calendar-grid');
  const label = $('cal-month-label');
  if (!grid || !label) return;

  const hoy = new Date();
  const base = new Date(hoy.getFullYear(), hoy.getMonth() + calMonthOffset, 1);
  const year = base.getFullYear();
  const month = base.getMonth();
  const nombresMes = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  label.textContent = `${nombresMes[month]} ${year}`;

  const eventosPorDia = {};
  eventosDelMes(year, month).forEach(ev => {
    (eventosPorDia[ev.dia] = eventosPorDia[ev.dia] || []).push(ev);
  });

  const primerDia = new Date(year, month, 1);
  let inicio = primerDia.getDay() - 1; // semana empieza en lunes
  if (inicio < 0) inicio = 6;
  const diasEnMes = new Date(year, month + 1, 0).getDate();
  const esMesActual = hoy.getFullYear() === year && hoy.getMonth() === month;

  let html = '';
  for (let i = 0; i < inicio; i++) html += `<div class="cal-cell cal-cell-empty"></div>`;
  for (let d = 1; d <= diasEnMes; d++) {
    const evs = eventosPorDia[d];
    const esHoy = esMesActual && hoy.getDate() === d;
    let clases = 'cal-cell';
    if (esHoy) clases += ' cal-cell-today';
    if (evs) clases += ' cal-cell-event';
    let contenido = '';
    let tituloAttr = '';
    if (evs) {
      const principal = evs[0];
      const extra = evs.length - 1;
      const tooltip = evs.map(e => e.nombre).join(' · ');
      tituloAttr = ` title="${tooltip.replace(/"/g, '&quot;')}"`;
      contenido = `<div class="cal-day-events"><span class="cal-event-chip"><span class="cal-event-emoji">${principal.emoji}</span><span class="cal-event-text">${escapeHtml(principal.nombre)}</span></span>${extra > 0 ? `<span class="cal-event-extra">+${extra}</span>` : ''}</div>`;
    }
    html += `<div class="${clases}"${tituloAttr}><span class="cal-day-num">${d}</span>${contenido}</div>`;
  }
  grid.innerHTML = html;
}

function setupCalendar() {
  $('cal-prev')?.addEventListener('click', () => { calMonthOffset--; renderCalendar(); });
  $('cal-next')?.addEventListener('click', () => { calMonthOffset++; renderCalendar(); });
}

function loadFechasImportantes() {
  const list = $('fechas-list');
  if (!list) return;
  const aniv = proximaFecha(INICIO_RELACION.getMonth(), INICIO_RELACION.getDate());
  const anios = aniv.getFullYear() - INICIO_RELACION.getFullYear();
  const mensual = proximoAniversarioMensual();
  const eventos = [
    { nombre: `Aniversario (${anios} año${anios === 1 ? '' : 's'})`, fecha: aniv, emoji: '💞' },
    // en febrero el aniversario anual sustituye al mensual
    ...(mensual.getMonth() === INICIO_RELACION.getMonth() ? [] : [{ nombre: 'Aniversario mensual', fecha: mensual, emoji: '💞' }]),
    { nombre: 'San Valentín', fecha: proximaFecha(1, 14), emoji: '💘' },
    { nombre: 'Día de las Flores Amarillas', fecha: proximaFecha(8, 21), emoji: '🌼' },
    { nombre: 'Día de la novia', fecha: proximaFecha(7, 1), emoji: '👰' },
    ...CUMPLEANOS.map(c => ({ nombre: c.nombre, fecha: proximaFecha(c.mes, c.dia), emoji: '🎂' }))
  ];
  eventosVisiblesParaMi().forEach(ev => {
    const fecha = proximaOcurrenciaEvento(ev);
    if (ev.frecuencia === 'unico' && diasHasta(fecha) < 0) return; // eventos puntuales ya pasados
    eventos.push({
      nombre: ev.nombre,
      fecha,
      emoji: ev.emoji || '⭐',
      customId: ev.id,
      propio: ev.visibilidad === 'propio'
    });
  });
  eventos.sort((a, b) => a.fecha - b.fecha);
  list.innerHTML = eventos.map(ev => {
    const d = diasHasta(ev.fecha);
    const cuando = d === 0 ? '¡Hoy!' : d === 1 ? 'Mañana' : `En ${d} días`;
    const etiqueta = ev.propio ? ' <span class="fecha-tag">solo yo</span>' : '';
    const borrar = ev.customId ? `<button class="btn-delete-evento" data-id="${ev.customId}" title="Eliminar evento">✕</button>` : '';
    return `
      <div class="fecha-card">
        <div class="fecha-emoji">${ev.emoji}</div>
        <div class="fecha-info">
          <div class="fecha-nombre">${ev.nombre}${etiqueta}</div>
          <div class="fecha-detalle">${fmtFecha(ev.fecha)} · ${cuando}</div>
        </div>
        ${borrar}
      </div>`;
  }).join('') || '<p class="empty-state">Sin fechas configuradas todavía.</p>';
  wireEventoDeleteButtons();
}

function wireEventoDeleteButtons() {
  document.querySelectorAll('.btn-delete-evento').forEach(btn => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      if (!id) return;
      try {
        const ev = eventosCustomCache.find(x => x.id === id);
        await deleteDoc(doc(db, 'parejas', currentRole.parejaId, 'eventos', id));
        // si venía de un plan (Nosotros → Planes), el plan se queda sin fecha
        if (ev && ev.planId) { try { await updateDoc(doc(db, 'parejas', currentRole.parejaId, 'planes', ev.planId), { fecha: '', eventoId: '' }); } catch (e2) { } }
        await loadEventosCustom();
        renderCalendar();
        loadFechasImportantes();
      } catch (e) {
        // silencioso
      }
    });
  });
}

function setupEventos() {
  $('btn-add-evento')?.addEventListener('click', () => {
    const card = $('evento-form-card');
    card.style.display = card.style.display === 'none' ? 'flex' : 'none';
  });
  $('btn-evento-cancelar')?.addEventListener('click', () => {
    $('evento-form-card').style.display = 'none';
  });
  $('btn-evento-guardar')?.addEventListener('click', async () => {
    const nombre = $('evento-nombre').value.trim();
    const fecha = $('evento-fecha').value;
    if (!nombre || !fecha) return;
    const frecuencia = $('evento-frecuencia').value;
    const visibilidad = $('evento-visibilidad').value;
    const emoji = $('evento-emoji').value.trim() || '⭐';
    try {
      await addDoc(eventosRef(), {
        nombre, fecha, frecuencia, visibilidad, emoji,
        autor: currentRole.role,
        creado: new Date().toISOString()
      });
      $('evento-nombre').value = '';
      $('evento-fecha').value = '';
      $('evento-emoji').value = '';
      $('evento-frecuencia').value = 'unico';
      $('evento-visibilidad').value = 'compartido';
      $('evento-form-card').style.display = 'none';
      await loadEventosCustom();
      renderCalendar();
      loadFechasImportantes();
    } catch (e) {
      // silencioso
    }
  });
}

// ─────────────────────────────────────────────
// DATOS DE PRUEBA (solo cuenta demo)
// ─────────────────────────────────────────────
async function seedDemoData() {
  try {
    const snap = await getDocs(wishesRef());
    if (!snap.empty) return; // ya tiene datos, no volver a sembrar

    const ejemplos = [
      'Ir a ver una peli al cine un finde',
      'Que me traigas el desayuno un domingo',
      'Una escapada de un fin de semana a la montaña'
    ];
    for (const texto of ejemplos) {
      await addDoc(wishesRef(), { autor: 'cilia', texto, creado: new Date().toISOString() });
    }

    const entryRef = doc(db, 'parejas', currentRole.parejaId, 'entradas', new Date().toISOString().slice(0, 10));
    await setDoc(entryRef, {
      date: new Date().toISOString().slice(0, 10),
      names: { n1: 'Fahd', n2: 'Cilia' },
      p1: { sentimiento: 'Contento, con ganas de plan', gracias: 'Por escucharme ayer', pendiente: '' },
      p2: { sentimiento: 'Cansada pero bien', gracias: 'Por la sorpresa del café', pendiente: '' },
      shared: { hacer: 'Cenar fuera este finde', recuerdo: 'El paseo del sábado', sueno: 'Viajar juntos el año que viene', logro: 'Terminar de montar la app' },
      savedAt: new Date().toISOString()
    }, { merge: true });
  } catch (e) {
    // si falla el sembrado no bloqueamos el resto de la app
  }
}


// ─────────────────────────────────────────────
// CHECK DIARIO CON FOTO (estilo BeReal)
// Una vez al día, a una hora aleatoria (la decide schedule-checkin.js en el
// servidor), cada uno puede subir una foto hasta las 00:00 (Madrid) (frontal +
// trasera combinadas). No ves la foto de tu pareja hasta subir la tuya.
// ─────────────────────────────────────────────
let checkinStream = null;
let checkinPaso = null; // 'frontal' | 'trasera'
let checkinFotoFrontal = null;
let checkinFotoTrasera = null;
let checkinCanvasFinal = null; // foto compuesta lista para subir (se confirma tras el pie de foto)
let checkinUnsub = null;       // listener en vivo mientras el modal está abierto
let checkinFechaAtrasada = null; // día (YYYY-MM-DD) cuando se sube una foto atrasada
let checkinModo = 'estado';    // 'estado' | 'captura' (en captura no se repinta por cambios remotos)
const CHECKIN_EMOJIS = ['❤️', '😍', '😂', '🥺'];

// Fin del día en Madrid (las 00:00) del día de `t`: hasta ahí se puede hacer la foto.
function finDiaMadrid(t) {
  const dia = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date(t));   // YYYY-MM-DD
  const [y, m, d] = dia.split('-').map(Number);
  const nominal = Date.UTC(y, m - 1, d + 1, 0, 0, 0);                  // las 00:00 si Madrid fuese UTC
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Madrid', timeZoneName: 'shortOffset' })
    .formatToParts(new Date(nominal - 3 * 3600 * 1000)).find(x => x.type === 'timeZoneName');
  const off = /GMT([+-]\d+)/.exec((p && p.value) || 'GMT+1');
  return nominal - (off ? parseInt(off[1], 10) : 1) * 3600 * 1000;
}

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

function checkinRef(dateKey = todayKey()) {
  return doc(db, 'parejas', currentRole.parejaId, 'checkins', dateKey);
}

async function loadCheckinBadge() {
  const badge = $('checkin-badge');
  if (!badge) return;
  try {
    const snap = await getDoc(checkinRef());
    const data = snap.data();
    if (!data) { badge.style.display = 'none'; return; }
    const ahora = new Date();
    const momento = new Date(data.momento);
    const yo = data[currentRole.role];
    const pendiente = ahora >= momento && !(yo && yo.publicado);
    badge.style.display = pendiente ? 'flex' : 'none';
  } catch (e) {
    badge.style.display = 'none';
  }
}

async function abrirModalCheckin() {
  $('modal-checkin').hidden = false;
  checkinModo = 'estado';
  await renderCheckinEstado();
  if (checkinUnsub) { checkinUnsub(); checkinUnsub = null; }
  // En vivo: si tu pareja sube su foto, reacciona o comenta con el modal abierto, se actualiza solo.
  checkinUnsub = onSnapshot(checkinRef(), snap => {
    if (checkinModo !== 'estado') return;
    const data = snap.data();
    const ambos = data && data[currentRole.role]?.publicado && data[currentRole.partner]?.publicado;
    if (ambos && $('checkin-hilo')) actualizarRevealCheckin(data);
    else pintarCheckin(data);
  }, () => {});
}

function abrirCheckinAtrasado(dia) {
  checkinFechaAtrasada = dia;
  $('modal-checkin').hidden = false;
  if (checkinUnsub) { checkinUnsub(); checkinUnsub = null; }
  iniciarCapturaCheckin();
}

function cerrarModalCheckin() {
  checkinFechaAtrasada = null;
  if (checkinUnsub) { checkinUnsub(); checkinUnsub = null; }
  checkinModo = 'estado';
  checkinCanvasFinal = null;
  pararStreamCamara();
  checkinFotoFrontal = null;
  checkinFotoTrasera = null;
  $('modal-checkin').hidden = true;
  loadCheckinBadge();
}

async function renderCheckinEstado() {
  const body = $('checkin-body');
  if (!body) return;
  checkinModo = 'estado';
  body.innerHTML = '<p class="hint-text">Cargando...</p>';
  try {
    const snap = await getDoc(checkinRef());
    pintarCheckin(snap.data());
  } catch (e) {
    body.innerHTML = '<p class="hint-text">No se pudo cargar el check de hoy.</p>';
  }
}

function htmlReaccionesCheckin(data) {
  const r = data.reacciones || {};
  const mia = r[currentRole.role] || null;
  const suya = r[currentRole.partner] || null;
  const botones = CHECKIN_EMOJIS.map(em =>
    `<button class="checkin-react-btn${mia === em ? ' on' : ''}" data-emoji="${em}">${em}</button>`
  ).join('');
  const aviso = suya ? `<span class="checkin-react-partner">${escapeHtml(nombrePorRol(currentRole.partner))}: ${escapeHtml(suya)}</span>` : '';
  return botones + aviso;
}

function htmlHiloCheckin(data) {
  const lista = Array.isArray(data.comentarios) ? [...data.comentarios] : [];
  lista.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  if (!lista.length) return '<p class="hint-text checkin-vacio">Aún no hay comentarios. ¡Escribe el primero!</p>';
  return lista.map(c => {
    const mio = c.autor === currentRole.role;
    const quien = mio ? 'Tú' : nombrePorRol(c.autor);
    return `<div class="checkin-bubble ${mio ? 'b-me' : 'b-her'}"><small>${escapeHtml(quien)}</small>${escapeHtml(c.texto)}</div>`;
  }).join('');
}

function cablearReaccionesCheckin() {
  document.querySelectorAll('#checkin-reacciones .checkin-react-btn').forEach(btn => {
    btn.addEventListener('click', async () => {
      const emoji = btn.dataset.emoji;
      try {
        const snap = await getDoc(checkinRef());
        const actual = snap.data()?.reacciones?.[currentRole.role] || null;
        const nuevo = actual === emoji ? null : emoji; // tocar el mismo emoji lo quita
        await setDoc(checkinRef(), { reacciones: { [currentRole.role]: nuevo } }, { merge: true });
      } catch (e) { /* silencioso */ }
    });
  });
}

function actualizarRevealCheckin(data) {
  const reac = $('checkin-reacciones');
  const hilo = $('checkin-hilo');
  if (reac) { reac.innerHTML = htmlReaccionesCheckin(data); cablearReaccionesCheckin(); }
  if (hilo) { hilo.innerHTML = htmlHiloCheckin(data); hilo.scrollTop = hilo.scrollHeight; }
}

async function enviarComentarioCheckin() {
  const input = $('checkin-comentario');
  const texto = (input?.value || '').trim().slice(0, 300);
  if (!texto) return;
  input.value = '';
  try {
    await setDoc(checkinRef(), {
      comentarios: arrayUnion({ autor: currentRole.role, texto, ts: new Date().toISOString() })
    }, { merge: true });
    // Aviso al otro (solo para comentarios; las reacciones no avisan). El texto no va en la notificación.
    enviarPush(currentRole.partner, '+Dopamina', `💬 ${currentRole.displayName} ha comentado en vuestro check`, 'checkin-comentario');
  } catch (e) {
    input.value = texto; // si falla, no se pierde lo escrito
  }
}

function pintarCheckin(data) {
  const body = $('checkin-body');
  if (!body) return;
  if (!data) {
    body.innerHTML = '<p class="hint-text">Hoy todavía no ha llegado el momento del check. Os avisaremos con una notificación.</p>';
    return;
  }
  const ahora = new Date();
  const momento = new Date(data.momento);
  const yo = data[currentRole.role];
  const suya = data[currentRole.partner];
  const nombreOtro = nombrePorRol(currentRole.partner);

  if (ahora < momento) {
    body.innerHTML = '<p class="hint-text">Hoy todavía no ha llegado el momento del check. Os avisaremos con una notificación.</p>';
    return;
  }
  if (!yo || !yo.publicado) {
    body.innerHTML = `
      <p class="hint-text">¡Es la hora! Haz tu foto del día antes de ver la de ${escapeHtml(nombreOtro)}.</p>
      <button id="btn-checkin-empezar" class="btn-primary"><svg class="dp-ic dp-lbl-ic" style="--ic:18px" aria-hidden="true"><use href="#ic-camara"/></svg>Hacer mi foto</button>
    `;
    $('btn-checkin-empezar')?.addEventListener('click', iniciarCapturaCheckin);
    return;
  }
  if (!suya || !suya.publicado) {
    body.innerHTML = `
      <img src="${yo.fotoUrl}" class="checkin-photo-mine" alt="Tu foto" />
      ${yo.pie ? `<div class="checkin-pie">“${escapeHtml(yo.pie)}”</div>` : ''}
      <p class="hint-text">Ya subiste la tuya${yo.tarde ? ' (un poco tarde)' : ''}. Esperando a que ${escapeHtml(nombreOtro)} suba la suya...</p>
    `;
    return;
  }
  body.innerHTML = `
    <div class="checkin-reveal">
      <div class="checkin-reveal-item">
        <img src="${yo.fotoUrl}" alt="Tu foto" />
        <span>Tú${yo.tarde ? ' <svg class="dp-ic dp-lbl-ic" style="--ic:14px" aria-hidden="true"><use href="#ic-reloj-tarde"/></svg>' : ''}</span>
        ${yo.pie ? `<div class="checkin-pie">“${escapeHtml(yo.pie)}”</div>` : ''}
      </div>
      <div class="checkin-reveal-item">
        <img src="${suya.fotoUrl}" alt="Foto de ${escapeHtml(nombreOtro)}" />
        <span>${escapeHtml(nombreOtro)}${suya.tarde ? ' <svg class="dp-ic dp-lbl-ic" style="--ic:14px" aria-hidden="true"><use href="#ic-reloj-tarde"/></svg>' : ''}</span>
        ${suya.pie ? `<div class="checkin-pie">“${escapeHtml(suya.pie)}”</div>` : ''}
      </div>
    </div>
    <div class="checkin-reacts" id="checkin-reacciones">${htmlReaccionesCheckin(data)}</div>
    <div class="checkin-sep">Comentarios</div>
    <div class="checkin-hilo" id="checkin-hilo">${htmlHiloCheckin(data)}</div>
    <div class="checkin-composer">
      <input id="checkin-comentario" type="text" maxlength="300" placeholder="Escribe un comentario…" autocomplete="off" />
      <button id="btn-checkin-enviar">Enviar</button>
    </div>
  `;
  cablearReaccionesCheckin();
  $('btn-checkin-enviar')?.addEventListener('click', enviarComentarioCheckin);
  $('checkin-comentario')?.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); enviarComentarioCheckin(); } });
  const hilo = $('checkin-hilo');
  if (hilo) hilo.scrollTop = hilo.scrollHeight;
}

async function iniciarCapturaCheckin() {
  const body = $('checkin-body');
  checkinModo = 'captura';
  checkinPaso = 'frontal';
  body.innerHTML = `
    <div class="checkin-camera-wrap">
      ${checkinFechaAtrasada ? `<p class="hint-text">Foto atrasada del ${escapeHtml(fechaLegible(checkinFechaAtrasada))}</p>` : ''}
      <video id="checkin-video" autoplay playsinline muted></video>
      <p class="hint-text" id="checkin-step-label">Paso 1 de 2 — foto frontal (tu cara)</p>
      <button id="btn-checkin-capturar" class="btn-primary"><svg class="dp-ic dp-lbl-ic" style="--ic:18px" aria-hidden="true"><use href="#ic-camara"/></svg>Capturar</button>
      <button id="btn-checkin-galeria" class="btn-secondary" type="button">Elegir de la galería</button>
      <input id="checkin-galeria" type="file" accept="image/*" hidden />
    </div>
  `;
  $('btn-checkin-capturar')?.addEventListener('click', capturarFotoCheckin);
  $('btn-checkin-galeria')?.addEventListener('click', () => $('checkin-galeria')?.click());
  $('checkin-galeria')?.addEventListener('change', elegirFotoGaleriaCheckin);
  await iniciarStreamCamara('user');
}

async function iniciarStreamCamara(facing) {
  try {
    checkinStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing }, audio: false });
    const video = $('checkin-video');
    if (video) { video.srcObject = checkinStream; video.style.transform = facing === 'user' ? 'scaleX(-1)' : ''; }
  } catch (e) {
    const label = $('checkin-step-label');
    if (label) label.textContent += ' — cámara no disponible: elige una foto de la galería';
    else $('checkin-body').innerHTML = '<p class="hint-text">No se pudo acceder a la cámara. Revisa los permisos del navegador.</p>';
  }
}

function pararStreamCamara() {
  if (checkinStream) {
    checkinStream.getTracks().forEach(t => t.stop());
    checkinStream = null;
  }
}

async function capturarFotoCheckin() {
  const video = $('checkin-video');
  if (!video || !video.videoWidth) return;
  const canvas = document.createElement('canvas');
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const cx = canvas.getContext('2d'); if (checkinPaso === 'frontal') { cx.translate(canvas.width, 0); cx.scale(-1, 1); } cx.drawImage(video, 0, 0);
  pararStreamCamara();
  await avanzarCheckin(canvas);
}

// Foto elegida de la galería para el paso actual (frontal o trasera), en vez de la cámara.
async function elegirFotoGaleriaCheckin(ev) {
  const file = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if (!file) return;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const MAX = 1600, k = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    if (bmp.close) bmp.close();
    pararStreamCamara();
    await avanzarCheckin(canvas);
  } catch (e) {
    const label = $('checkin-step-label');
    if (label) label.textContent = 'No se pudo abrir esa foto. Prueba con otra.';
  }
}

async function avanzarCheckin(canvas) {
  if (checkinPaso === 'frontal') {
    checkinFotoFrontal = canvas;
    checkinPaso = 'trasera';
    const label = $('checkin-step-label');
    if (label) label.textContent = 'Paso 2 de 2 — foto trasera (lo que ves)';
    await iniciarStreamCamara('environment');
  } else {
    checkinFotoTrasera = canvas;
    await prepararPublicacionCheckin();
  }
}

function componerCanvasCheckin() {
  const final = document.createElement('canvas');
  final.width = checkinFotoTrasera.width;
  final.height = checkinFotoTrasera.height;
  const ctx = final.getContext('2d');
  ctx.drawImage(checkinFotoTrasera, 0, 0);

  const miniW = final.width * 0.32;
  const miniH = miniW * (checkinFotoFrontal.height / checkinFotoFrontal.width);
  const pad = final.width * 0.04;
  const radio = miniW * 0.08;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pad + radio, pad);
  ctx.arcTo(pad + miniW, pad, pad + miniW, pad + miniH, radio);
  ctx.arcTo(pad + miniW, pad + miniH, pad, pad + miniH, radio);
  ctx.arcTo(pad, pad + miniH, pad, pad, radio);
  ctx.arcTo(pad, pad, pad + miniW, pad, radio);
  ctx.closePath();
  ctx.fillStyle = '#fff';
  ctx.fill();
  ctx.clip();
  ctx.drawImage(checkinFotoFrontal, pad, pad, miniW, miniH);
  ctx.restore();
  return final;
}

// Paso 3: vista previa de la foto compuesta + pie de foto opcional, antes de subir.
async function prepararPublicacionCheckin() {
  $('checkin-body').innerHTML = '<p class="hint-text">Preparando tu foto...</p>';
  try {
    checkinCanvasFinal = componerCanvasCheckin();
    const preview = checkinCanvasFinal.toDataURL('image/jpeg', 0.6);
    $('checkin-body').innerHTML = `
      <img src="${preview}" class="checkin-photo-mine" alt="Vista previa" />
      <input id="checkin-pie" type="text" maxlength="80" placeholder="Añade un pie de foto (opcional)" autocomplete="off" />
      <button id="btn-checkin-subir" class="btn-primary">Subir foto</button>
      <button id="btn-checkin-repetir" class="btn-secondary">Repetir</button>
    `;
    $('btn-checkin-subir')?.addEventListener('click', subirCheckin);
    $('btn-checkin-repetir')?.addEventListener('click', iniciarCapturaCheckin);
  } catch (e) {
    $('checkin-body').innerHTML = '<p class="hint-text">No se pudo preparar la foto. Inténtalo de nuevo.</p>';
  }
}

async function subirCheckin() {
  const pie = ($('checkin-pie')?.value || '').trim().slice(0, 80);
  $('checkin-body').innerHTML = '<p class="hint-text">Subiendo tu foto...</p>';
  try {
    const blob = await new Promise(res => checkinCanvasFinal.toBlob(res, 'image/jpeg', 0.85));
    const atrasada = checkinFechaAtrasada;
    const dateKey = atrasada || todayKey();
    const path = `checkins/${currentRole.parejaId}/${dateKey}/${currentRole.role}.jpg`;
    const sref = storageRef(storage, path);
    await uploadBytes(sref, blob);
    const url = await getDownloadURL(sref);

    const ahora = new Date();
    const snap = await getDoc(checkinRef(dateKey));
    const data = snap.data();
    const tarde = !!atrasada || !!(data && data.momento && ahora.getTime() > finDiaMadrid(new Date(data.momento).getTime()));

    await setDoc(checkinRef(dateKey), {
      [currentRole.role]: { publicado: true, fotoUrl: url, subidoEn: ahora.toISOString(), tarde, pie }
    }, { merge: true });
    // Delantera y trasera por separado: DESPUÉS de registrar el check y en segundo plano,
    // para que nunca retrasen ni rompan que tu pareja vea la foto.
    const fr = checkinFotoFrontal, tr = checkinFotoTrasera, rol = currentRole.role, pid = currentRole.parejaId;
    (async () => {
      try {
        const extra = {};
        for (const [cv, suf, campo] of [[fr, 'frontal', 'fotoFrontalUrl'], [tr, 'trasera', 'fotoTraseraUrl']]) {
          if (!cv) continue;
          const bl = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.8));
          const r = storageRef(storage, `checkins/${pid}/${dateKey}/${rol}_${suf}.jpg`);
          await uploadBytes(r, bl);
          extra[campo] = await getDownloadURL(r);
        }
        if (Object.keys(extra).length) await setDoc(checkinRef(dateKey), { [rol]: extra }, { merge: true });
      } catch (e) { /* sin extras: el check ya está publicado */ }
    })();
    checkinFotoFrontal = null;
    checkinFotoTrasera = null;
    checkinCanvasFinal = null;
    if (atrasada) {
      // Foto atrasada: sin premios del día; se avisa a tu pareja y se vuelve a las fotos.
      enviarPush(currentRole.partner, '+Dopamina', `📷 ${currentRole.displayName} ha subido su foto atrasada del ${fechaLegible(atrasada).toLowerCase()}`, 'checkin-atrasada');
      cerrarModalCheckin();
      loadFotos();
      return;
    }
    mascotaPremio('photoCheck');
    Nosotros.registrar('check').then(() => Nosotros.evaluar());
    await renderCheckinEstado();
    loadCheckinBadge();
  } catch (e) {
    $('checkin-body').innerHTML = `<p class="hint-text">No se pudo subir la foto (${escapeHtml(String((e && (e.code || e.message)) || 'error'))}). Inténtalo de nuevo.</p><button id="btn-checkin-reintentar" class="btn-secondary">Hacer otra foto</button>`;
    $('btn-checkin-reintentar')?.addEventListener('click', iniciarCapturaCheckin);
  }
}

function setupCheckinModal() {
  $('btn-checkin')?.addEventListener('click', abrirModalCheckin);
  $('btn-close-checkin')?.addEventListener('click', cerrarModalCheckin);
}

// ─────────────────────────────────────────────
// PWA: registro del Service Worker
// ─────────────────────────────────────────────
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
