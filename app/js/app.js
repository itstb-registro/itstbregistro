/* ITSTBRegistro — app de clientes: registro y credencial digital (funciona sin internet) */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (v) => (v == null ? '' : String(v).replace(/[&<>"']/g,
  (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const pad = (n) => String(n).padStart(2, '0');
const hoy = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const fecha = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '');
const TIPOS_PERSONA = { ALUMNO: 'ALUMNO', DOCENTE: 'DOCENTE', ADMINISTRATIVO: 'ADMINISTRATIVO', VISITANTE: 'VISITANTE' };

/* ================= Conexiones =================
 * Registro: buzón de Google Sheets (siempre disponible, aunque la computadora de la escuela esté apagada).
 * Estado de una credencial ya importada: servidor de la escuela (cuando está prendido). */
const CFG = window.ITSTB_CONFIG || {};
const EN_SERVIDOR = location.pathname.startsWith('/clientes'); // abierta desde la computadora de la escuela
const SERVIDOR = EN_SERVIDOR ? '' : String(CFG.SERVIDOR_URL || '').replace(/\/+$/, '');
const buzonListo = () => /^https:\/\/script\.google(usercontent)?\.com\//.test(CFG.BUZON_URL || '');
const INFO_POR_DEFECTO = {
  institucion: 'Tecnológico',
  tipos_vehiculo: [
    { id: 1, nombre: 'Automóvil' }, { id: 2, nombre: 'Motocicleta' }, { id: 3, nombre: 'Camioneta' }, { id: 4, nombre: 'Bicicleta' },
  ],
};

class SinConexion extends Error {}

async function buzon(params, cuerpo) {
  const url = CFG.BUZON_URL + (params ? '?' + new URLSearchParams(params) : '');
  let r;
  try {
    // Cuerpo como texto simple: Google lo acepta sin pedir permisos extra al navegador (CORS)
    r = await fetch(url, cuerpo ? { method: 'POST', body: JSON.stringify(cuerpo) } : { cache: 'no-store' });
  } catch (e) {
    throw new SinConexion('No hay conexión. Revisa tu internet e intenta de nuevo.');
  }
  const d = await r.json().catch(() => null);
  if (!d) throw new SinConexion('El sistema de registro no respondió. Intenta de nuevo en un momento.');
  if (!d.ok) throw new Error(d.error || 'No se pudo completar el registro');
  return d;
}

/* ================= Almacén local ================= */
const Datos = (() => {
  const CLAVE = 'itstb';
  let d = { perfil: null, foto: null, credenciales: [], principal: null, ultimaVerif: null, info: null };
  try { Object.assign(d, JSON.parse(localStorage.getItem(CLAVE)) || {}); } catch (e) { /* vacío */ }
  const guardar = () => {
    try { localStorage.setItem(CLAVE, JSON.stringify(d)); } catch (e) { aviso('No se pudo guardar en el teléfono (memoria llena)', 'error'); }
  };
  return {
    get: () => d,
    guardar,
    principal: () => d.credenciales.find((c) => c.uuid === d.principal) || d.credenciales[0] || null,
    borrarTodo() { d = { perfil: null, foto: null, credenciales: [], principal: null, ultimaVerif: null, info: d.info }; guardar(); },
  };
})();

/* ================= Utilidades de interfaz ================= */
function aviso(texto, tipo = 'info') {
  const el = document.createElement('div');
  el.className = `aviso aviso-${tipo}`;
  el.textContent = texto;
  $('#avisos').append(el);
  setTimeout(() => el.classList.add('fuera'), 3800);
  setTimeout(() => el.remove(), 4300);
}

function modal(html) {
  $('#modal-cuerpo').innerHTML = html;
  $('#modal').hidden = false;
}

function mostrarVista(id) {
  $$('.vista').forEach((v) => { v.hidden = v.id !== id; });
  window.scrollTo(0, 0);
}

function iniciales(nombre) {
  return (nombre || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');
}

function errorApi(datos, status) {
  if (datos && typeof datos.detail === 'string') return datos.detail;
  if (datos && Array.isArray(datos.detail)) {
    return datos.detail.map((e) => {
      const campo = Array.isArray(e.loc) ? e.loc[e.loc.length - 1] : '';
      return (campo ? campo + ': ' : '') + e.msg;
    }).join('\n');
  }
  return `Error ${status}`;
}

/* ================= Instalación como app ================= */
// Chrome/Android avisa que la app se puede instalar; se guarda el aviso para usarlo con un toque.
let avisoInstalar = null;
const yaInstalada = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const esIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  avisoInstalar = e;
  const b = document.getElementById('bv-instalar');
  if (b) b.hidden = false;
});
window.addEventListener('appinstalled', () => {
  avisoInstalar = null;
  const b = document.getElementById('bv-instalar');
  if (b) b.hidden = true;
  aviso('ITSTBRegistro quedó instalada. Ábrela desde tu pantalla de inicio.', 'ok');
});

async function instalarApp() {
  if (avisoInstalar) {
    avisoInstalar.prompt();
    try { await avisoInstalar.userChoice; } catch (e) { /* cancelado */ }
    avisoInstalar = null;
    $('#bv-instalar').hidden = true;
    $('#modal').hidden = true;
    return;
  }
  instruccionesInstalar();
}

function instruccionesInstalar() {
  modal(esIOS()
    ? `<h3>Instalar en iPhone</h3><ol>
        <li>Abre esta página en <b>Safari</b>.</li>
        <li>Toca el botón <b>Compartir</b> (cuadro con flecha hacia arriba).</li>
        <li>Elige <b>Agregar a pantalla de inicio</b> y luego <b>Agregar</b>.</li></ol>`
    : `<h3>Instalar en Android</h3><ol>
        <li>Abre esta página en <b>Google Chrome</b>.</li>
        <li>Toca el menú <b>⋮</b> (arriba a la derecha).</li>
        <li>Elige <b>Agregar a la pantalla principal</b> o <b>Instalar app</b>, y confirma.</li></ol>`);
}

// Llegó desde la página de descarga (/?instalar=1): ofrecer la instalación
function ofrecerInstalacion() {
  if (!new URLSearchParams(location.search).has('instalar') || yaInstalada()) return;
  history.replaceState(null, '', location.pathname);
  setTimeout(() => {
    if (avisoInstalar) {
      modal(`<h3>Instalar ITSTBRegistro</h3>
        <p>Instálala para abrirla como una app desde tu pantalla de inicio, incluso sin internet.</p>
        <button class="btn-verde" id="modal-instalar">Instalar ahora</button>`);
      $('#modal-instalar').onclick = instalarApp;
    } else {
      instruccionesInstalar();
    }
  }, 1200);
}

/* ================= Arranque ================= */
async function iniciar() {
  pintarIconos();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { /* sin https */ });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  const d = Datos.get();
  aplicarInfo(d.info || INFO_POR_DEFECTO);
  cargarInfo();

  // Bienvenida
  $('#bv-ver').onclick = () => {
    if (Datos.get().credenciales.length) return abrirApp('inicio');
    modal(`<h3>Aún no hay credencial en este teléfono</h3>
      <p>Si es tu primera vez, toca <b>Registrarse por primera vez</b>.</p>
      <p>Si ya te habías registrado en otro teléfono, pide en administración que te generen un QR nuevo.</p>`);
  };
  $('#bv-registro').onclick = () => abrirRegistro(false);
  $('#bv-instalar').onclick = instalarApp;
  if (avisoInstalar) $('#bv-instalar').hidden = false;

  // Registro
  $('#reg-volver').onclick = () => { borrarBorrador(); return Datos.get().credenciales.length ? abrirApp('inicio') : mostrarVista('v-bienvenida'); };
  $('#reg-siguiente').onclick = irPaso2;
  $('#reg-atras').onclick = () => irPaso1();
  $('#form-registro').addEventListener('submit', enviarRegistro);
  $('[name=tipo_persona]').addEventListener('change', ajustarRequeridos);
  $('#sel-tipo').addEventListener('change', ajustarRequeridos);
  $('#foto-camara').addEventListener('change', cargarFoto);
  $('#foto-galeria').addEventListener('change', cargarFoto);
  $('#form-registro').addEventListener('input', guardarBorrador);
  $('#form-registro').addEventListener('change', guardarBorrador);
  $('#foto-quitar').onclick = () => { fotoNueva = null; pintarFotoFormulario(); guardarBorrador(); };

  // App
  document.addEventListener('click', (e) => {
    const ir = e.target.closest('[data-ir]');
    if (ir) abrirApp(ir.dataset.ir);
    const acc = e.target.closest('[data-accion]');
    if (acc && acc.dataset.accion === 'otro') abrirRegistro(true);
    if (acc && acc.dataset.accion === 'ampliar') ampliarQR();
    if (acc && acc.dataset.accion === 'corregir') abrirCorreccion(acc.dataset.uuid);
    if (e.target.closest('[data-ayuda]')) mostrarAyuda();
    if (e.target.closest('[data-politicas]')) mostrarPoliticas();
  });
  $('#qr-grande').onclick = cerrarQR;
  $('#modal-ok').onclick = () => { $('#modal').hidden = true; };
  $('#aj-verificar').onclick = async () => { await verificar(true); pintarAjustes(); };
  $('#aj-borrar').onclick = borrarDatos;

  window.addEventListener('online', () => { verificar(); pintarEstadoRed(); });
  window.addEventListener('offline', pintarEstadoRed);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificar(); });

  if (leerBorrador()) {
    // Android pudo cerrar Chrome al abrir la cámara: se retoma el registro donde iba
    abrirRegistro(!!leerBorrador().modoOtro, true);
    aviso('Recuperamos los datos que ya habías escrito.', 'info');
  } else if (d.credenciales.length) abrirApp('inicio');
  else mostrarVista('v-bienvenida');
  verificar();
  ofrecerInstalacion();
}

