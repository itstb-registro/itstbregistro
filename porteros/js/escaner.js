/* Lector de QR con la cámara.
 * Usa BarcodeDetector si el navegador lo trae (Chrome en Android) y si no, jsQR
 * (js/vendor/jsQR.js). En Windows/WebView2 se necesita jsQR.
 */
class EscanerQR {
  constructor(video, alLeer) {
    this.video = video;
    this.alLeer = alLeer;
    this.lienzo = document.createElement('canvas');
    this.ctx = this.lienzo.getContext('2d', { willReadFrequently: true });
    this.activo = false;
    this.ultimo = { texto: null, t: 0 };
    this.detector = null;
  }

  static disponible() {
    return ('BarcodeDetector' in window) || typeof window.jsQR === 'function';
  }

  async iniciar() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Este equipo no permite usar la cámara aquí');
    }
    // El lector nativo de Chrome sólo se usa si de verdad soporta QR en este teléfono
    if ('BarcodeDetector' in window) {
      try {
        const formatos = BarcodeDetector.getSupportedFormats ? await BarcodeDetector.getSupportedFormats() : ['qr_code'];
        if (formatos.includes('qr_code')) this.detector = new BarcodeDetector({ formats: ['qr_code'] });
      } catch (e) { this.detector = null; }
    }
    if (!this.detector && typeof window.jsQR !== 'function') {
      throw new Error('Falta el lector QR: copia jsQR.js en pwa-porteros/js/vendor/');
    }
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    this.video.setAttribute('playsinline', '');
    await this.video.play();
    this.activo = true;
    this._ciclo();
  }

  detener() {
    this.activo = false;
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.video.srcObject = null;
  }

  async _ciclo() {
    while (this.activo) {
      try {
        const texto = await this._leerCuadro();
        if (texto) this._entregar(texto);
      } catch (e) { /* cuadro ilegible: seguimos */ }
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  async _leerCuadro() {
    const v = this.video;
    if (v.readyState < 2 || !v.videoWidth) return null;
    this.turno = !this.turno;
    // Con los dos lectores disponibles se alternan: si uno falla en este teléfono, el otro lee
    if (this.detector && (this.turno || typeof window.jsQR !== 'function')) {
      try {
        const codigos = await this.detector.detect(v);
        if (codigos.length) return codigos[0].rawValue;
      } catch (e) {
        if (typeof window.jsQR === 'function') this.detector = null;
      }
      if (typeof window.jsQR !== 'function') return null;
    }
    if (typeof window.jsQR !== 'function') return null;
    // Se alterna entre el centro ampliado (donde está el marco verde: más detalle para QR
    // pequeños o lejanos) y la imagen completa (QR grandes o fuera del centro)
    this.recorte = !this.recorte;
    const vw = v.videoWidth, vh = v.videoHeight;
    let sx = 0, sy = 0, sw = vw, sh = vh;
    if (this.recorte) {
      const lado = Math.round(Math.min(vw, vh) * 0.75);
      sx = Math.round((vw - lado) / 2); sy = Math.round((vh - lado) / 2); sw = lado; sh = lado;
    }
    const escala = Math.min(1, 800 / Math.max(sw, sh));
    const w = Math.round(sw * escala);
    const h = Math.round(sh * escala);
    this.lienzo.width = w;
    this.lienzo.height = h;
    this.ctx.drawImage(v, sx, sy, sw, sh, 0, 0, w, h);
    const img = this.ctx.getImageData(0, 0, w, h);
    // attemptBoth: también lee QR claros sobre fondo oscuro (pantallas en modo oscuro)
    const codigo = window.jsQR(img.data, w, h, { inversionAttempts: 'attemptBoth' });
    return codigo ? codigo.data : null;
  }

  _entregar(texto) {
    const ahora = Date.now();
    // El mismo QR frente a la cámara no se envía más de una vez cada 4 s
    if (texto === this.ultimo.texto && ahora - this.ultimo.t < 4000) return;
    this.ultimo = { texto, t: ahora };
    this.alLeer(texto);
  }
}

/* Pitido corto: agudo = permitido, grave = denegado */
function pitido(ok) {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const vol = ctx.createGain();
    osc.frequency.value = ok ? 1046 : 220;
    osc.type = ok ? 'sine' : 'square';
    vol.gain.value = 0.08;
    osc.connect(vol).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.15 : 0.45));
    osc.onended = () => ctx.close();
  } catch (e) { /* sin audio */ }
}
