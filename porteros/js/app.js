/* App de Portería — escáner QR con registro sin internet */
'use strict';

const $ = (s) => document.querySelector(s);
const pad = (n) => String(n).padStart(2, '0');
const horaLocal = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
const fechaLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const TIPOS_PERSONA = { ALUMNO: 'Alumno', DOCENTE: 'Docente', ADMINISTRATIVO: 'Administrativo', VISITANTE: 'Visitante' };

/* ================= Utilidades de seguridad ================= */
function uuid4() {
  if (window.crypto && crypto.randomUUID) {
    try { return crypto.randomUUID(); } catch (e) { /* contexto no seguro */ }
  }
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64;
  b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

async function sha256(texto) {
  const datos = new TextEncoder().encode(texto);
  if (window.crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', datos);
    return [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');
  }
  return sha256Js(datos); // respaldo si la página no es segura
}

function sha256Js(bytes) {
  const K = new Uint32Array([0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7,
    0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb,
    0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f,
    0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const largo = bytes.length;
  const total = ((largo + 9 + 63) >> 6) << 6;
  const m = new Uint8Array(total);
  m.set(bytes);
  m[largo] = 0x80;
  const bits = largo * 8;
  const dv = new DataView(m.buffer);
  dv.setUint32(total - 4, bits >>> 0);
  dv.setUint32(total - 8, Math.floor(bits / 2 ** 32));
  const W = new Uint32Array(64);
  const rot = (x, n) => (x >>> n) | (x << (32 - n));
  for (let i = 0; i < total; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = dv.getUint32(i + t * 4);
    for (let t = 16; t < 64; t++) {
      const s0 = rot(W[t - 15], 7) ^ rot(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rot(W[t - 2], 17) ^ rot(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + W[t]) >>> 0;
      const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] += a; H[1] += b; H[2] += c; H[3] += d; H[4] += e; H[5] += f; H[6] += g; H[7] += h;
  }
  return [...H].map((x) => x.toString(16).padStart(8, '0')).join('');
}

/* ================= Sesión y ajustes ================= */
const Sesion = (() => {
  const leer = () => {
    for (const s of [localStorage, sessionStorage]) {
      try {
        const v = s.getItem('sesion');
        if (v) return JSON.parse(v);
      } catch (e) { /* nada */ }
    }
    return null;
  };
  let actual = leer();
  return {
    token: () => (actual ? actual.token : null),
    usuario: () => (actual ? actual.usuario : null),
    guardar(token, usuario, recordar) {
      actual = { token, usuario };
      try {
        (recordar ? localStorage : sessionStorage).setItem('sesion', JSON.stringify(actual));
      } catch (e) { /* nada */ }
    },
    cerrar() {
      actual = null;
      try { localStorage.removeItem('sesion'); sessionStorage.removeItem('sesion'); } catch (e) { /* nada */ }
    },
  };
})();

const Ajustes = {
  async dispositivoUuid() {
    let u = await DB.get('meta', 'dispositivo_uuid');
    if (!u) { u = uuid4(); await DB.poner('meta', u, 'dispositivo_uuid'); }
    return u;
  },
  async nombreCaseta() {
    return (await DB.get('meta', 'nombre_caseta')) || 'Caseta ' + (await this.dispositivoUuid()).slice(0, 4).toUpperCase();
  },
  async autoConfirmar() { return !!(await DB.get('meta', 'auto_confirmar')); },
};

/* ================= Avisos ================= */
function aviso(texto, tipo = 'info') {
  const d = document.createElement('div');
  d.className = `aviso aviso-${tipo}`;
  d.textContent = texto;
  $('#avisos').append(d);
  setTimeout(() => d.classList.add('fuera'), 3500);
  setTimeout(() => d.remove(), 4000);
}

/* ================= Arranque ================= */
async function iniciar() {
  pintarIconos();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* sin https no hay modo offline */ });
  }
  const inst = await DB.get('meta', 'institucion');
  if (inst) ponerInstitucion(inst);
  fetch(SERVIDOR + '/api/publico/info').then((r) => (r.ok ? r.json() : null)).then((i) => {
    if (i) { ponerInstitucion(i.institucion); DB.poner('meta', i.institucion, 'institucion'); }
  }).catch(() => { /* sin red */ });

  $('#form-login').addEventListener('submit', alEnviarLogin);
  $('#ver-pass').onclick = () => {
    const p = $('#password');
    p.type = p.type === 'password' ? 'text' : 'password';
  };
  $('#olvide').onclick = () => aviso('Pide al administrador que te asigne una contraseña nueva desde el panel.', 'info');

  if (Sesion.token()) mostrarApp();
  else mostrarLogin();
}

function ponerInstitucion(nombre) {
  document.querySelectorAll('[data-institucion]').forEach((el) => {
    el.textContent = el.tagName === 'SPAN' ? nombre : nombre.toUpperCase();
  });
}

function mostrarLogin() {
  $('#pantalla-app').hidden = true;
  $('#pantalla-login').hidden = false;
}

async function alEnviarLogin(e) {
  e.preventDefault();
  const f = e.target;
  const err = $('#login-error');
  err.hidden = true;
  const boton = f.querySelector('.btn-primario');
  boton.disabled = true;
  try {
    let r;
    try {
      r = await fetch(SERVIDOR + '/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: f.usuario.value.trim(), password: f.password.value }),
      });
    } catch (ex) {
      throw new Error('No hay conexión con la computadora de la escuela. Para iniciar sesión debe estar prendida y con internet.');
    }
    const datos = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(typeof datos.detail === 'string' ? datos.detail : 'No se pudo iniciar sesión');
    Sesion.guardar(datos.token, datos.usuario, f.recordar.checked);
    f.password.value = '';
    mostrarApp();
  } catch (ex) {
    err.textContent = ex.message;
    err.hidden = false;
  } finally {
    boton.disabled = false;
  }
}

/* ================= Pantalla principal ================= */
const UI = { actual: null, ocupado: false, recientes: new Map(), escaner: null, temporizadorReset: null };

async function mostrarApp() {
  $('#pantalla-login').hidden = true;
  $('#pantalla-app').hidden = false;
  const u = Sesion.usuario();
  $('#u-nombre').textContent = u.usuario || u.nombre;
  $('#u-rol').textContent = '• ' + ({ SUPERADMIN: 'Superusuario', ADMIN: 'Administrador' }[u.rol] || 'Portero');

  if (!UI.montado) montarApp();
  pintarUltimo(await DB.get('meta', 'ultimo'));
  limpiarDatos();
  Sync.iniciar();
  encenderCamara();
}

function montarApp() {
  UI.montado = true;
  UI.escaner = new EscanerQR($('#video'), alLeerQR);

  $('#visor').onclick = () => { if (!UI.escaner.activo) encenderCamara(); };
  $('#btn-confirmar').onclick = () => { if (UI.actual && UI.actual.permitido) registrar(UI.actual); };
  $('#btn-cancelar').onclick = limpiarDatos;
  $('#t-entrada').onclick = $('#t-salida').onclick = () => {
    if (UI.actual) aviso('El sistema detecta solo si es entrada o salida según si el vehículo está dentro.', 'info');
  };
  $('#btn-manual').onclick = abrirEntradaManual;

  // Menú
  $('#btn-menu').onclick = abrirMenu;
  $('#btn-cerrar-hoja').onclick = () => { $('#hoja').hidden = true; };
  $('#hoja').addEventListener('click', (e) => { if (e.target.id === 'hoja') $('#hoja').hidden = true; });
  $('#nombre-caseta').addEventListener('change', async (e) => {
    const v = e.target.value.trim();
    if (v) { await DB.poner('meta', v, 'nombre_caseta'); aviso('Nombre guardado', 'ok'); }
  });
  $('#auto-confirmar').addEventListener('change', (e) => DB.poner('meta', e.target.checked, 'auto_confirmar'));
  $('#btn-sync').onclick = async () => {
    try { await Sync.ejecutar({ silencioso: false }); aviso('Sincronizado', 'ok'); } catch (e) { aviso('No se pudo sincronizar', 'error'); }
    abrirMenu();
  };
  $('#btn-salir').onclick = cerrarSesion;

  Sync.alCambiar(pintarEstadoSync);
  window.addEventListener('online', () => pintarEstadoSync({ fase: 'red' }));
  window.addEventListener('offline', () => pintarEstadoSync({ fase: 'error', mensaje: 'Sin conexión' }));
}

async function encenderCamara() {
  if (UI.escaner.activo) return;
  const texto = $('#visor-texto');
  if (!window.isSecureContext) {
    texto.textContent = 'La cámara necesita HTTPS. Usa “Escribir código” o configura el certificado.';
    return;
  }
  if (!EscanerQR.disponible()) {
    texto.textContent = 'Este teléfono no trae lector QR y falta jsQR.js. Usa “Escribir código” (folio o placas).';
    return;
  }
  try {
    texto.textContent = 'Activando cámara…';
    await UI.escaner.iniciar();
    $('#insignia-escaneo').lastChild.textContent = UI.escaner.detector ? 'Escaneando credencial digital…' : 'Escaneando (lector jsQR)…';
    $('#visor').classList.add('encendido');
    $('#insignia-escaneo').hidden = false;
  } catch (e) {
    texto.textContent = e.name === 'NotAllowedError' ? 'Permiso de cámara denegado. Toca para reintentar.'
      : (e.message && e.message.includes('jsQR')) ? 'Este teléfono no trae lector QR y falta jsQR.js. Usa “Escribir código”.'
        : 'Toca para activar la cámara';
  }
}

function abrirEntradaManual() {
  if ($('#manual')) { $('#manual input').focus(); return; }
  const caja = document.createElement('form');
  caja.id = 'manual';
  caja.className = 'manual';
  caja.innerHTML = '<input placeholder="Folio (TEC-000008), placas o código" autocapitalize="characters"><button class="btn-chico">Buscar</button>';
  $('#btn-manual').after(caja);
  caja.querySelector('input').focus();
  caja.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = caja.querySelector('input').value.trim();
    if (!v) return;
    caja.querySelector('input').value = '';
    buscarManual(v).then(async (cred) => {
      if (cred) return procesarHash(cred.qr_hash);
      // No es folio ni placas: se trata como el texto del QR
      const hash = await sha256(v);
      if ((await DB.porIndice('credenciales', 'qr_hash', hash)) || (await Provisionales.porHash(hash))) return procesarHash(hash);
      const total = await DB.contar('credenciales');
      aviso(total
        ? `No se encontró "${v}" entre las ${total} credenciales del teléfono. Si es nueva, sincroniza desde el menú.`
        : 'El teléfono aún no tiene el padrón. Conéctate a internet y sincroniza desde el menú.', 'error');
    });
  });
}