async function cargarInfo() {
  let info = null;
  if (buzonListo()) {
    try { info = (await buzon({ accion: 'info' })).info; } catch (e) { info = null; }
  }
  if (!info) {
    try {
      const r = await fetch(SERVIDOR + '/api/publico/info', { cache: 'no-store' });
      if (r.ok) info = await r.json();
    } catch (e) { /* sin red: se usa lo guardado */ }
  }
  if (!info || !Array.isArray(info.tipos_vehiculo) || !info.tipos_vehiculo.length) return;
  Datos.get().info = info;
  Datos.guardar();
  aplicarInfo(info);
}

function aplicarInfo(info) {
  $$('[data-institucion]').forEach((el) => { el.textContent = info.institucion.toUpperCase(); });
  $$('[data-institucion-normal]').forEach((el) => { el.textContent = info.institucion; });
  const sel = $('#sel-tipo');
  const valor = sel.value;
  sel.innerHTML = '<option value="">Seleccione…</option>' + info.tipos_vehiculo
    .map((t) => `<option value="${t.id}">${esc(t.nombre)}</option>`).join('');
  if (valor) sel.value = valor;
}

/* ================= Registro ================= */
let modoOtro = false;
let fotoNueva = null;
let reemplaza = null;  // uuid de un registro rechazado que se está corrigiendo
let intento = null;    // { id, qr } de un envío cuyo resultado se desconoce (se cortó internet)
const CLAVE_BORRADOR = 'itstb_borrador';

