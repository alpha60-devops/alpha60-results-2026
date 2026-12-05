/* Kusama title picker for the annual Izzi line graph. The chart owns the
 * selected series and week. This extension resolves overlapping titles. */
(() => {
  'use strict';

  const source = new URL(document.currentScript.src);
  function asset(name) {
    const url = new URL(name, source);
    url.search = source.search;
    return url.href;
  }

  let renderer;
  function loadRenderer() {
    if (!renderer) {
      renderer = new Promise((resolve, reject) => {
        const loader = document.createElement('script');
        loader.src = asset('izzi-visualization.js');
        loader.onload = resolve;
        loader.onerror = () => { loader.remove(); reject(new Error('Could not load Izzi')); };
        document.head.append(loader);
      }).then(() => window.createIzziVisualization({locateFile: asset}))
        .then(module => module.cwrap('render', 'string', ['string']))
        .catch(error => { renderer = undefined; throw error; });
    }
    return renderer;
  }

  function containsPoint(rect, point) {
    return point && point.x >= rect.left && point.x <= rect.right &&
      point.y >= rect.top && point.y <= rect.bottom;
  }

  window.izziKusamaPicker = function (figure, groups, choose, restore) {
    const plot = figure.querySelector('.annual-results-plot');
    const labels = new Map();
    for (const group of groups) {
      const text = group.querySelector('.series-label text');
      if (text) labels.set(group, text);
    }
    const box = document.createElement('div');
    box.className = 'kusama-orbit';
    box.hidden = true;
    figure.append(box);

    let current, held, pointer, isolated;
    function close() {
      current = undefined;
      box.hidden = true;
      box.replaceChildren();
    }

    function inOrbit() {
      return current && (containsPoint(current.anchor, pointer) ||
        (!box.hidden && containsPoint(box.getBoundingClientRect(), pointer)));
    }

    function dismissOutside() {
      if (current && !inOrbit() && !box.contains(document.activeElement) &&
          !(current.focus && document.activeElement === current.group)) {
        close();
        restore();
      }
    }

    // Capture movement across the SVG/HTML boundary before chart hit testing.
    figure.addEventListener('pointermove', event => {
      if (event.pointerType === 'touch') return;
      pointer = {x: event.clientX, y: event.clientY};
      if (held && !held.some(rect => containsPoint(rect, pointer))) {
        held = undefined;
        restore();
      }
      dismissOutside();
    }, true);
    figure.addEventListener('pointerleave', event => {
      // Lifting a finger ends the pointer stream. Keep a tapped orbit open
      // for the second tap on a leaf.
      if (event.pointerType === 'touch') return;
      if (held) restore();
      pointer = held = undefined;
      dismissOutside();
    });
    document.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch' || (!current && !held)) return;
      pointer = {x: event.clientX, y: event.clientY};
      held = undefined;
      if (current && !inOrbit()) { close(); restore(); }
    }, true);
    figure.addEventListener('focusout', event => {
      if (!box.contains(event.relatedTarget)) queueMicrotask(dismissOutside);
    });

    function position(svg, anchor) {
      const ink = svg.getBBox();
      const padding = 10;
      const width = Math.ceil(ink.width) + 2 * padding;
      const height = Math.ceil(ink.height) + 2 * padding;
      svg.setAttribute('viewBox', [ink.x-padding, ink.y-padding, width, height].join(' '));
      svg.setAttribute('width', width);
      svg.setAttribute('height', height);
      const frame = figure.getBoundingClientRect();
      const bounds = plot.getBoundingClientRect();
      const left = Math.max(0, bounds.left), right = Math.min(innerWidth, bounds.right);
      const top = Math.max(0, bounds.top), bottom = Math.min(innerHeight, bounds.bottom);
      const above = anchor.top - top, below = bottom - anchor.bottom;
      const available = Math.max(above, below, 72);
      const w = Math.max(1, Math.min(width + 18, right - left));
      const h = Math.max(1, Math.min(height + 18, available, bottom - top));
      const x = Math.max(left, Math.min((anchor.left + anchor.right - w) / 2, right - w));
      const y = Math.max(top, Math.min(above >= below ? anchor.top-h+1 : anchor.bottom-1, bottom-h));
      Object.assign(box.style, {width: w+'px', height: h+'px', left: (x-frame.left)+'px', top: (y-frame.top)+'px'});
      // Start at the ring even when long outer titles require scrolling.
      box.scrollLeft = -ink.x + padding - box.clientWidth / 2;
      box.scrollTop = -ink.y + padding - box.clientHeight / 2;
    }

    function focusLeaf(leaf = box.querySelector('[aria-pressed="true"]')) {
      if (!leaf) return;
      leaf.focus({preventScroll: true});
      const dot = leaf.querySelector('circle').getBoundingClientRect();
      const bounds = box.getBoundingClientRect();
      if (dot.left < bounds.left || dot.right > bounds.left + box.clientWidth)
        box.scrollLeft += (dot.left + dot.right) / 2 - bounds.left - box.clientWidth / 2;
      if (dot.top < bounds.top || dot.bottom > bounds.top + box.clientHeight)
        box.scrollTop += (dot.top + dot.bottom) / 2 - bounds.top - box.clientHeight / 2;
    }

    async function draw(cluster) {
      try {
        const render = await loadRenderer();
        if (current !== cluster) return;
        const members = [...cluster.members].map(([key, item]) => [key, item.label]);
        const markup = render(JSON.stringify({kind: 'kusama-picker', members}));
        const svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement;
        if (svg.localName !== 'svg') throw new Error('Invalid Kusama SVG');
        const key = cluster.group.dataset.collectionKey;
        for (const leaf of svg.querySelectorAll('[data-collection-key]')) {
          leaf.setAttribute('aria-pressed', String(leaf.dataset.collectionKey === key));
        }
        box.replaceChildren(document.adoptNode(svg));
        box.hidden = false;
        position(svg, cluster.anchor);
        if (cluster.focus) focusLeaf();
      } catch (error) {
        if (current !== cluster) return;
        held = [cluster.anchor];
        close();
        console.warn('Kusama title picker:', error);
      }
    }

    function open(group, event, focus = false) {
      if (current) {
        if (focus) {
          current.focus = true;
          if (!box.hidden) focusLeaf();
        }
        return true;
      }
      const text = labels.get(group);
      if (!text || isolated === group) return false;
      const anchor = text.getBoundingClientRect();
      if (event) {
        pointer = {x: event.clientX, y: event.clientY};
        if (!containsPoint(anchor, pointer)) return false;
      }
      const members = new Map();
      let overlaps = false;
      for (const [candidate, node] of labels) {
        const rect = candidate === group ? anchor : node.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const dx = Math.max(anchor.left - rect.right, rect.left - anchor.right);
        const dy = Math.max(anchor.top - rect.bottom, rect.top - anchor.bottom);
        if (Math.hypot(Math.max(0, dx), Math.max(0, dy)) > 10) continue;
        if (candidate !== group && dx < 0 && dy < 0) overlaps = true;
        members.set(candidate.dataset.collectionKey, {
          label: node.textContent.trim(), week: Number(node.closest('.series-label').dataset.labelWeek), rect
        });
      }
      if (!overlaps) { isolated = group; return false; }
      held = undefined;
      current = {group, anchor, members, focus};
      draw(current);
      return true;
    }

    function holdCluster(at) {
      held = [...current.members.values()].map(member => member.rect);
      // Ignore pointer jitter directly under the leaf as it disappears.
      if (at) held.push(new DOMRect(at.x - 3, at.y - 3, 6, 6));
    }

    function activate(event) {
      const leaf = event.target.closest('[data-collection-key]');
      const key = leaf?.dataset.collectionKey;
      const item = current?.members.get(key);
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      holdCluster(event.type === 'click' ? {x: event.clientX, y: event.clientY} : pointer);
      close();
      choose(key, item.week);
    }
    box.addEventListener('click', activate);
    box.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ' ') activate(event);
      if (event.key === 'Tab') {
        const leaves = [...box.querySelectorAll('[role="button"]')];
        const next = leaves[leaves.indexOf(event.target) + (event.shiftKey ? -1 : 1)];
        if (next) { event.preventDefault(); focusLeaf(next); }
      }
    });

    function reset(hold = false) {
      const returnTo = box.contains(document.activeElement) && current?.group;
      if (hold && current) holdCluster(pointer);
      if (!hold) held = undefined;
      isolated = undefined;
      close();
      if (returnTo) returnTo.focus({preventScroll: true});
    }
    function layoutChanged() {
      const wasOpen = Boolean(current);
      reset();
      if (wasOpen) restore();
    }
    plot.addEventListener('scroll', layoutChanged, {passive: true});
    window.addEventListener('resize', layoutChanged);
    window.addEventListener('scroll', layoutChanged, {passive: true});
    document.fonts?.addEventListener('loadingdone', layoutChanged);
    return {open, reset, holds: () => Boolean(current || held)};
  };
})();