/* ================= Lógica de escaneo (funciona sin red) ================= */
function evaluar(cred, dentro) {
  if (!cred) return { permitido: false, tipo: 'ENTRADA', motivo: 'Código QR no registrado' };
  const tipo = dentro ? 'SALIDA' : 'ENTRADA';
  const hoy = fechaLocal();
  let motivo = null;
  if (cred.estado !== 'ACTIVA') {
    motivo = { PENDIENTE: 'Credencial pendiente de aprobación', SUSPENDIDA: 'Credencial suspendida', REVOCADA: 'Credencial revocada' }[cred.estado] || 'Credencial no válida';
  } else if (!cred.activo) motivo = 'Usuario o vehículo dado de baja';
  else if (cred.vigente_desde && hoy < cred.vigente_desde) motivo = 'La credencial aún no está vigente';
  else if (cred.vigente_hasta && hoy > cred.vigente_hasta) motivo = 'Credencial vencida';

  // Nunca se deja un vehículo atrapado: la salida siempre se permite
  if (motivo && tipo === 'SALIDA') return { permitido: true, tipo, nota: `${motivo}. Se permite la salida.` };
  return { permitido: !motivo, tipo, motivo };
}

async function alLeerQR(texto) {
  if (UI.ocupado) return;
  await procesarHash(await sha256(texto.trim()));
}