function leerBorrador() {
  try { return JSON.parse(localStorage.getItem(CLAVE_BORRADOR)); } catch (e) { return null; }
}

function guardarBorrador() {
  const f = $('#form-registro');
  const campos = Object.fromEntries(new FormData(f));
  delete campos.foto;
  const borrador = { campos, foto: fotoNueva, modoOtro, paso2: !$('#sec-vehiculo').hidden };
  try { localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador)); } catch (e) {
    try { delete borrador.foto; localStorage.setItem(CLAVE_BORRADOR, JSON.stringify(borrador)); } catch (e2) { /* sin espacio */ }
  }
}

function borrarBorrador() {
  try { localStorage.removeItem(CLAVE_BORRADOR); } catch (e) { /* nada */ }
}

function abrirRegistro(otro, restaurar = false) {
  modoOtro = otro && !!Datos.get().perfil;
  reemplaza = null;
  intento = null;
  const f = $('#form-registro');
  f.reset();
  $('#reg-error').hidden = true;
  fotoNueva = null;
  const p = Datos.get().perfil;
  if (modoOtro) {
    Object.entries(p).forEach(([k, v]) => { if (f.elements[k]) f.elements[k].value = v || ''; });
    $('#reg-sub').textContent = 'Agrega otro vehículo a tu credencial';
    $('#reg-quien').hidden = false;
    $('#reg-quien').textContent = `Vehículo para ${p.nombre_completo}${p.numero_control ? ' (' + p.numero_control + ')' : ''}`;
    irPaso2(true);
  } else {
    $('#reg-sub').textContent = 'Crea tu credencial digital para acceso vehicular';
    $('#reg-quien').hidden = true;
    irPaso1();
  }
  const b = restaurar ? leerBorrador() : null;
  if (b) {
    Object.entries(b.campos || {}).forEach(([k, v]) => { if (f.elements[k] && f.elements[k].type !== 'file') f.elements[k].value = v; });
    fotoNueva = b.foto || null;
    if (b.paso2 && !modoOtro) irPaso2(true);
  } else if (!restaurar) {
    borrarBorrador();
  }
  pintarFotoFormulario();
  ajustarRequeridos();
  mostrarVista('v-registro');
}

/* Un registro fue rechazado: se abre el formulario con lo que se había enviado para corregirlo */
function abrirCorreccion(uuid) {
  const c = Datos.get().credenciales.find((x) => x.uuid === uuid);
  if (!c) return;
  abrirRegistro(false);
  reemplaza = uuid;
  const f = $('#form-registro');
  Object.entries(c.envio || {}).forEach(([k, v]) => { if (f.elements[k] && f.elements[k].type !== 'file') f.elements[k].value = v == null ? '' : v; });
  ajustarRequeridos();
  $('#reg-sub').textContent = 'Corrige tus datos y vuelve a enviarlos';
  if (c.error) mostrarError('Motivo del rechazo: ' + c.error);
}

