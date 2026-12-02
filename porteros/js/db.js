/* Almacén local (IndexedDB). Funciona sin internet.
 *  credenciales : copia del padrón (id, qr_hash, estado, persona, vehículo…)
 *  recinto      : credenciales que están dentro ahora (credencial_id)
 *  cola         : escaneos pendientes de enviar a la laptop (uuid_evento)
 *  meta         : cursor de sincronización, ajustes, último marcaje…
 */
const DB = (() => {
  let conexion = null;

  function abrir() {
    if (!conexion) {
      conexion = new Promise((resolver, rechazar) => {
        const r = indexedDB.open('porteria', 1);
        r.onupgradeneeded = () => {
          const d = r.result;
          const c = d.createObjectStore('credenciales', { keyPath: 'id' });
          c.createIndex('qr_hash', 'qr_hash', { unique: false });
          d.createObjectStore('recinto', { keyPath: 'credencial_id' });
          d.createObjectStore('cola', { keyPath: 'uuid_evento' });
          d.createObjectStore('meta');
        };
        r.onsuccess = () => resolver(r.result);
        r.onerror = () => rechazar(r.error);
      });
    }
    return conexion;
  }

  const pedir = (req) => new Promise((ok, mal) => { req.onsuccess = () => ok(req.result); req.onerror = () => mal(req.error); });
  const terminar = (tx) => new Promise((ok, mal) => { tx.oncomplete = () => ok(); tx.onerror = () => mal(tx.error); tx.onabort = () => mal(tx.error); });

  async function almacen(nombre, modo = 'readonly') {
    const d = await abrir();
    const tx = d.transaction(nombre, modo);
    return { tx, st: tx.objectStore(nombre) };
  }

  return {
    async get(nombre, clave) { const { st } = await almacen(nombre); return pedir(st.get(clave)); },
    async todos(nombre) { const { st } = await almacen(nombre); return pedir(st.getAll()); },
    async contar(nombre) { const { st } = await almacen(nombre); return pedir(st.count()); },
    async porIndice(nombre, indice, valor) { const { st } = await almacen(nombre); return pedir(st.index(indice).get(valor)); },

    async poner(nombre, valor, clave) {
      const { tx, st } = await almacen(nombre, 'readwrite');
      clave === undefined ? st.put(valor) : st.put(valor, clave);
      return terminar(tx);
    },
    async ponerVarios(nombre, valores) {
      const { tx, st } = await almacen(nombre, 'readwrite');
      valores.forEach((v) => st.put(v));
      return terminar(tx);
    },
    async reemplazar(nombre, valores) {
      const { tx, st } = await almacen(nombre, 'readwrite');
      st.clear();
      valores.forEach((v) => st.put(v));
      return terminar(tx);
    },
    async borrar(nombre, clave) {
      const { tx, st } = await almacen(nombre, 'readwrite');
      st.delete(clave);
      return terminar(tx);
    },
    async borrarVarios(nombre, claves) {
      const { tx, st } = await almacen(nombre, 'readwrite');
      claves.forEach((c) => st.delete(c));
      return terminar(tx);
    },
    async vaciarTodo() {
      const d = await abrir();
      const tx = d.transaction(['credenciales', 'recinto', 'meta'], 'readwrite');
      ['credenciales', 'recinto', 'meta'].forEach((n) => tx.objectStore(n).clear());
      return terminar(tx);
    },
  };
})();