/* Búsqueda manual: folio (TEC-000008), placas o el código del QR */
async function buscarManual(texto) {
  const norm = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const t = norm(texto);
  if (!t) return null;
  const todas = await DB.todos('credenciales');
  const hallados = todas.filter((c) => norm(c.folio) === t || (c.placas && norm(c.placas) === t));
  hallados.sort((a, b) => (a.estado === 'ACTIVA' ? -1 : 0) - (b.estado === 'ACTIVA' ? -1 : 0));
  return hallados[0] || Provisionales.porPlacas(t, norm);
}

async function procesarHash(hash) {
  if (UI.ocupado) return;
  const ventana = ((await DB.get('meta', 'ventana')) || 20) * 1000;
  const previo = UI.recientes.get(hash);
  if (previo && Date.now() - previo < ventana) {
    aviso('Ese código ya se registró hace unos segundos', 'info');
    return;
  }

  // Primero el padrón de la escuela; si no está, los registros nuevos del buzón (provisionales)
  const cred = (await DB.porIndice('credenciales', 'qr_hash', hash)) || (await Provisionales.porHash(hash));
  const dentro = cred ? !!(await DB.get('recinto', cred.id)) : false;
  UI.actual = { hash, cred, ...evaluar(cred, dentro) };
  pintarDatos(UI.actual);

  if (!UI.actual.permitido) {
    await registrar(UI.actual);  // los intentos denegados también quedan en la bitácora
    return;
  }
  if (await Ajustes.autoConfirmar()) {
    await registrar(UI.actual);
  } else {
    UI.ocupado = true;
    $('#btn-confirmar').disabled = false;
    $('#btn-cancelar').hidden = false;
    $('#btn-confirmar').scrollIntoView({ behavior: 'smooth', block: 'center' });
    if (navigator.vibrate) navigator.vibrate(60);
  }
}