function ajustarRequeridos() {
  const f = $('#form-registro');
  const visitante = f.tipo_persona.value === 'VISITANTE';
  f.numero_control.required = !visitante;
  f.correo.required = !visitante;
  $('#nc-req').hidden = visitante;
  const tipo = $('#sel-tipo').selectedOptions[0];
  const bici = tipo && /bici/i.test(tipo.textContent);
  f.placas.required = !bici;
  f.marca.required = !bici;
  f.modelo.required = !bici;
}

function validarSeccion(id) {
  const campos = $$(`#${id} input, #${id} select`);
  for (const c of campos) {
    if (c.type === 'file') continue;
    c.value = c.type === 'email' ? c.value.trim() : c.value;
    if (!c.checkValidity()) {
      c.focus();
      const etiqueta = c.closest('label') ? c.closest('label').firstChild.textContent.replace('*', '').trim() : 'Campo';
      mostrarError(c.validity.valueMissing ? `Falta: ${etiqueta}` : `Revisa: ${etiqueta}`);
      return false;
    }
  }
  $('#reg-error').hidden = true;
  return true;
}

function mostrarError(texto) {
  const e = $('#reg-error');
  e.textContent = texto;
  e.hidden = false;
}

function irPaso1() {
  $('#sec-personales').hidden = false;
  $('#sec-vehiculo').hidden = true;
  $('#reg-siguiente').hidden = false;
  $('#reg-enviar').hidden = true;
  $('#reg-atras').hidden = true;
  $('#paso-p1').className = 'activo';
  $('#paso-p2').className = '';
  $('#paso-texto').textContent = 'Paso 1 de 2: Datos personales';
}

function irPaso2(directo = false) {
  if (directo !== true && !validarSeccion('sec-personales')) return;
  $('#sec-personales').hidden = true;
  $('#sec-vehiculo').hidden = false;
  $('#reg-siguiente').hidden = true;
  $('#reg-enviar').hidden = false;
  $('#reg-atras').hidden = modoOtro;
  $('#paso-p1').className = 'hecho';
  $('#paso-p2').className = 'activo';
  $('#paso-texto').textContent = 'Paso 2 de 2: Vehículo y Credencial';
  window.scrollTo(0, 0);
}

async function cargarFoto(e) {
  const archivo = e.target.files[0];
  e.target.value = '';
  if (!archivo) return;
  $('#foto-texto').textContent = 'Procesando foto…';
  try {
    fotoNueva = await reducirFoto(archivo, 320);
    pintarFotoFormulario();
    guardarBorrador();
  } catch (err) {
    pintarFotoFormulario();
    aviso('No se pudo leer la foto. Intenta con otra o desde la Galería.', 'error');
  }
}

/* Reduce la foto a un cuadrado de `lado` px usando poca memoria:
 * el navegador la decodifica ya pequeña (createImageBitmap con resize), sin cargar los 12+ MP. */
async function reducirFoto(archivo, lado) {
  let fuente = null;
  let ancho = 0;
  let alto = 0;
  if ('createImageBitmap' in window) {
    try {
      fuente = await createImageBitmap(archivo, { resizeWidth: lado * 2, resizeQuality: 'medium', imageOrientation: 'from-image' });
    } catch (e) {
      try { fuente = await createImageBitmap(archivo, { resizeWidth: lado * 2 }); } catch (e2) { fuente = null; }
    }
    if (fuente) { ancho = fuente.width; alto = fuente.height; }
  }
  let url = null;
  if (!fuente) {
    url = URL.createObjectURL(archivo);
    fuente = new Image();
    fuente.src = url;
    await fuente.decode();
    ancho = fuente.naturalWidth;
    alto = fuente.naturalHeight;
  }
  const m = Math.min(ancho, alto);
  const c = document.createElement('canvas');
  c.width = c.height = lado;
  c.getContext('2d').drawImage(fuente, (ancho - m) / 2, (alto - m) / 2, m, m, 0, 0, lado, lado);
  if (fuente.close) fuente.close();
  if (url) URL.revokeObjectURL(url);
  const datos = c.toDataURL('image/jpeg', 0.8);
  c.width = c.height = 0; // libera la memoria del lienzo
  return datos;
}

