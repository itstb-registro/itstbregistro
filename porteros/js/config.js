/* Configuración de la app de Portería.
 * Si cambias algo aquí, sube también el número de VERSION en sw.js para que los teléfonos se actualicen. */
window.PORTERIA_CONFIG = {
  // Servidor de la escuela (Tailscale Funnel): inicio de sesión y sincronización
  SERVIDOR_URL: 'https://desktop-53jqo7c.tail6a1e9e.ts.net',
};
// Abierta desde la computadora de la escuela (/porteros/) usa su mismo servidor; desde GitHub, el de arriba
const SERVIDOR = location.pathname.startsWith('/porteros')
  ? '' : String(window.PORTERIA_CONFIG.SERVIDOR_URL || '').replace(/\/+$/, '');