async function registrar(a) {
  UI.ocupado = true;
  $('#btn-confirmar').disabled = true;
  const ahora = new Date();
  const item = {
    uuid_evento: uuid4(),
    qr_hash: a.hash,
    ocurrido_en: ahora.toISOString(),
    tipo_local: a.tipo,
    permitido: a.permitido,
    credencial_id: a.cred ? a.cred.id : null,
    persona: a.cred ? a.cred.persona : null,
    placas: a.cred ? a.cred.placas : null,
  };
  await DB.poner('cola', item);
  if (a.permitido && a.cred) {
    if (a.tipo === 'ENTRADA') await DB.poner('recinto', { credencial_id: a.cred.id, hora_entrada: item.ocurrido_en });
    else await DB.borrar('recinto', a.cred.id);
  }
  UI.recientes.set(a.hash, Date.now());

  const ultimo = {
    texto: a.permitido ? `${a.tipo === 'ENTRADA' ? 'Entrada' : 'Salida'} registrada exitosamente` : `Acceso denegado (${a.motivo})`,
    hora: horaLocal(ahora),
    ok: a.permitido,
  };
  await DB.poner('meta', ultimo, 'ultimo');
  pintarUltimo(ultimo);
  destello(a);
  pitido(a.permitido);
  if (navigator.vibrate) navigator.vibrate(a.permitido ? [80] : [200, 100, 200]);

  clearTimeout(UI.temporizadorReset);
  UI.temporizadorReset = setTimeout(limpiarDatos, a.permitido ? 2500 : 4000);
  pintarPendientes();
  Sync.ejecutar();
}