function pintarFotoFormulario() {
  const foto = fotoNueva || (modoOtro ? null : null);
  $('#foto-vista').hidden = !foto;
  if (foto) $('#foto-img').src = foto;
  $('#foto-texto').classList.toggle('cargada', !!foto);
  $('#foto-texto').textContent = foto ? '✓ Foto cargada' : 'Foto (opcional)';
}

async function enviarRegistro(e) {
  e.preventDefault();
  if (!modoOtro && !validarSeccion('sec-personales')) { irPaso1(); return; }
  if (!validarSeccion('sec-vehiculo')) return;
  if (!navigator.onLine) { mostrarError('Necesitas internet para registrarte. Tu credencial funcionará sin internet después.'); return; }

  const f = e.target;
  const datos = Object.fromEntries(new FormData(f));
  delete datos.foto;
  Object.keys(datos).forEach((k) => { datos[k] = String(datos[k]).trim(); });
  datos.nombre_completo = datos.nombre_completo.split(/\s+/).join(' ');
  datos.placas = datos.placas.toUpperCase().replace(/\s/g, '');
  datos.tipo_vehiculo_id = Number(datos.tipo_vehiculo_id);
  const tipoVehiculo = $('#sel-tipo').selectedOptions[0] ? $('#sel-tipo').selectedOptions[0].textContent : '';

  const boton = $('#reg-enviar');
  boton.disabled = true;
  boton.lastChild.textContent = 'REGISTRANDO…';
  try {
    let cred;
    if (buzonListo()) {
      // El QR se crea aquí, en el teléfono. Al buzón sólo viaja su huella (SHA-256).
      if (!intento) intento = { id: Cripto.nuevoUuid(), qr: Cripto.nuevoTextoQR() };
      const { id, qr } = intento;
      try {
        await buzon(null, { accion: 'registrar', id, qr_hash: await Cripto.sha256(qr), datos, foto: fotoNueva || undefined });
      } catch (ex) {
        if (!(ex instanceof SinConexion)) intento = null; // rechazo seguro: el próximo envío es nuevo
        throw ex;
      }
      intento = null;
      cred = {
        uuid: id, folio: null, estado: 'EN_VALIDACION', version: 1, versionServidor: 1, vigente_hasta: null,
        tipo_vehiculo: tipoVehiculo, placas: datos.placas, marca: datos.marca, modelo: datos.modelo, color: datos.color,
        qr_texto: qr, qr_svg: QR.svg(qr), envio: datos, registrada: new Date().toISOString(),
      };
    } else {
      cred = await registrarEnServidor(datos);
    }

    const d = Datos.get();
    d.perfil = {
      nombre_completo: datos.nombre_completo, numero_control: datos.numero_control || '',
      tipo_persona: datos.tipo_persona || (d.perfil && d.perfil.tipo_persona) || 'ALUMNO',
      correo: datos.correo || '', telefono: datos.telefono || '',
    };
    if (fotoNueva) d.foto = fotoNueva;
    if (reemplaza) d.credenciales = d.credenciales.filter((c) => c.uuid !== reemplaza);
    d.credenciales.push(cred);
    d.principal = cred.uuid;
    d.ultimaVerif = Date.now();
    Datos.guardar();
    borrarBorrador();
    reemplaza = null;
    abrirApp('inicio');
    aviso(cred.estado === 'ACTIVA' ? '¡Listo! Tu credencial ya funciona.'
      : cred.estado === 'EN_VALIDACION' ? '¡Registro recibido! Tu QR se activará en cuanto administración lo procese.'
        : 'Registro enviado: tu credencial espera aprobación.', 'ok');
  } catch (ex) {
    mostrarError(ex.message);
  } finally {
    boton.disabled = false;
    boton.lastChild.textContent = 'REGISTRAR Y GENERAR QR';
  }
}

/* Respaldo: si no hay buzón configurado, registra directo en el servidor de la escuela */
async function registrarEnServidor(datos) {
  const cuerpo = Object.assign({}, datos);
  if (fotoNueva) cuerpo.foto = fotoNueva;
  let r;
  try {
    r = await fetch(SERVIDOR + '/api/publico/registro', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo),
    });
  } catch (ex) {
    throw new Error('No hay conexión con el sistema. Intenta de nuevo en un momento.');
  }
  const res = await r.json().catch(() => null);
  if (!r.ok) throw new Error(errorApi(res, r.status));
  return {
    uuid: res.uuid, folio: res.folio, estado: res.estado, version: res.version, versionServidor: res.version,
    vigente_hasta: res.vigente_hasta, tipo_vehiculo: res.tipo_vehiculo, placas: res.placas,
    marca: res.marca, modelo: res.modelo, color: res.color, qr_svg: res.qr_svg, qr_texto: res.qr_texto,
    registrada: new Date().toISOString(),
  };
}

