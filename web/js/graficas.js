/* AquaMonitor · graficas.js
   Gráficas técnicas en SVG, sin bibliotecas externas (funcionan sin internet).
   - barras(contenedor, opciones): barras agrupadas por categoría (p. ej. entrada vs salida por prueba).
   - lineas(contenedor, opciones): series en el tiempo.
   Ambas incluyen línea o banda de referencia, leyenda, etiquetas y tooltip al pasar el cursor. */
window.AM = window.AM || {};

AM.graficas = (function () {
  var NS = 'http://www.w3.org/2000/svg';
  var COLORES = { entrada: '#a8742a', salida: '#007c99', unica: '#007c99' };

  function el(nombre, attrs, padre) {
    var n = document.createElementNS(NS, nombre);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    if (padre) padre.appendChild(n);
    return n;
  }

  function escala(dMin, dMax, rMin, rMax) {
    return function (v) { return dMax === dMin ? (rMin + rMax) / 2 : rMin + (v - dMin) * (rMax - rMin) / (dMax - dMin); };
  }

  function marcasBonitas(min, max, n) {
    var rango = max - min || 1;
    var paso = Math.pow(10, Math.floor(Math.log10(rango / n)));
    [1, 2, 2.5, 5, 10].some(function (m) { if (rango / (paso * m) <= n) { paso = paso * m; return true; } return false; });
    var ini = Math.floor(min / paso) * paso, fin = Math.ceil(max / paso) * paso, r = [];
    for (var v = ini; v <= fin + paso / 2; v += paso) r.push(Math.round(v * 1e6) / 1e6);
    return r;
  }

  function fmt(v, dec) { return (v === null || v === undefined) ? '—' : Number(v).toFixed(dec == null ? 2 : dec); }

  function preparar(contenedor, alto) {
    contenedor.innerHTML = '';
    contenedor.classList.add('grafica');
    var ancho = Math.max(300, contenedor.clientWidth || 600);
    var svg = el('svg', { viewBox: '0 0 ' + ancho + ' ' + alto, width: '100%', height: alto, role: 'img' }, contenedor);
    var tip = document.createElement('div');
    tip.className = 'grafica-tooltip';
    contenedor.appendChild(tip);
    return { svg: svg, ancho: ancho, tip: tip };
  }

  function mostrarTip(ctx, evento, html) {
    var r = ctx.svg.getBoundingClientRect();
    ctx.tip.innerHTML = html;
    ctx.tip.style.display = 'block';
    var x = evento.clientX - r.left + 12, y = evento.clientY - r.top - 10;
    if (x + ctx.tip.offsetWidth > r.width) x = x - ctx.tip.offsetWidth - 24;
    ctx.tip.style.left = x + 'px';
    ctx.tip.style.top = Math.max(0, y) + 'px';
  }
  function ocultarTip(ctx) { ctx.tip.style.display = 'none'; }

  function leyenda(contenedor, series, o) {
    var refs = [];
    if (o && o.referencia) refs.push('<i class="ley-ref"></i>' + o.referencia.etiqueta);
    if (o && o.banda) refs.push('<i class="ley-banda"></i>' + o.banda.etiqueta);
    if (series.length < 2 && !refs.length) return;
    var l = document.createElement('div');
    l.className = 'grafica-leyenda';
    if (series.length >= 2) series.forEach(function (s) {
      var i = document.createElement('span');
      i.innerHTML = '<i style="background:' + s.color + '"></i>' + s.nombre;
      l.appendChild(i);
    });
    refs.forEach(function (r) { var i = document.createElement('span'); i.innerHTML = r; l.appendChild(i); });
    contenedor.insertBefore(l, contenedor.firstChild);
  }

  function sinDatos(contenedor, mensaje) {
    contenedor.innerHTML = '<div class="grafica-vacia">' + (mensaje || 'Sin datos suficientes para graficar.') + '</div>';
  }

  /* opciones: { categorias:[..], series:[{nombre, color, valores:[..]}], unidad, decimales,
                 referencia:{valor, etiqueta}, banda:{min, max, etiqueta}, minY, maxY, alto } */
  function barras(contenedor, o) {
    var hay = o.series.some(function (s) { return s.valores.some(function (v) { return typeof v === 'number'; }); });
    if (!o.categorias.length || !hay) return sinDatos(contenedor, o.vacio);
    var alto = o.alto || 260;
    var ctx = preparar(contenedor, alto);
    var m = { izq: 52, der: 16, sup: 24, inf: 46 };
    var valores = [];
    o.series.forEach(function (s) { s.valores.forEach(function (v) { if (typeof v === 'number') valores.push(v); }); });
    if (o.referencia) valores.push(o.referencia.valor);
    if (o.banda) { valores.push(o.banda.min, o.banda.max); }
    var yMin = o.minY != null ? o.minY : Math.min(0, Math.min.apply(null, valores));
    var yMax = o.maxY != null ? o.maxY : Math.max.apply(null, valores) * 1.1;
    var ticks = o.ticks || marcasBonitas(yMin, yMax, 5);
    yMin = ticks[0]; yMax = ticks[ticks.length - 1];
    var y = escala(yMin, yMax, alto - m.inf, m.sup);
    var x0 = m.izq, ancho = ctx.ancho - m.izq - m.der;
    var g = el('g', {}, ctx.svg);

    if (o.banda) {
      el('rect', { x: x0, width: ancho, y: y(o.banda.max), height: Math.max(0, y(o.banda.min) - y(o.banda.max)), class: 'g-banda' }, g);
    }
    ticks.forEach(function (t) {
      el('line', { x1: x0, x2: x0 + ancho, y1: y(t), y2: y(t), class: 'g-rejilla' }, g);
      el('text', { x: x0 - 6, y: y(t) + 4, class: 'g-eje', 'text-anchor': 'end' }, g).textContent = fmt(t, t % 1 ? 1 : 0);
    });
    if (o.unidad) el('text', { x: x0 - 6, y: 10, class: 'g-eje', 'text-anchor': 'end' }, g).textContent = o.unidad;

    var nC = o.categorias.length, nS = o.series.length;
    var anchoGrupo = ancho / nC;
    var anchoBarra = Math.min(28, (anchoGrupo * 0.7 - (nS - 1) * 2) / nS);
    o.categorias.forEach(function (cat, i) {
      var cx = x0 + anchoGrupo * i + anchoGrupo / 2;
      var inicio = cx - (nS * anchoBarra + (nS - 1) * 2) / 2;
      o.series.forEach(function (s, j) {
        var v = s.valores[i];
        if (typeof v !== 'number') return;
        var bx = inicio + j * (anchoBarra + 2);
        var yb = y(Math.max(v, yMin)), y0 = y(Math.max(0, yMin));
        var h = Math.max(1, Math.abs(y0 - yb));
        el('path', { d: barraRedondeada(bx, Math.min(yb, y0), anchoBarra, h, v >= 0), fill: s.color, class: 'g-barra' }, g);
        var zona = el('rect', { x: bx - 2, y: m.sup, width: anchoBarra + 4, height: alto - m.inf - m.sup, fill: 'transparent' }, g);
        zona.addEventListener('mousemove', function (e) { mostrarTip(ctx, e, '<b>' + cat + '</b><br>' + s.nombre + ': ' + fmt(v, o.decimales) + ' ' + (o.unidad || '')); });
        zona.addEventListener('mouseleave', function () { ocultarTip(ctx); });
      });
      var etiqueta = el('text', { x: cx, y: alto - m.inf + 16, class: 'g-eje', 'text-anchor': 'middle' }, g);
      etiqueta.textContent = cat.length * 6.4 > anchoGrupo - 4 ? '…' + cat.slice(-5) : cat;
      el('title', {}, etiqueta).textContent = cat;
    });
    el('line', { x1: x0, x2: x0 + ancho, y1: y(Math.max(0, yMin)), y2: y(Math.max(0, yMin)), class: 'g-base' }, g);

    if (o.referencia) {
      el('line', { x1: x0, x2: x0 + ancho, y1: y(o.referencia.valor), y2: y(o.referencia.valor), class: 'g-ref' }, g);
    }
    leyenda(contenedor, o.series, o);
  }

  function barraRedondeada(x, y, w, h, arriba) {
    var r = Math.min(4, w / 2, h);
    if (arriba) return 'M' + x + ',' + (y + h) + 'V' + (y + r) + 'Q' + x + ',' + y + ' ' + (x + r) + ',' + y + 'H' + (x + w - r) + 'Q' + (x + w) + ',' + y + ' ' + (x + w) + ',' + (y + r) + 'V' + (y + h) + 'Z';
    return 'M' + x + ',' + y + 'H' + (x + w) + 'V' + (y + h - r) + 'Q' + (x + w) + ',' + (y + h) + ' ' + (x + w - r) + ',' + (y + h) + 'H' + (x + r) + 'Q' + x + ',' + (y + h) + ' ' + x + ',' + (y + h - r) + 'Z';
  }

  /* opciones: { series:[{nombre, color, puntos:[{x:ms, y:num}]}], unidad, decimales,
                 referencia, banda, alto, formatoX:function(ms) } */
  function lineas(contenedor, o) {
    var puntos = [];
    o.series.forEach(function (s) { s.puntos.forEach(function (p) { if (typeof p.y === 'number') puntos.push(p); }); });
    if (puntos.length < 2) return sinDatos(contenedor, o.vacio);
    var alto = o.alto || 240;
    var ctx = preparar(contenedor, alto);
    var m = { izq: 52, der: 16, sup: 24, inf: 34 };
    var xs = puntos.map(function (p) { return p.x; }), ys = puntos.map(function (p) { return p.y; });
    if (o.referencia) ys.push(o.referencia.valor);
    if (o.banda) ys.push(o.banda.min, o.banda.max);
    var ticks = marcasBonitas(o.minY != null ? o.minY : Math.min.apply(null, ys), o.maxY != null ? o.maxY : Math.max.apply(null, ys), 5);
    var yMin = ticks[0], yMax = ticks[ticks.length - 1];
    var xMin = Math.min.apply(null, xs), xMax = Math.max.apply(null, xs);
    var x0 = m.izq, ancho = ctx.ancho - m.izq - m.der;
    var x = escala(xMin, xMax, x0, x0 + ancho), y = escala(yMin, yMax, alto - m.inf, m.sup);
    var fx = o.formatoX || function (ms) { var d = new Date(ms); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0'); };
    var g = el('g', {}, ctx.svg);

    if (o.banda) {
      el('rect', { x: x0, width: ancho, y: y(o.banda.max), height: Math.max(0, y(o.banda.min) - y(o.banda.max)), class: 'g-banda' }, g);
    }
    ticks.forEach(function (t) {
      el('line', { x1: x0, x2: x0 + ancho, y1: y(t), y2: y(t), class: 'g-rejilla' }, g);
      el('text', { x: x0 - 6, y: y(t) + 4, class: 'g-eje', 'text-anchor': 'end' }, g).textContent = fmt(t, t % 1 ? 1 : 0);
    });
    if (o.unidad) el('text', { x: x0 - 6, y: 10, class: 'g-eje', 'text-anchor': 'end' }, g).textContent = o.unidad;
    [xMin, (xMin + xMax) / 2, xMax].forEach(function (t, i) {
      el('text', { x: x(t), y: alto - 10, class: 'g-eje', 'text-anchor': ['start', 'middle', 'end'][i] }, g).textContent = fx(t);
    });
    if (o.referencia) {
      el('line', { x1: x0, x2: x0 + ancho, y1: y(o.referencia.valor), y2: y(o.referencia.valor), class: 'g-ref' }, g);
    }

    o.series.forEach(function (s) {
      var pts = s.puntos.filter(function (p) { return typeof p.y === 'number'; });
      if (!pts.length) return;
      el('path', { d: pts.map(function (p, i) { return (i ? 'L' : 'M') + x(p.x).toFixed(1) + ',' + y(p.y).toFixed(1); }).join(''), class: 'g-linea', stroke: s.color }, g);
      if (pts.length <= 40) pts.forEach(function (p) { el('circle', { cx: x(p.x), cy: y(p.y), r: 4, fill: s.color, class: 'g-punto' }, g); });
    });

    // Cursor vertical y tooltip
    var guia = el('line', { y1: m.sup, y2: alto - m.inf, class: 'g-guia', visibility: 'hidden' }, g);
    var zona = el('rect', { x: x0, y: m.sup, width: ancho, height: alto - m.inf - m.sup, fill: 'transparent' }, g);
    zona.addEventListener('mousemove', function (e) {
      var r = ctx.svg.getBoundingClientRect();
      var px = (e.clientX - r.left) * ctx.ancho / r.width;
      var cercano = null;
      puntos.forEach(function (p) { if (!cercano || Math.abs(x(p.x) - px) < Math.abs(x(cercano.x) - px)) cercano = p; });
      guia.setAttribute('x1', x(cercano.x)); guia.setAttribute('x2', x(cercano.x)); guia.setAttribute('visibility', 'visible');
      var html = '<b>' + (cercano.etiqueta || fx(cercano.x)) + '</b>';
      o.series.forEach(function (s) {
        var p = s.puntos.filter(function (q) { return q.x === cercano.x; })[0];
        if (p && typeof p.y === 'number') html += '<br>' + s.nombre + ': ' + fmt(p.y, o.decimales) + ' ' + (o.unidad || '');
      });
      mostrarTip(ctx, e, html);
    });
    zona.addEventListener('mouseleave', function () { ocultarTip(ctx); guia.setAttribute('visibility', 'hidden'); });
    leyenda(contenedor, o.series, o);
  }

  return { COLORES: COLORES, barras: barras, lineas: lineas, sinDatos: sinDatos };
})();