/* ================= Pintado ================= */
function iniciales(nombre) {
  return (nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function pintarDatos(a) {
  const c = a.cred;
  $('#datos-vacio').hidden = true;
  $('#datos').hidden = false;
  $('#d-avatar').textContent = c ? iniciales(c.persona) : '?';
  $('#d-nombre').textContent = c ? c.persona : 'Código no registrado';
  $('#d-control').textContent = (c && c.numero_control) || '—';
  $('#d-tipo-persona').textContent = (c && TIPOS_PERSONA[c.tipo_persona]) || '—';
  $('#d-correo').textContent = (c && c.correo) || '—';
  $('#d-telefono').textContent = (c && c.telefono) || '—';
  $('#d-tipo-veh').textContent = (c && c.tipo_vehiculo) || '—';
  $('#d-placas').textContent = (c && c.placas) || '—';
  $('#d-marca').textContent = (c && [c.marca, c.modelo].filter(Boolean).join(' ')) || '—';
  $('#d-color').textContent = (c && c.color) || '—';

  const pill = $('#d-estado');
  if (a.permitido && !a.nota) { pill.className = 'pastilla ok'; pill.textContent = 'AUTORIZADO • VIGENTE'; }
  else if (a.permitido) { pill.className = 'pastilla aviso'; pill.textContent = 'SALIDA PERMITIDA'; }
  else { pill.className = 'pastilla mal'; pill.textContent = 'DENEGADO • ' + a.motivo.toUpperCase(); }
  const nota = $('#d-nota');
  let textoNota = a.nota || '';
  if (c && c.provisional) {
    if (a.permitido && !a.nota) { pill.className = 'pastilla aviso'; pill.textContent = 'AUTORIZADO • REGISTRO NUEVO'; }
    textoNota = (textoNota ? textoNota + ' ' : '')
      + 'Se registró en la app y aún no llega a la computadora de la escuela; el acceso se guardará al sincronizar.';
  }
  nota.hidden = !textoNota;
  nota.textContent = textoNota;

  $('#t-entrada').classList.toggle('elegido', a.tipo === 'ENTRADA');
  $('#t-salida').classList.toggle('elegido', a.tipo === 'SALIDA');
  $('#tarjeta-datos').classList.toggle('denegada', !a.permitido);
}

function limpiarDatos() {
  UI.actual = null;
  UI.ocupado = false;
  $('#datos').hidden = true;
  $('#datos-vacio').hidden = false;
  $('#tarjeta-datos').classList.remove('denegada');
  $('#t-entrada').classList.remove('elegido');
  $('#t-salida').classList.remove('elegido');
  $('#btn-confirmar').disabled = true;
  $('#btn-cancelar').hidden = true;
  $('#destello').hidden = true;
}

function destello(a) {
  const d = $('#destello');
  const clase = !a.permitido ? 'denegado' : a.tipo === 'ENTRADA' ? 'entrada' : 'salida';
  d.className = 'destello ' + clase;
  $('#destello-ico').innerHTML = ico(!a.permitido ? 'x' : a.tipo === 'ENTRADA' ? 'enter' : 'exit', 96);
  $('#destello-titulo').textContent = !a.permitido ? 'ACCESO DENEGADO' : a.tipo;
  $('#destello-sub').textContent = !a.permitido ? a.motivo : `${a.cred.persona} · ${a.cred.placas || a.cred.tipo_vehiculo}`;
  d.hidden = false;
  d.onclick = () => { d.hidden = true; };
  setTimeout(() => { d.hidden = true; }, a.permitido ? 1600 : 2600);
}

function pintarUltimo(u) {
  const p = $('#ultimo');
  if (!u) { p.textContent = 'Último marcaje: —'; return; }
  p.textContent = `Último marcaje: ${u.texto} • ${u.hora}`;
  p.classList.toggle('mal', !u.ok);
}

async function pintarPendientes() {
  const n = await DB.contar('cola');
  const el = $('#pendientes');
  el.hidden = n === 0;
  el.textContent = `${n} sin enviar`;
}

async function pintarEstadoSync(e) {
  const barra = $('#estado-red');
  const texto = $('#estado-texto');
  barra.className = 'estado-red';
  if (e.fase === 'sincronizando') {
    barra.classList.add('sync');
    texto.textContent = 'Sincronizando…';
  } else if (e.fase === 'ok') {
    barra.classList.add('ok');
    texto.textContent = `En línea • sincronizado ${horaLocal().slice(0, 5)}`;
    if (e.ajustados && e.ajustados.length) {
      aviso(`${e.ajustados.length} registro(s) se ajustaron en el servidor; el administrador puede revisarlos.`, 'info');
    }
  } else if (e.fase === 'sesion') {
    barra.classList.add('mal');
    texto.textContent = 'Sesión expirada • toca para entrar';
    barra.onclick = cerrarSesion;
  } else if (e.fase === 'red') {
    texto.textContent = 'Conectando…';
  } else {
    barra.classList.add('offline');
    const ult = await DB.get('meta', 'ultima_sync');
    texto.textContent = `Sin conexión • trabajando sin red${ult ? ' (última sync ' + horaLocal(new Date(ult)).slice(0, 5) + ')' : ''}`;
  }
  if (e.fase !== 'sesion') barra.onclick = null;
  const total = await DB.contar('credenciales');
  if (!total && e.fase !== 'sincronizando') {
    texto.textContent += ' • sin padrón descargado';
  }
  pintarPendientes();
}

async function abrirMenu() {
  const [cred, dentro, cola, prov, buzon] = await Promise.all([DB.contar('credenciales'), DB.contar('recinto'), DB.contar('cola'),
    Provisionales.contar(), DB.get('meta', 'buzon')]);
  $('#hoja-info').innerHTML = `Credenciales en el teléfono: <b>${cred}</b><br>Vehículos dentro: <b>${dentro}</b><br>Registros sin enviar: <b>${cola}</b>`
    + `<br>Registros nuevos (buzón): <b>${buzon ? prov : 'sin configurar'}</b>`;
  $('#nombre-caseta').value = await Ajustes.nombreCaseta();
  $('#auto-confirmar').checked = await Ajustes.autoConfirmar();
  $('#hoja').hidden = false;
}

async function cerrarSesion() {
  const cola = await DB.contar('cola');
  if (cola && !window.confirm(`Hay ${cola} registro(s) sin enviar. Se guardan en el teléfono y se enviarán cuando alguien vuelva a iniciar sesión. ¿Cerrar sesión?`)) return;
  Sync.detener();
  if (UI.escaner) UI.escaner.detener();
  $('#visor').classList.remove('encendido');
  $('#insignia-escaneo').hidden = true;
  $('#hoja').hidden = true;
  Sesion.cerrar();
  mostrarLogin();
}

document.addEventListener('DOMContentLoaded', iniciar);