/* ================= App ================= */
function abrirApp(pestana) {
  mostrarVista('v-app');
  $$('.pestana').forEach((p) => { p.hidden = p.id !== 'p-' + pestana; });
  $$('.nav-inferior button').forEach((b) => b.classList.toggle('activo', b.dataset.ir === pestana));
  pintarAvatar();
  if (pestana === 'inicio') pintarInicio();
  if (pestana === 'vehiculos') pintarVehiculos();
  if (pestana === 'ajustes') pintarAjustes();
  window.scrollTo(0, 0);
}

function pintarAvatar() {
  const d = Datos.get();
  const el = $('#avatar-mini');
  el.innerHTML = d.foto ? `<img src="${d.foto}" alt="">` : esc(iniciales(d.perfil && d.perfil.nombre_completo));
  el.classList.toggle('en-linea', navigator.onLine);
}

/* Estado visible de una credencial: activo, pendiente, reemplazado… */
function estadoDe(c) {
  if (c.estado === 'EN_VALIDACION') {
    return { clase: 'aviso', texto: 'EN VALIDACIÓN',
      nota: 'Registro recibido. Tu QR empezará a funcionar en la caseta en cuanto administración lo procese '
        + '(normalmente en unos minutos durante el horario escolar). No necesitas hacer nada más.' };
  }
  if (c.estado === 'RECHAZADO') {
    return { clase: 'mal', texto: 'RECHAZADO', nota: `No se pudo registrar: ${c.error || 'datos no válidos'}. Corrige tus datos y envíalos de nuevo.` };
  }
  if (c.eliminada) return { clase: 'mal', texto: 'DADA DE BAJA', nota: 'Este registro fue eliminado por administración. Este QR ya no funciona.' };
  if ((c.versionServidor || c.version) > c.version) {
    return { clase: 'mal', texto: 'QR REEMPLAZADO', nota: 'Administración generó un QR nuevo para este vehículo; este ya no sirve. Pide tu QR nuevo.' };
  }
  if (c.estado === 'ACTIVA' && c.vigente_hasta && c.vigente_hasta < hoy()) {
    return { clase: 'mal', texto: 'VENCIDA', nota: `Venció el ${fecha(c.vigente_hasta)}. Acude a administración para renovarla.` };
  }
  return {
    ACTIVA: { clase: 'ok', texto: 'ACTIVO' },
    PENDIENTE: { clase: 'aviso', texto: 'PENDIENTE', nota: 'Tu registro espera la aprobación de administración.' },
    SUSPENDIDA: { clase: 'mal', texto: 'SUSPENDIDA', nota: 'Tu credencial está suspendida. Acude a administración.' },
    REVOCADA: { clase: 'mal', texto: 'REVOCADA', nota: 'Esta credencial ya no es válida.' },
  }[c.estado] || { clase: 'aviso', texto: c.estado };
}

function htmlCredencial(c) {
  const d = Datos.get();
  const p = d.perfil || {};
  const st = estadoDe(c);
  const vehiculo = [c.tipo_vehiculo, [c.marca, c.modelo].filter(Boolean).join(' ')].filter(Boolean).join(' • ');
  const sync = c.estado === 'EN_VALIDACION'
    ? `<span class="sync">${ico('check', 16)} QR guardado en el teléfono • Esperando validación</span>`
    : navigator.onLine
    ? `<span class="sync ok">${ico('check', 16)} Credencial sincronizada • En línea</span>`
    : `<span class="sync">${ico('check', 16)} Guardada en el teléfono • Sin conexión</span>`;
  return `
    <article class="cred">
      <div class="cred-top">CREDENCIAL DIGITAL PERMANENTE</div>
      <div class="cred-banda">
        <div><b>${esc((d.info && d.info.institucion || 'Tecnológico').toUpperCase())}</b><small>CREDENCIAL DIGITAL DE ACCESO</small></div>
        ${ico('shield', 46)}
      </div>
      <div class="cred-cuerpo">
        <div class="cred-persona">
          <div class="cred-foto">${d.foto ? `<img src="${d.foto}" alt="">` : esc(iniciales(p.nombre_completo))}</div>
          <div class="cred-datos">
            <h2>${esc((p.nombre_completo || '').toUpperCase())}</h2>
            <div class="cred-etqs"><span class="pill-verde">${esc(TIPOS_PERSONA[p.tipo_persona] || 'ALUMNO')}</span>
              <span class="estado-${st.clase}">• ${esc(st.texto)}</span></div>
            ${p.numero_control ? `<small>Nº Control: <b>${esc(p.numero_control)}</b></small>` : ''}
          </div>
        </div>
        <p class="cred-veh">Vehículo Principal: <b>${esc(vehiculo)}</b><br>
          ${c.placas ? `Placas: <b>${esc(c.placas)}</b> • ` : ''}${c.color ? `Color: <b>${esc(c.color)}</b>` : ''}</p>
        <hr>
        <div class="cred-qr ${st.clase === 'mal' ? 'invalido' : ''}"><i></i><i></i><i></i><i></i>${c.qr_svg}</div>
        <h3 class="cred-codigo">Código de Acceso: ${c.folio ? '#' + esc(c.folio) : 'en trámite'}</h3>
        <p class="cred-ayuda">Muestra este código en el lector para ingresar o salir</p>
        ${st.nota ? `<p class="cred-nota ${st.clase}">${esc(st.nota)}</p>` : ''}
        ${c.estado === 'RECHAZADO' ? `<button class="btn-azul" data-accion="corregir" data-uuid="${esc(c.uuid)}">Corregir y enviar de nuevo</button>` : ''}
        <div class="centro">${sync}</div>
      </div>
    </article>`;
}

