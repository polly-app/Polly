// The space kit's script, run in every space before its page: `Polly.state` (what the user types,
// ticks or picks, saved through the parent) and `data-chart` charts drawn as SVG. The page runs in
// a sandboxed frame with no network; the only way out is one message shape to the parent window.
(function () {
  "use strict";
  var LIMIT = 64000;
  var saved = window.__pollyState && typeof window.__pollyState === "object" ? window.__pollyState : {};
  var copy = function (v) {
    return v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  };
  var send = function () {
    var json;
    try {
      json = JSON.stringify(saved);
    } catch (e) {
      console.warn("Polly.state: only plain data can be saved", e);
      return;
    }
    if (json.length > LIMIT) {
      console.warn("Polly.state: more than " + LIMIT + " characters; not saved");
      return;
    }
    window.parent.postMessage({ type: "polly.space.state", state: JSON.parse(json) }, "*");
  };
  var state = {
    get: function (key) {
      return copy(saved[key]);
    },
    set: function (key, value) {
      if (typeof key !== "string" || !key) return;
      if (value === undefined) delete saved[key];
      else saved[key] = copy(value);
      send();
    },
    all: function () {
      return copy(saved);
    },
  };

  // --- Charts --------------------------------------------------------------------------------

  var NS = "http://www.w3.org/2000/svg";
  var COLOURS = ["var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--c5)", "var(--c6)"];
  var el = function (name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    for (var k in attrs) node.setAttribute(k, String(attrs[k]));
    if (parent) parent.appendChild(node);
    return node;
  };
  var text = function (parent, x, y, value, anchor) {
    var t = el("text", { x: x, y: y, "text-anchor": anchor || "middle" }, parent);
    t.textContent = value;
    return t;
  };
  var nice = function (max) {
    if (!(max > 0)) return 1;
    var step = Math.pow(10, Math.floor(Math.log10(max)));
    var n = max / step;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * step;
  };
  var short = function (v) {
    var a = Math.abs(v);
    if (a >= 1e6) return +(v / 1e6).toFixed(1) + "M";
    if (a >= 1e3) return +(v / 1e3).toFixed(1) + "k";
    return String(+v.toFixed(2));
  };
  var legend = function (host, names) {
    var box = document.createElement("div");
    box.className = "polly-legend";
    names.forEach(function (name, i) {
      var item = document.createElement("span");
      var sw = document.createElement("i");
      sw.style.background = COLOURS[i % COLOURS.length];
      item.appendChild(sw);
      item.appendChild(document.createTextNode(name));
      box.appendChild(item);
    });
    host.appendChild(box);
  };

  function axes(svg, w, h, pad, top, unit) {
    for (var i = 0; i <= 4; i++) {
      var y = pad.t + (h - pad.t - pad.b) * (1 - i / 4);
      el("line", { x1: pad.l, x2: w - pad.r, y1: y, y2: y, class: "grid-line" }, svg);
      text(svg, pad.l - 6, y + 4, short((top * i) / 4) + (unit || ""), "end");
    }
  }

  function bars(svg, spec, w, h) {
    var pad = { t: 8, r: 4, b: 22, l: 40 };
    var series = spec.series;
    var labels = spec.labels;
    var top = nice(spec.max || Math.max.apply(null, series.flatMap(function (s) { return s.values; }).concat([0])));
    axes(svg, w, h, pad, top, spec.unit);
    var band = (w - pad.l - pad.r) / Math.max(1, labels.length);
    var inner = band * 0.72;
    var bw = inner / series.length;
    labels.forEach(function (label, i) {
      var x0 = pad.l + band * i + (band - inner) / 2;
      series.forEach(function (s, k) {
        var v = Math.max(0, Number(s.values[i]) || 0);
        var bh = ((h - pad.t - pad.b) * v) / top;
        el("rect", { x: x0 + k * bw + 1, y: h - pad.b - bh, width: Math.max(1, bw - 2), height: bh, rx: 3, style: "fill:" + COLOURS[k % COLOURS.length] }, svg);
      });
      text(svg, pad.l + band * i + band / 2, h - 6, label);
    });
  }

  function lines(svg, spec, w, h) {
    var pad = { t: 8, r: 18, b: 22, l: 40 };
    var labels = spec.labels;
    var top = nice(spec.max || Math.max.apply(null, spec.series.flatMap(function (s) { return s.values; }).concat([0])));
    axes(svg, w, h, pad, top, spec.unit);
    var step = (w - pad.l - pad.r) / Math.max(1, labels.length - 1);
    var y = function (v) { return h - pad.b - ((h - pad.t - pad.b) * Math.max(0, Number(v) || 0)) / top; };
    spec.series.forEach(function (s, k) {
      var colour = COLOURS[k % COLOURS.length];
      var points = s.values.map(function (v, i) { return pad.l + step * i + "," + y(v); }).join(" ");
      // A soft wash under each line, so a trend reads as a shape from across a room.
      if (s.values.length > 1) {
        var last = pad.l + step * (s.values.length - 1);
        el("polygon", { points: pad.l + "," + (h - pad.b) + " " + points + " " + last + "," + (h - pad.b), "fill-opacity": spec.series.length > 1 ? 0.06 : 0.1, style: "fill:" + colour }, svg);
      }
      el("polyline", { points: points, fill: "none", "stroke-width": 2.5, "stroke-linejoin": "round", "stroke-linecap": "round", style: "stroke:" + colour }, svg);
      s.values.forEach(function (v, i) {
        el("circle", { cx: pad.l + step * i, cy: y(v), r: 3, style: "fill:" + colour }, svg);
      });
    });
    var every = Math.ceil(labels.length / Math.max(1, Math.floor((w - pad.l) / 56)));
    labels.forEach(function (label, i) {
      if (i % every === 0) text(svg, pad.l + step * i, h - 6, label);
    });
  }

  function donut(svg, spec, w, h) {
    var values = (spec.series[0] ? spec.series[0].values : []).map(function (v) { return Math.max(0, Number(v) || 0); });
    var total = values.reduce(function (a, b) { return a + b; }, 0);
    var r = Math.min(w, h) / 2 - 4;
    var cx = w / 2;
    var cy = h / 2;
    var width = r * 0.34;
    var a0 = -Math.PI / 2;
    values.forEach(function (v, i) {
      if (!total || !v) return;
      var a1 = a0 + (v / total) * Math.PI * 2;
      var mid = r - width / 2;
      var large = a1 - a0 > Math.PI ? 1 : 0;
      var d = v === total
        ? "M " + cx + " " + (cy - mid) + " A " + mid + " " + mid + " 0 1 1 " + (cx - 0.01) + " " + (cy - mid)
        : "M " + (cx + mid * Math.cos(a0)) + " " + (cy + mid * Math.sin(a0)) + " A " + mid + " " + mid + " 0 " + large + " 1 " + (cx + mid * Math.cos(a1)) + " " + (cy + mid * Math.sin(a1));
      el("path", { d: d, fill: "none", "stroke-width": width, style: "stroke:" + COLOURS[i % COLOURS.length] }, svg);
      a0 = a1;
    });
    var t = text(svg, cx, cy + 6, spec.center !== undefined ? String(spec.center) : short(total));
    t.setAttribute("style", "font-size:18px;font-weight:700;fill:var(--ink)");
  }

  /** A chart's box as drawing sees it: its width and, in a board's panel, its height. */
  function sizeKey(host) {
    var tall = host.closest && host.closest(".board .panel") ? host.clientHeight : 0;
    return host.clientWidth + "x" + tall;
  }

  function draw(host) {
    host.__pollyDrawn = sizeKey(host);
    var spec;
    try {
      spec = JSON.parse(host.getAttribute("data-chart") || "{}");
      if (!Array.isArray(spec.labels)) spec.labels = [];
      if (!Array.isArray(spec.series)) spec.series = spec.values ? [{ name: "", values: spec.values }] : [];
      spec.series = spec.series.filter(function (s) { return s && Array.isArray(s.values); });
    } catch (e) {
      host.innerHTML = '<p class="polly-chart-error">This chart could not be read.</p>';
      return;
    }
    var round = spec.type === "donut";
    var full = Math.max(120, host.clientWidth || 320);
    // In a board's panel a chart takes the panel's room (measured before it is drawn into).
    var room = host.closest && host.closest(".board .panel") ? host.clientHeight : 0;
    var legendRoom = round || spec.series.length < 2 ? 0 : 28;
    var h = Number(spec.height) || (room > 100 ? room - legendRoom : round ? 180 : 200);
    // A donut is a square, its legend beside it with the values.
    var w = round ? Math.min(full, h) : full;
    host.textContent = "";
    host.classList.add("polly-chart");
    host.setAttribute("data-type", round ? "donut" : spec.type === "line" ? "line" : "bar");
    var svg = el("svg", { width: w, height: h, viewBox: "0 0 " + w + " " + h, role: "img", "aria-label": spec.title || "Chart" }, host);
    if (round) donut(svg, spec, w, h);
    else if (spec.type === "line") lines(svg, spec, w, h);
    else bars(svg, spec, w, h);
    if (round) {
      var values = spec.series[0] ? spec.series[0].values : [];
      if (spec.labels.length) legend(host, spec.labels.map(function (label, i) { return values[i] !== undefined ? label + "  " + short(Number(values[i]) || 0) : label; }));
    } else if (spec.series.length > 1) {
      legend(host, spec.series.map(function (s) { return s.name || ""; }));
    }
  }

  var all = function () {
    Array.prototype.forEach.call(document.querySelectorAll("[data-chart]"), draw);
  };

  window.Polly = { state: state, chart: { draw: draw, all: all } };

  document.addEventListener("DOMContentLoaded", function () {
    all();
    // Charts follow their box's width (the tablet's page resizes with the window).
    if (typeof ResizeObserver === "function") {
      var ro = new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          // Drawn again whenever its box differs from the one it was drawn for: a page laid out
          // after the first draw (a frame shown later) gets its chart at the right size.
          if (sizeKey(entry.target) !== entry.target.__pollyDrawn) draw(entry.target);
        });
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-chart]"), function (node) { ro.observe(node); });
    }
  });
})();
