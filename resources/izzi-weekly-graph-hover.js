/* Disney+ reference interaction, scoped to every native Izzi panel on the page.
 * https://alpha60-devops.github.io/alpha60-results-animation/docs/disney_plus.html
 * Labels activate red lines; leave/Escape restores the authored SVG exactly.
 * Also supports keyboard focus and tapping a series. Values never change.
 */
'use strict';

function bindAnnualGraph(figure, panel, groups, highlight, reset, atLabel) {
  const output = figure.querySelector('output');
  const svg = panel.ownerSVGElement;
  const left = Number(panel.dataset.plotLeft);
  const right = Number(panel.dataset.plotRight);
  const lastWeek = Number(figure.dataset.lastWeek);
  const formatCount = new Intl.NumberFormat();
  const series = new Map(groups.map(group => [group.dataset.collectionKey, group]));
  const observations = new Map();
  let showing = '';
  let selectedKey = '';
  let selectedWeek;

  function counts(key) {
    if (!observations.has(key)) {
      const values = series.get(key).dataset.observations.split(' ').map(pair =>
        pair.split(':').map(Number));
      observations.set(key, new Map(values));
    }
    return observations.get(key);
  }

  function inspect(key, week) {
    const group = series.get(key);
    if (key !== showing) {
      if (group) highlight(group);
      else reset();
      showing = key;
    }
    output.hidden = !group;
    if (!group) return;
    const observed = counts(key);
    const label = `Week ${week}`;
    const value = observed.has(week) ?
      `${formatCount.format(observed.get(week))} downloaders` : 'No weekly result';
    const message = `${group.dataset.series} · ${label} · ${value}`;
    if (output.value !== message) output.value = message;
  }

  function choose(key, week) {
    selectedKey = key;
    selectedWeek = key ? (week ?? Array.from(counts(key).keys()).at(-1)) : undefined;
    inspect(key, selectedWeek);
  }

  function pointerWeek(event) {
    const matrix = panel.getScreenCTM();
    if (!matrix) return undefined;
    const {x} = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (x < left || x > right) return undefined;
    return 1 + Math.round((x - left) / (right - left) * (lastWeek - 1));
  }

  function pointedObservation(event) {
    const label = event.target.closest('.series-label') ||
      groups.find(item => atLabel(item, event.clientX, event.clientY))?.querySelector('.series-label');
    const group = (label || event.target).closest('.izzi-line-series');
    // A displaced label can sit over a different week from its measured point.
    const week = label?.querySelector('.label-leader') ? Number(label.dataset.labelWeek) : pointerWeek(event);
    return {key: group?.dataset.collectionKey, week};
  }
  function choosePoint(event) {
    const {key, week} = pointedObservation(event);
    if (key) choose(key, week);
  }

  svg.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return;
    const pointed = pointedObservation(event);
    const key = pointed.key || selectedKey;
    if (key) inspect(key, pointed.week ?? Array.from(counts(key).keys()).at(-1));
    else inspect('');
  });
  svg.addEventListener('pointerleave', () => inspect(selectedKey, selectedWeek));
  svg.addEventListener('pointerup', event => {
    if (event.pointerType === 'touch') choosePoint(event);
  });
  svg.addEventListener('click', event => {
    if (event.pointerType !== 'touch') choosePoint(event);
  });
  panel.addEventListener('focusin', event => {
    const group = event.target.closest('.izzi-line-series');
    if (group) choose(group.dataset.collectionKey);
  });
  figure.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      choose('');
      return;
    }
    if (event.target.closest('.izzi-line-series') && selectedKey &&
        (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      event.preventDefault();
      const offset = event.key === 'ArrowLeft' ? -1 : 1;
      choose(selectedKey, Math.min(lastWeek, Math.max(1, selectedWeek + offset)));
    }
  });
}