function pintarInicio() {
  const d = Datos.get();
  const c = Datos.principal();
  if (!c) { mostrarVista('v-bienvenida'); return; }
  const nombre = (d.perfil && d.perfil.nombre_completo || '').split(' ')[0];
  $('#hola').textContent = `Hola, ${nombre}`;
  const st = estadoDe(c);
  $('#hola-sub').textContent = st.clase === 'ok' ? 'Tu credencial digital está lista para escaneo'
    : c.estado === 'EN_VALIDACION' ? 'Tu registro se está validando' : 'Revisa el estado de tu credencial';
  $('#credencial').innerHTML = htmlCredencial(c);
  $('#btn-mis').textContent = `Ver mis vehículos registrados (${d.credenciales.length})`;
}

function pintarVehiculos() {
  const d = Datos.get();
  $('#lista-vehiculos').innerHTML = d.credenciales.map((c) => {
    const st = estadoDe(c);
    const principal = c.uuid === d.principal;
    return `<button class="vehiculo ${principal ? 'principal' : ''}" data-uuid="${esc(c.uuid)}">
      <span class="veh-ico">${ico(/moto/i.test(c.tipo_vehiculo) ? 'moto' : 'car', 30)}</span>
      <span class="veh-info"><b>${esc([c.marca, c.modelo].filter(Boolean).join(' ') || c.tipo_vehiculo)}</b>
        <small>${esc(c.placas || 'Sin placas')} • ${esc(c.folio || 'En validación')}</small></span>
      <span class="veh-estado estado-${st.clase}">${principal ? 'Principal' : esc(st.texto)}</span>
    </button>`;
  }).join('') || '<p class="vacio">Aún no tienes vehículos registrados.</p>';
  $$('#lista-vehiculos .vehiculo').forEach((b) => {
    b.onclick = () => { d.principal = b.dataset.uuid; Datos.guardar(); abrirApp('inicio'); };
  });
}

function pintarAjustes() {
  const d = Datos.get();
  pintarEstadoRed();
  $('#aj-verif').textContent = d.ultimaVerif ? new Date(d.ultimaVerif).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' }) : 'Nunca';
  $('#aj-total').textContent = d.credenciales.length;
}

function pintarEstadoRed() {
  const el = $('#aj-red');
  if (el) { el.textContent = navigator.onLine ? 'En línea' : 'Sin conexión'; el.className = navigator.onLine ? 'ok' : 'mal'; }
  pintarAvatar();
  if (!$('#p-inicio').hidden && !$('#v-app').hidden) pintarInicio();
}

/* ================= QR ampliado ================= */
let bloqueoPantalla = null;
async function ampliarQR() {
  const c = Datos.principal();
  if (!c) return;
  $('#qrg-nombre').textContent = (Datos.get().perfil || {}).nombre_completo || '';
  $('#qrg-qr').innerHTML = c.qr_svg;
  $('#qrg-folio').textContent = (c.folio ? '#' + c.folio : 'En validación') + (c.placas ? ' • ' + c.placas : '');
  $('#qr-grande').hidden = false;
  try { if ('wakeLock' in navigator) bloqueoPantalla = await navigator.wakeLock.request('screen'); } catch (e) { /* opcional */ }
}
function cerrarQR() {
  $('#qr-grande').hidden = true;
  if (bloqueoPantalla) { bloqueoPantalla.release().catch(() => {}); bloqueoPantalla = null; }
}

