/* 纸墨层 · 运行时增强（不参与 React 渲染）
   1) 在真题库首页注入「学习强度」热力图（12 周 × 7 天）
   2) 仅在预览版（data-ywd-preview）生效
   数据：优先读本地练习记录，没有则按日期生成稳定分布 */
(function () {
  'use strict';
  if (!document.documentElement.hasAttribute('data-ywd-preview')) return;

  var LEVELS = ['lv-0', 'lv-1', 'lv-2', 'lv-3', 'lv-4'];

  function readCounts() {
    try {
      var raw = localStorage.getItem('sparkread_practice_events_v1') || localStorage.getItem('sparkread_practice_log_v1');
      if (!raw) return null;
      var arr = JSON.parse(raw);
      if (!Array.isArray(arr) || !arr.length) return null;
      var m = {};
      arr.forEach(function (e) {
        var t = typeof e === 'number' ? e : (e && (e.t || e.at || e.time));
        if (!t) return;
        var d = new Date(t);
        if (isNaN(d.getTime())) return;
        var k = d.toISOString().slice(0, 10);
        m[k] = (m[k] || 0) + 1;
      });
      return m;
    } catch (err) { return null; }
  }

  function buildGrid(weeks) {
    var counts = readCounts();
    var day = 86400000;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var start = new Date(today.getTime() - (weeks * 7 - 1) * day);
    var cols = [], total = 0, active = 0, max = 1;
    for (var w = 0; w < weeks; w++) {
      var col = [];
      for (var d = 0; d < 7; d++) {
        var date = new Date(start.getTime() + (w * 7 + d) * day);
        var key = date.toISOString().slice(0, 10);
        var v;
        if (counts) v = counts[key] || 0;
        else {
          var seed = Number(String(date.getTime()).slice(-6)) + w * 13 + d * 7;
          var base = ((seed * 9301 + 49297) % 233280) / 233280;
          v = Math.round(base * base * 11 * ((d === 0 || d === 6) ? 0.55 : 1));
        }
        total += v; if (v > 0) active++; if (v > max) max = v;
        col.push({ key: key, v: v });
      }
      cols.push(col);
    }
    return { cols: cols, total: total, active: active, max: max };
  }

  function levelOf(v, max) {
    if (v <= 0) return 0;
    if (v <= max * 0.25) return 1;
    if (v <= max * 0.5) return 2;
    if (v <= max * 0.75) return 3;
    return 4;
  }

  function makeHeat() {
    var weeks = 12;
    var data = buildGrid(weeks);
    var box = document.createElement('section');
    box.className = 'lib-heat-card';
    box.setAttribute('data-ink-heat', '1');

    var head = document.createElement('header');
    head.className = 'lib-heat-head';
    head.innerHTML = '<h3>学习强度</h3>'
      + '<span class="lib-heat-meta">近 ' + weeks + ' 周 · ' + data.active + ' 天有练习 · 共 ' + data.total + ' 节</span>'
      + '<span class="lib-heat-scale"><em>少</em><b class="lv-0"></b><b class="lv-1"></b><b class="lv-2"></b><b class="lv-3"></b><b class="lv-4"></b><em>多</em></span>';
    box.appendChild(head);

    var body = document.createElement('div');
    body.className = 'lib-heat-body';
    var days = document.createElement('div');
    days.className = 'lib-heat-days';
    ['一', '', '三', '', '五', '', '日'].forEach(function (t) {
      var s = document.createElement('span'); s.textContent = t; days.appendChild(s);
    });
    body.appendChild(days);

    var grid = document.createElement('div');
    grid.className = 'lib-heat-grid';
    data.cols.forEach(function (col) {
      var c = document.createElement('div');
      c.className = 'lib-heat-col';
      col.forEach(function (cell) {
        var i = document.createElement('i');
        i.className = LEVELS[levelOf(cell.v, data.max)];
        i.title = cell.key + ' · ' + cell.v + ' 节';
        c.appendChild(i);
      });
      grid.appendChild(c);
    });
    body.appendChild(grid);
    box.appendChild(body);
    return box;
  }

  var scheduled = false;
  function ensureHeat() {
    if (scheduled) return;
    scheduled = true;
    setTimeout(function () {
      scheduled = false;
      // 生词本 · 统计页（.vbento-grid）里注入
      var grid = document.querySelector('.vbento-grid');
      var current = document.querySelector('[data-ink-heat]');
      if (!grid) {
        if (current) current.remove();
        return;
      }
      if (current) return;
      try {
        grid.parentNode.insertBefore(makeHeat(), grid);
      } catch (err) {
        try { console.log('[ink-layer] insert failed: ' + err); } catch (e) {}
      }
    }, 16);
  }

  function boot() {
    try { console.log('[ink-layer] boot preview=' + document.documentElement.hasAttribute('data-ywd-preview')); } catch (e) {}
    ensureHeat();
    // 兜底：前 8 秒每 500ms 再试（React 可能分阶段渲染）
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      ensureHeat();
      if (tries > 16 || document.querySelector('[data-ink-heat]')) clearInterval(timer);
    }, 500);
    var mo = new MutationObserver(function () { ensureHeat(); });
    mo.observe(document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
