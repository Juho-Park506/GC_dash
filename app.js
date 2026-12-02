(function () {
  'use strict';

  // ---------- 설정 ----------
  const TOTAL = 100;                       // 선발할 대여소 수
  const CLUSTERS = [
    { id: 0, name: '출근 집중형', color: '#2f80ed', desc: '출근 비중 높음' },
    { id: 1, name: '고이용 거점형', color: '#9b51e0', desc: '이용량 압도적' },
    { id: 2, name: '주말·여가형', color: '#27ae60', desc: '주말 비중 높음' },
    { id: 3, name: '퇴근 집중형', color: '#f2a007', desc: '퇴근 비중 높음 · 업무지구' },
  ];
  const DEFAULT_W = [25, 25, 25, 25];
  const SELECT_COLOR = '#e11d48';

  const fmt = (n, d = 0) => Number(n).toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pct = (v) => (v * 100).toFixed(1) + '%';
  const $ = (id) => document.getElementById(id);

  // ---------- 상태 ----------
  const byCluster = CLUSTERS.map((c) => STATIONS.filter((s) => s.c === c.id).sort((a, b) => b.avg - a.avg));
  const sizes = byCluster.map((a) => a.length);
  let weights = DEFAULT_W.slice();         // 화면에서 조정 중인 값
  let appliedWeights = DEFAULT_W.slice();  // 마지막으로 재계산된 값
  let selectedSet = new Set();
  let selected = [];
  const markers = new Map();               // id -> L.circleMarker

  // ---------- 선발 로직 ----------
  // 가중치 비율대로 군집별 할당 수 계산(최대잔여법). 군집 크기를 넘으면 상한 처리 후 나머지를 재배분.
  function allocate(w, size, total) {
    const q = [0, 0, 0, 0];
    let active = [0, 1, 2, 3].filter((i) => w[i] > 0 && size[i] > 0);
    let remaining = total;
    while (remaining > 0 && active.length) {
      const sw = active.reduce((a, i) => a + w[i], 0);
      const ideal = active.map((i) => (remaining * w[i]) / sw);
      const fl = ideal.map(Math.floor);
      let left = remaining - fl.reduce((a, b) => a + b, 0);
      ideal.map((v, k) => [v - fl[k], k]).sort((a, b) => b[0] - a[0]).slice(0, left).forEach(([, k]) => fl[k]++);
      let capped = false;
      active.forEach((i, k) => {
        const room = size[i] - q[i];
        if (fl[k] >= room) { remaining -= room; q[i] = size[i]; capped = true; }
      });
      if (!capped) { active.forEach((i, k) => (q[i] += fl[k])); remaining = 0; break; }
      active = active.filter((i) => q[i] < size[i]);
    }
    return q;
  }

  function select(w) {
    const quota = allocate(w, sizes, TOTAL);
    const picked = [];
    byCluster.forEach((arr, i) => picked.push(...arr.slice(0, quota[i])));
    picked.sort((a, b) => b.avg - a.avg);
    return { picked, quota };
  }

  // ---------- 지도 ----------
  const map = L.map('map', { preferCanvas: true }).setView([37.5565, 126.97], 11);
  // 배경지도: API 키 없이 쓸 수 있는 Esri 타일(파일로 직접 열어도 동작).
  // (CARTO는 키 필요, OpenStreetMap 공식 타일은 Referer 없는 요청을 차단함)
  const esriAttr = 'Tiles &copy; <a href="https://www.esri.com">Esri</a>, HERE, Garmin, OpenStreetMap contributors';
  const base = {
    '일반 지도': L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, attribution: esriAttr }),
    '밝은 회색 (점 구분 쉬움)': L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 16, attribution: esriAttr }),
    '위성': L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 19, attribution: 'Tiles &copy; Esri, Maxar, Earthstar Geographics' }),
  };
  base['일반 지도'].addTo(map);
  L.control.layers(base, null, { position: 'topright', collapsed: true }).addTo(map);

  const colorOf = (c) => CLUSTERS[c].color;
  const tipHtml = (s) =>
    `<b>${s.n}</b><br>${s.gu} · ${CLUSTERS[s.c].name}<br>일평균 ${fmt(s.avg, 1)}건<br>` +
    `출근 ${pct(s.am)} · 퇴근 ${pct(s.pm)} · 주말 ${pct(s.we)}`;

  STATIONS.forEach((s) => {
    const m = L.circleMarker([s.lat, s.lng], baseStyle(s));
    m.bindTooltip(tipHtml(s), { className: 'tip' });
    m.addTo(map);
    markers.set(s.id, m);
  });

  function baseStyle(s) {
    return { radius: 3, color: '#ffffff', weight: 0.5, fillColor: colorOf(s.c), fillOpacity: 0.55 };
  }
  function selectedStyle(s) {
    return { radius: 8, color: SELECT_COLOR, weight: 3.5, fillColor: colorOf(s.c), fillOpacity: 0.95 };
  }

  function paintMap() {
    const showOthers = $('showOthers').checked;
    STATIONS.forEach((s) => {
      const m = markers.get(s.id);
      if (selectedSet.has(s.id)) {
        m.setStyle(selectedStyle(s));
        m.setRadius(8);
        m.bringToFront();
      } else if (showOthers) {
        m.setStyle(baseStyle(s));
        m.setRadius(3);
      } else {
        m.setStyle({ opacity: 0, fillOpacity: 0 });
      }
    });
    selected.forEach((s) => markers.get(s.id).bringToFront());
  }

  // ---------- 슬라이더 ----------
  function normalized(w) {
    const sum = w.reduce((a, b) => a + b, 0);
    return sum > 0 ? w.map((v) => (v / sum) * 100) : [0, 0, 0, 0];
  }

  function buildSliders() {
    const box = $('sliders');
    box.innerHTML = '';
    CLUSTERS.forEach((c, i) => {
      const div = document.createElement('div');
      div.className = 'slider-item';
      div.innerHTML =
        `<div class="slider-label"><span class="dot" style="background:${c.color}"></span>${c.name}` +
        `<span class="pct" id="pct${i}">25%</span></div>` +
        `<input type="range" id="rng${i}" min="0" max="100" step="1" value="${weights[i]}" aria-label="${c.name} 비중">` +
        `<div class="slider-sub">${c.desc} · 대여소 ${fmt(sizes[i])}곳 · 할당 <span id="qt${i}">-</span>곳</div>`;
      box.appendChild(div);
      div.querySelector('input').addEventListener('input', (e) => {
        weights[i] = Number(e.target.value);
        refreshSliderLabels();
      });
    });
    refreshSliderLabels();
  }

  function refreshSliderLabels() {
    const n = normalized(weights);
    n.forEach((v, i) => ($('pct' + i).textContent = v.toFixed(0) + '%'));
    $('sumInput').textContent = weights.reduce((a, b) => a + b, 0);
    const preview = allocate(weights, sizes, TOTAL);
    preview.forEach((q, i) => ($('qt' + i).textContent = q));
    const dirty = weights.some((w, i) => w !== appliedWeights[i]);
    $('recalc').classList.toggle('dirty', dirty);
  }

  // ---------- 요약 ----------
  function renderCards(quota) {
    const cards = $('cards');
    const totalAvg = selected.reduce((a, s) => a + s.avg, 0);
    let html = `<div class="card total"><div class="name">선발 대여소 합계</div><div class="val">${selected.length}곳</div>` +
      `<div class="sub">일평균 합계 ${fmt(totalAvg, 0)}건</div></div>`;
    CLUSTERS.forEach((c, i) => {
      const items = selected.filter((s) => s.c === c.id);
      const avg = items.length ? items.reduce((a, s) => a + s.avg, 0) / items.length : 0;
      html += `<div class="card" style="border-left-color:${c.color}"><div class="name">${c.name}</div>` +
        `<div class="val">${items.length}곳</div>` +
        `<div class="sub">${items.length ? '선발 평균 ' + fmt(avg, 1) + '건/일' : '선발 없음'}</div></div>`;
    });
    cards.innerHTML = html;
  }

  function renderGuOptions() {
    const sel = $('guSelect');
    const prev = sel.value;
    const counts = {};
    selected.forEach((s) => (counts[s.gu] = (counts[s.gu] || 0) + 1));
    const gus = Object.keys(counts).sort((a, b) => a.localeCompare(b, 'ko'));
    sel.innerHTML = `<option value="">전체 (${selected.length})</option>` +
      gus.map((g) => `<option value="${g}">${g} (${counts[g]})</option>`).join('');
    sel.value = counts[prev] ? prev : '';
  }

  function renderTable() {
    const gu = $('guSelect').value;
    const rows = selected.map((s, i) => ({ s, rank: i + 1 })).filter((r) => !gu || r.s.gu === gu);
    $('rowCount').textContent = `${rows.length}곳 표시`;
    $('table').querySelector('tbody').innerHTML = rows.map(({ s, rank }) =>
      `<tr data-id="${s.id}"><td>${rank}</td><td>${s.n}</td><td>${s.gu}</td>` +
      `<td><span class="tag"><span class="dot" style="background:${colorOf(s.c)}"></span>${CLUSTERS[s.c].name}</span></td>` +
      `<td class="num">${fmt(s.avg, 1)}</td><td class="num">${fmt(s.tot)}</td>` +
      `<td class="num">${pct(s.am)}</td><td class="num">${pct(s.pm)}</td><td class="num">${pct(s.we)}</td></tr>`
    ).join('');
  }

  // ---------- 자치구별 요약 (상단 표) ----------
  const guAll = {};
  STATIONS.forEach((s) => {
    const g = (guAll[s.gu] = guAll[s.gu] || { total: 0, sumAll: 0 });
    g.total++;
    g.sumAll += s.avg;
  });
  let guSort = { key: 'sel', asc: false };

  function renderGuSummary() {
    const sel = {};
    selected.forEach((s) => {
      const g = (sel[s.gu] = sel[s.gu] || { n: 0, sum: 0 });
      g.n++;
      g.sum += s.avg;
    });
    const rows = Object.keys(guAll).map((gu) => {
      const a = guAll[gu];
      const n = (sel[gu] || { n: 0 }).n;
      return {
        gu, total: a.total, sel: n, ratio: n / TOTAL,
        avgAll: a.sumAll / a.total,
        avgSel: n ? sel[gu].sum / n : null,
      };
    });
    const k = guSort.key;
    rows.sort((x, y) => {
      if (k === 'gu') return guSort.asc ? x.gu.localeCompare(y.gu, 'ko') : y.gu.localeCompare(x.gu, 'ko');
      const xv = x[k] === null ? -1 : x[k], yv = y[k] === null ? -1 : y[k];
      return (guSort.asc ? xv - yv : yv - xv) || y.sel - x.sel || y.total - x.total;
    });
    const maxSel = Math.max(1, ...rows.map((r) => r.sel));
    $('guTable').querySelector('tbody').innerHTML = rows.map((r) =>
      `<tr class="${r.sel ? 'has-sel' : ''}"><td>${r.gu}</td><td class="num">${fmt(r.total)}</td>` +
      `<td class="num"><span class="bar" style="width:${Math.round((r.sel / maxSel) * 40)}px"></span>${r.sel}</td>` +
      `<td class="num">${r.sel ? (r.ratio * 100).toFixed(0) + '%' : '-'}</td>` +
      `<td class="num">${fmt(r.avgAll, 1)}</td><td class="num">${r.avgSel === null ? '-' : fmt(r.avgSel, 1)}</td></tr>`
    ).join('');
    const totAll = STATIONS.reduce((a, s) => a + s.avg, 0) / STATIONS.length;
    const totSel = selected.length ? selected.reduce((a, s) => a + s.avg, 0) / selected.length : null;
    $('guTable').querySelector('tfoot').innerHTML =
      `<tr><td>합계/평균</td><td class="num">${fmt(STATIONS.length)}</td><td class="num">${selected.length}</td>` +
      `<td class="num">${selected.length ? '100%' : '-'}</td><td class="num">${fmt(totAll, 1)}</td>` +
      `<td class="num">${totSel === null ? '-' : fmt(totSel, 1)}</td></tr>`;
    $('guTable').querySelectorAll('thead th').forEach((th) => {
      const on = th.dataset.key === guSort.key;
      th.classList.toggle('sorted', on);
      th.classList.toggle('asc', on && guSort.asc);
    });
  }

  function renderLegend() {
    $('legend').innerHTML =
      CLUSTERS.map((c) => `<div class="legend-item"><span class="dot" style="background:${c.color}"></span>${c.name}</div>`).join('') +
      `<div class="legend-item"><span class="legend-ring"></span>선발된 100개 대여소 (빨간 굵은 외곽선)</div>`;
  }

  // ---------- 재계산 ----------
  function recalc() {
    const warn = $('warn');
    warn.hidden = true;
    if (weights.every((w) => w === 0)) {
      warn.textContent = '모든 비중이 0입니다. 하나 이상의 군집 비중을 올려 주세요.';
      warn.hidden = false;
      return;
    }
    const { picked, quota } = select(weights);
    const want = allocate(normalized(weights).map((v) => v), [1e9, 1e9, 1e9, 1e9], TOTAL);
    if (want.some((q, i) => q !== quota[i])) {
      warn.textContent = '일부 군집은 대여소 수가 부족해 요청한 할당 수보다 적게 선발되었고, 나머지는 다른 군집에 재배분했습니다.';
      warn.hidden = false;
    }
    appliedWeights = weights.slice();
    selected = picked;
    selectedSet = new Set(picked.map((s) => s.id));
    paintMap();
    renderCards(quota);
    renderGuOptions();
    renderTable();
    renderGuSummary();
    refreshSliderLabels();
  }

  // ---------- 이벤트 ----------
  $('recalc').addEventListener('click', recalc);
  $('reset').addEventListener('click', () => {
    weights = DEFAULT_W.slice();
    buildSliders();
    recalc();
  });
  $('showOthers').addEventListener('change', paintMap);
  $('guSelect').addEventListener('change', renderTable);
  $('guTable').querySelector('thead').addEventListener('click', (e) => {
    const th = e.target.closest('th');
    if (!th) return;
    const key = th.dataset.key;
    guSort = { key, asc: guSort.key === key ? !guSort.asc : key === 'gu' };
    renderGuSummary();
  });
  $('table').querySelector('tbody').addEventListener('click', (e) => {
    const tr = e.target.closest('tr');
    if (!tr) return;
    const m = markers.get(Number(tr.dataset.id));
    if (!m) return;
    map.flyTo(m.getLatLng(), 15, { duration: 0.8 });
    m.openTooltip();
    $('map').scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---------- 시작 ----------
  renderLegend();
  buildSliders();
  recalc();
  const initial = L.featureGroup(selected.map((s) => markers.get(s.id)));
  map.fitBounds(initial.getBounds().pad(0.08));
})();
