/* Sincronización de ida y vuelta con la laptop.
 * Sube la cola de escaneos y baja credenciales + vehículos dentro del recinto.
 * Si no hay red, todo sigue funcionando con la copia local; se reintenta solo.
 */
const Sync = (() => {
  let enCurso = false;
  let temporizador = null;
  const oyentes = new Set();

  const avisar = (estado) => oyentes.forEach((fn) => fn(estado));

  async function ejecutar({ silencioso = true } = {}) {
    if (enCurso) return;
    const token = Sesion.token();
    if (!token) return;
    enCurso = true;
    avisar({ fase: 'sincronizando' });
    try {
      const cola = (await DB.todos('cola')).sort((a, b) => a.ocurrido_en.localeCompare(b.ocurrido_en));
      const cuerpo = {
        dispositivo_uuid: await Ajustes.dispositivoUuid(),
        dispositivo_nombre: await Ajustes.nombreCaseta(),
        desde: (await DB.get('meta', 'cursor')) || null,
        eventos: cola.map((e) => ({
          uuid_evento: e.uuid_evento, qr_hash: e.qr_hash, ocurrido_en: e.ocurrido_en, tipo_local: e.tipo_local,
        })),
      };

      const control = new AbortController();
      const limite = setTimeout(() => control.abort(), 20000);
      let r;
      try {
        r = await fetch(SERVIDOR + '/api/porteria/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
          body: JSON.stringify(cuerpo),
          signal: control.signal,
        });
      } finally {
        clearTimeout(limite);
      }

      if (r.status === 401) {
        avisar({ fase: 'sesion', mensaje: 'Tu sesión expiró: vuelve a iniciar sesión para enviar los registros' });
        return;
      }
      if (!r.ok) throw new Error('El servidor respondió ' + r.status);
      const datos = await r.json();

      // 1. Quitar de la cola lo que el servidor ya guardó
      const procesados = datos.resultados.filter((x) => x.uuid_cola).map((x) => x.uuid_cola);
      await DB.borrarVarios('cola', procesados);

      // 2. Credenciales
      if (datos.completo) await DB.reemplazar('credenciales', datos.credenciales);
      else if (datos.credenciales.length) await DB.ponerVarios('credenciales', datos.credenciales);
      if (Array.isArray(datos.ids_existentes)) {
        // Lo que se borró en el servidor deja de existir también en el teléfono
        const existen = new Set(datos.ids_existentes);
        const locales = await DB.todos('credenciales');
        const sobran = locales.filter((c) => !existen.has(c.id)).map((c) => c.id);
        if (sobran.length) await DB.borrarVarios('credenciales', sobran);
      }

      // 3. Quién está dentro = lo que dice el servidor + lo que aún no se ha podido enviar
      const dentro = new Map(datos.en_recinto.map((e) => [e.credencial_id, e]));
      const pendientes = (await DB.todos('cola')).sort((a, b) => a.ocurrido_en.localeCompare(b.ocurrido_en));
      pendientes.filter((e) => e.permitido && e.credencial_id).forEach((e) => {
        if (e.tipo_local === 'ENTRADA') dentro.set(e.credencial_id, { credencial_id: e.credencial_id, hora_entrada: e.ocurrido_en });
        else dentro.delete(e.credencial_id);
      });
      await DB.reemplazar('recinto', [...dentro.values()]);

      // 4. Cursor y ajustes
      await DB.poner('meta', datos.cursor, 'cursor');
      await DB.poner('meta', datos.config.ventana_antirrebote_seg, 'ventana');
      await DB.poner('meta', Date.now(), 'ultima_sync');
      if ('buzon' in datos.config) await DB.poner('meta', datos.config.buzon, 'buzon');

      const ajustados = datos.resultados.filter((x) => x.conflicto && !x.duplicado);
      avisar({ fase: 'ok', enviados: procesados.length, ajustados, credenciales: datos.credenciales.length });
    } catch (e) {
      avisar({ fase: 'error', mensaje: navigator.onLine ? 'No se pudo conectar con la laptop' : 'Sin conexión' });
      if (!silencioso) throw e;
    } finally {
      enCurso = false;
    }
  }

  let temporizadorBuzon = null;
  function iniciar() {
    clearInterval(temporizador);
    clearInterval(temporizadorBuzon);
    temporizador = setInterval(() => ejecutar(), 20000);
    // Los registros nuevos del buzón se revisan aunque la computadora de la escuela esté apagada
    temporizadorBuzon = setInterval(() => Provisionales.actualizar(), 60000);
    window.addEventListener('online', () => { ejecutar(); Provisionales.actualizar(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) { ejecutar(); Provisionales.actualizar(); } });
    ejecutar().finally(() => Provisionales.actualizar());
  }

  function detener() { clearInterval(temporizador); clearInterval(temporizadorBuzon); }

  return { ejecutar, iniciar, detener, alCambiar: (fn) => oyentes.add(fn) };
})();

/* Registros nuevos (provisionales): alumnos que se registraron en ITSTBRegistro y todavía no
 * llegan a la base de la escuela (la computadora estaba apagada). Se leen del buzón de Google
 * con una clave de sólo lectura que el servidor entrega al sincronizar. Sólo trae la huella
 * del QR, nombre, placas y vehículo: nada de teléfono, correo ni foto. */
const Provisionales = (() => {
  let enCurso = false;

  async function actualizar() {
    const b = await DB.get('meta', 'buzon');
    if (enCurso || !b || !b.url || !b.clave || !navigator.onLine) return;
    enCurso = true;
    try {
      const control = new AbortController();
      const limite = setTimeout(() => control.abort(), 25000);
      let r;
      try {
        r = await fetch(b.url + '?' + new URLSearchParams({ accion: 'provisionales', clave: b.clave }),
          { cache: 'no-store', signal: control.signal });
      } finally {
        clearTimeout(limite);
      }
      const d = await r.json();
      if (d.ok && Array.isArray(d.registros)) {
        await DB.poner('meta', d.registros, 'provisionales');
        await DB.poner('meta', Date.now(), 'provisionales_hora');
      }
    } catch (e) {
      /* sin red: se usa la última lista guardada */
    } finally {
      enCurso = false;
    }
  }

  const lista = async () => (await DB.get('meta', 'provisionales')) || [];

  function comoCredencial(p) {
    return {
      id: 'p:' + p.id, qr_hash: p.qr_hash, folio: p.folio || null, estado: 'ACTIVA', activo: true, provisional: true,
      persona: p.persona, numero_control: p.numero_control || null, tipo_persona: p.tipo_persona || null,
      tipo_vehiculo: p.tipo_vehiculo || null, placas: p.placas || null, marca: p.marca || null,
      modelo: p.modelo || null, color: p.color || null,
    };
  }

  async function porHash(hash) {
    const p = (await lista()).find((x) => x.qr_hash === hash);
    return p ? comoCredencial(p) : null;
  }

  async function porPlacas(norm, normalizar) {
    const p = (await lista()).find((x) => x.placas && normalizar(x.placas) === norm);
    return p ? comoCredencial(p) : null;
  }

  return { actualizar, porHash, porPlacas, contar: async () => (await lista()).length };
})();