document.querySelectorAll('[data-izzi-layout="standard"]').forEach(panel => {
  if (panel.dataset.hoverReady) return;
  const groups = [...panel.querySelectorAll('.izzi-line-series')];
  if (!groups.length) return;
  const annual = panel.closest('[data-annual-year]');
  panel.dataset.hoverReady = 'true';
  const saved = new Map(groups.map(group => {
    const texts = [...group.querySelectorAll('.series-label text')];
    const lines = [...group.querySelectorAll(annual ? 'polyline, .label-leader' : 'polyline')];
    const markers = [...group.querySelectorAll('circle, path, rect, polygon, line')]
      .filter(el => !annual || !el.classList.contains('label-leader'));
    return [group, {texts, lines, markers,
      sizes: texts.map(t => parseFloat(getComputedStyle(t).fontSize)),
      styles: [...texts, ...lines, ...markers].map(el => [el, el.getAttribute('style')])}];
  }));
  let active = null;
  function restore() {
    saved.forEach(data => data.styles.forEach(([el, style]) => {
      if (style === null) el.removeAttribute('style'); else el.setAttribute('style', style);
    }));
    active = null;
    delete panel.dataset.activeSeries;
  }
  function select(group) {
    restore();
    saved.forEach(data => {
      data.lines.forEach(el => { el.style.stroke = 'rgba(128, 128, 128, 0.2)'; });
      data.markers.forEach(el => { el.style.fillOpacity = '0'; });
      if (annual) data.texts.forEach(el => { el.style.opacity = '0.25'; });
    });
    if (!group) return;
    active = group;
    panel.dataset.activeSeries = group.dataset.series;
    const data = saved.get(group);
    data.texts.forEach((el, i) => {
      el.style.fontSize = `${data.sizes[i] * 1.5}px`; el.style.fill = 'black';
      if (annual) el.style.opacity = '1';
    });
    data.lines.forEach(el => { el.style.stroke = 'red'; });
    data.markers.forEach(el => {
      el.style.fillOpacity = '1'; el.style.fill = 'red'; el.style.stroke = 'red';
    });
  }
  function atLabel(group, x, y) {
    return saved.get(group).texts.some(el => {
      const r = el.getBoundingClientRect();
      return x >= r.left - 5 && x <= r.right + 5 && y >= r.top - 5 && y <= r.bottom + 5;
    });
  }
  function nearLine(group, x, y) {
    return saved.get(group).lines.some(line => {
      const matrix = line.getScreenCTM();
      if (!matrix) return false;
      const points = Array.from(line.points, p => new DOMPoint(p.x, p.y).matrixTransform(matrix));
      return points.slice(1).some((b, i) => {
        const a = points[i], dx = b.x - a.x, dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((x-a.x)*dx + (y-a.y)*dy) / (dx*dx+dy*dy || 1)));
        return Math.hypot(x-a.x-t*dx, y-a.y-t*dy) <= 15;
      });
    });
  }
  if (annual) {
    bindAnnualGraph(annual, panel, groups, select, restore, atLabel);
    return;
  }
  panel.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') select(null); });
  panel.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;
    if (active && (atLabel(active, e.clientX, e.clientY) || nearLine(active, e.clientX, e.clientY))) return;
    select(groups.find(g => atLabel(g, e.clientX, e.clientY)) || null);
  });
  panel.addEventListener('pointerleave', restore);
  panel.addEventListener('focusin', e => {
    const group = e.target.closest('.izzi-line-series');
    if (group && saved.has(group)) select(group);
  });
  panel.addEventListener('focusout', e => { if (!panel.contains(e.relatedTarget)) restore(); });
  panel.addEventListener('click', e => {
    const group = e.target.closest('.izzi-line-series');
    if (group && saved.has(group)) select(group);
  });
  panel.addEventListener('keydown', e => {
    if (e.key === 'Escape') restore();
    else if (e.key === 'Enter' || e.key === ' ') {
      const group = e.target.closest('.izzi-line-series');
      if (group && saved.has(group)) { e.preventDefault(); select(group); }
    }
  });
});