/* ================= Verificación ================= */
let verificando = false;
async function verificar(manual = false) {
  const d = Datos.get();
  if (verificando || !d.credenciales.length) return;
  if (!navigator.onLine) { if (manual) aviso('Sin conexión: se muestra la credencial guardada.', 'info'); return; }
  verificando = true;
  let cambios = false;
  let ok = 0;
  let activada = false;
  try {
    for (const c of d.credenciales) {
      // 1) Registros que esperan ser procesados: se pregunta al buzón
      if (c.estado === 'EN_VALIDACION') {
        if (!buzonListo()) continue;
        try {
          const s = await buzon({ accion: 'estado', id: c.uuid });
          ok++;
          if (s.estado === 'IMPORTADO') {
            c.folio = s.folio; c.estado = s.estado_credencial || 'ACTIVA'; c.vigente_hasta = s.vigente_hasta || null;
            delete c.envio;
            cambios = true; activada = c.estado === 'ACTIVA';
          } else if (s.estado === 'ERROR') {
            c.estado = 'RECHAZADO'; c.error = s.error || 'datos no válidos';
            cambios = true;
          }
        } catch (e) { /* sin red o buzón ocupado: se reintenta luego */ }
        continue;
      }
      if (c.estado === 'RECHAZADO') continue;
      // 2) Credenciales ya dadas de alta: se pregunta al servidor de la escuela (si está prendido)
      try {
        const r = await fetch(SERVIDOR + '/api/publico/credencial/' + encodeURIComponent(c.uuid), { cache: 'no-store' });
        if (r.status === 404) { if (!c.eliminada) { c.eliminada = true; cambios = true; } ok++; continue; }
        if (!r.ok) continue;
        const s = await r.json();
        ok++;
        if (s.estado !== c.estado || s.version !== c.versionServidor || s.vigente_hasta !== c.vigente_hasta || c.eliminada) {
          c.estado = s.estado; c.versionServidor = s.version; c.vigente_hasta = s.vigente_hasta; c.eliminada = false;
          if (s.folio) c.folio = s.folio;
          cambios = true;
        }
      } catch (e) { /* servidor apagado o sin red: se conserva lo guardado */ }
    }
    if (ok) d.ultimaVerif = Date.now();
    Datos.guardar();
    if (activada) aviso('¡Tu credencial ya está activa! Ya puedes usar tu QR en la caseta.', 'ok');
    else if (manual) {
      aviso(ok ? (cambios ? 'Credencial actualizada' : 'Tu credencial está al día')
        : 'No se pudo conectar. Tu credencial guardada sigue funcionando.', ok ? 'ok' : 'info');
    }
    if (!$('#v-app').hidden && !$('#p-inicio').hidden) pintarInicio();
    if (!$('#v-app').hidden && !$('#p-vehiculos').hidden) pintarVehiculos();
  } finally {
    verificando = false;
  }
}
// Mientras haya registros en validación se revisa cada minuto; si no, cada 5 minutos
setInterval(() => {
  if (document.hidden) return;
  const d = Datos.get();
  const pendiente = d.credenciales.some((c) => c.estado === 'EN_VALIDACION');
  if (pendiente || !d.ultimaVerif || Date.now() - d.ultimaVerif > 5 * 60 * 1000) verificar();
}, 60 * 1000);

/* ================= Ayuda y borrado ================= */
function mostrarAyuda() {
  modal(`<h3>¿Cómo funciona?</h3>
    <ol>
      <li>Regístrate una vez con tus datos y los de tu vehículo. Tu QR aparece al instante.</li>
      <li>Administración valida tu registro (normalmente en minutos); la app te avisa cuando ya está activo.</li>
      <li>Al llegar a la caseta, abre esta app y muestra tu código QR al portero.</li>
      <li>El sistema detecta solo si es entrada o salida.</li>
    </ol>
    <p><b>No necesitas internet</b> para mostrar tu QR: queda guardado en tu teléfono.</p>
    <p>Para instalar la app: menú ⋮ del navegador → <b>Agregar a la pantalla principal</b>.</p>
    <p>Si cambias de teléfono, pierdes tu QR o cambias de vehículo, acude a administración.</p>`);
}

function mostrarPoliticas() {
  modal(`<h3>Políticas de acceso vehicular</h3>
    <ul>
      <li>Tus datos se usan sólo para controlar el acceso vehicular a la institución.</li>
      <li>La credencial es personal e intransferible y corresponde al vehículo registrado.</li>
      <li>Cada entrada y salida queda registrada con fecha y hora.</li>
      <li>Administración puede suspender una credencial por mal uso.</li>
    </ul>`);
}

function borrarDatos() {
  if (!window.confirm('Se borrarán tu credencial y tu QR de este teléfono. Para recuperarlos tendrás que pedir un QR nuevo en administración. ¿Continuar?')) return;
  Datos.borrarTodo();
  mostrarVista('v-bienvenida');
  aviso('Datos borrados de este teléfono', 'info');
}

document.addEventListener('DOMContentLoaded', iniciar);
