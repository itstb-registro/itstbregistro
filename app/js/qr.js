/* Generador de códigos QR (modo byte, corrección M) sin librerías ni internet.
 * Basado en la norma ISO/IEC 18004. Uso: QR.svg('texto') -> '<svg ...>' */
'use strict';

const QR = (() => {
  // Corrección de errores nivel M, versiones 1..40 (índice = versión)
  const ECC_POR_BLOQUE = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26,
    26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const BLOQUES = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21,
    23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];
  const BITS_FORMATO_M = 0;

  function modulosDatos(ver) {
    let r = (16 * ver + 128) * ver + 64;
    if (ver >= 2) {
      const n = Math.floor(ver / 7) + 2;
      r -= (25 * n - 10) * n - 55;
      if (ver >= 7) r -= 36;
    }
    return r;
  }
  const palabrasDatos = (ver) => Math.floor(modulosDatos(ver) / 8) - ECC_POR_BLOQUE[ver] * BLOQUES[ver];

  // ---- Reed-Solomon sobre GF(256), polinomio 0x11D ----
  function mult(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11d);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xff;
  }
  function divisor(grado) {
    const r = new Array(grado).fill(0);
    r[grado - 1] = 1;
    let raiz = 1;
    for (let i = 0; i < grado; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = mult(r[j], raiz);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      raiz = mult(raiz, 0x02);
    }
    return r;
  }
  function residuo(datos, div) {
    const r = new Array(div.length).fill(0);
    for (const b of datos) {
      const f = b ^ r.shift();
      r.push(0);
      for (let i = 0; i < div.length; i++) r[i] ^= mult(div[i], f);
    }
    return r;
  }

  function codificar(texto) {
    const bytes = Array.from(new TextEncoder().encode(texto));
    // Versión más pequeña donde cabe
    let ver = 1;
    for (; ver <= 40; ver++) {
      const bitsCuenta = ver <= 9 ? 8 : 16;
      if (4 + bitsCuenta + bytes.length * 8 <= palabrasDatos(ver) * 8) break;
    }
    if (ver > 40) throw new Error('Texto demasiado largo para un QR');

    // Flujo de bits: modo byte (0100) + longitud + datos + terminador + relleno
    const bits = [];
    const poner = (valor, n) => { for (let i = n - 1; i >= 0; i--) bits.push((valor >>> i) & 1); };
    poner(0b0100, 4);
    poner(bytes.length, ver <= 9 ? 8 : 16);
    bytes.forEach((b) => poner(b, 8));
    const capacidad = palabrasDatos(ver) * 8;
    poner(0, Math.min(4, capacidad - bits.length));
    poner(0, (8 - (bits.length % 8)) % 8);
    for (let relleno = 0xec; bits.length < capacidad; relleno ^= 0xec ^ 0x11) poner(relleno, 8);
    const datos = [];
    for (let i = 0; i < bits.length; i += 8) datos.push(parseInt(bits.slice(i, i + 8).join(''), 2));

    // Bloques con corrección de errores, intercalados
    const nBloques = BLOQUES[ver];
    const largoEcc = ECC_POR_BLOQUE[ver];
    const totales = Math.floor(modulosDatos(ver) / 8);
    const cortos = nBloques - (totales % nBloques);
    const largoCorto = Math.floor(totales / nBloques);
    const div = divisor(largoEcc);
    const bloques = [];
    for (let i = 0, k = 0; i < nBloques; i++) {
      const dat = datos.slice(k, k + largoCorto - largoEcc + (i < cortos ? 0 : 1));
      k += dat.length;
      const ecc = residuo(dat, div);
      if (i < cortos) dat.push(0);
      bloques.push(dat.concat(ecc));
    }
    const final = [];
    for (let i = 0; i < bloques[0].length; i++) {
      bloques.forEach((b, j) => {
        if (i !== largoCorto - largoEcc || j >= cortos) final.push(b[i]);
      });
    }
    return { ver, palabras: final };
  }

  function matriz(texto) {
    const { ver, palabras } = codificar(texto);
    const n = ver * 4 + 17;
    const m = Array.from({ length: n }, () => new Array(n).fill(false));
    const fija = Array.from({ length: n }, () => new Array(n).fill(false));
    const set = (x, y, v) => { m[y][x] = v; fija[y][x] = true; };

    // Patrones de sincronía, de posición y de alineación
    for (let i = 0; i < n; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
    [[3, 3], [n - 4, 3], [3, n - 4]].forEach(([cx, cy]) => {
      for (let dy = -4; dy <= 4; dy++) {
        for (let dx = -4; dx <= 4; dx++) {
          const d = Math.max(Math.abs(dx), Math.abs(dy));
          const x = cx + dx;
          const y = cy + dy;
          if (x >= 0 && x < n && y >= 0 && y < n) set(x, y, d !== 2 && d !== 4);
        }
      }
    });
    const pos = [];
    if (ver > 1) {
      const num = Math.floor(ver / 7) + 2;
      const paso = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (num * 2 - 2)) * 2;
      pos.push(6);
      for (let p = n - 7; pos.length < num; p -= paso) pos.splice(1, 0, p);
    }
    pos.forEach((px, i) => pos.forEach((py, j) => {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) set(px + dx, py + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }));

    const formato = (mascara) => {
      const d = (BITS_FORMATO_M << 3) | mascara;
      let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412;
      const bit = (i) => ((b >>> i) & 1) === 1;
      for (let i = 0; i <= 5; i++) set(8, i, bit(i));
      set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
      for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
      for (let i = 0; i < 8; i++) set(n - 1 - i, 8, bit(i));
      for (let i = 8; i < 15; i++) set(8, n - 15 + i, bit(i));
      set(8, n - 8, true);
    };
    formato(0); // reserva las zonas de formato

    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1f25);
      const b = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const v = ((b >>> i) & 1) === 1;
        const a = n - 11 + (i % 3);
        const c = Math.floor(i / 3);
        set(a, c, v); set(c, a, v);
      }
    }

    // Datos en zigzag
    let i = 0;
    for (let der = n - 1; der >= 1; der -= 2) {
      if (der === 6) der = 5;
      for (let vert = 0; vert < n; vert++) {
        for (let j = 0; j < 2; j++) {
          const x = der - j;
          const arriba = ((der + 1) & 2) === 0;
          const y = arriba ? n - 1 - vert : vert;
          if (!fija[y][x] && i < palabras.length * 8) {
            m[y][x] = ((palabras[i >>> 3] >>> (7 - (i & 7))) & 1) === 1;
            i++;
          }
        }
      }
    }

    // Máscara con menor penalización
    const MASCARAS = [
      (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
      (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
    ];
    const aplicar = (k) => {
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!fija[y][x] && MASCARAS[k](x, y)) m[y][x] = !m[y][x];
    };
    let mejor = 0;
    let menor = Infinity;
    for (let k = 0; k < 8; k++) {
      aplicar(k); formato(k);
      const p = penalizacion(m, n);
      if (p < menor) { menor = p; mejor = k; }
      aplicar(k); // deshace (XOR)
    }
    aplicar(mejor); formato(mejor);
    return m;
  }

  function penalizacion(m, n) {
    let p = 0;
    const linea = (get) => {
      let pp = 0;
      for (let a = 0; a < n; a++) {
        let corrida = 1;
        for (let b = 1; b <= n; b++) {
          if (b < n && get(a, b) === get(a, b - 1)) { corrida++; continue; }
          if (corrida >= 5) pp += 3 + (corrida - 5);
          corrida = 1;
        }
        for (let b = 0; b + 11 <= n; b++) {
          const s = [];
          for (let k = 0; k < 11; k++) s.push(get(a, b + k) ? 1 : 0);
          const t = s.join('');
          if (t === '10111010000' || t === '00001011101') pp += 40;
        }
      }
      return pp;
    };
    p += linea((a, b) => m[a][b]);
    p += linea((a, b) => m[b][a]);
    let oscuros = 0;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (m[y][x]) oscuros++;
        if (x < n - 1 && y < n - 1 && m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) p += 3;
      }
    }
    const total = n * n;
    p += (Math.ceil(Math.abs(oscuros * 20 - total * 10) / total) - 1) * 10;
    return p;
  }

  function svg(texto, oscuro = '#0b1530', claro = '#ffffff') {
    const m = matriz(texto);
    const n = m.length;
    const borde = 4;
    const lado = n + borde * 2;
    let d = '';
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (!m[y][x]) continue;
        let w = 1;
        while (x + w < n && m[y][x + w]) w++;
        d += `M${x + borde} ${y + borde}h${w}v1h-${w}z`;
        x += w - 1;
      }
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${lado} ${lado}" shape-rendering="crispEdges">`
      + `<rect width="${lado}" height="${lado}" fill="${claro}"/><path fill="${oscuro}" d="${d}"/></svg>`;
  }

  return { matriz, svg };
})();

if (typeof module !== 'undefined') module.exports = QR;
