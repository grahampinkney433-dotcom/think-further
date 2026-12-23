/**
 * Alugence — Optimised Page Examples: progressive enhancement.
 *
 * Everything works without this file (markers are links to server-rendered
 * label articles). With it: inspector panel with tabs, guided tour with
 * keyboard support, "Show all recommendations" toggle, hub picker, and a
 * bottom-sheet inspector on small screens.
 */
(function () {
	'use strict';

	var doc = document;
	doc.documentElement.classList.add('js-exm');

	var reduceMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	var mobileQuery = window.matchMedia('(max-width: 960px)');

	function $(sel, ctx) { return (ctx || doc).querySelector(sel); }
	function $$(sel, ctx) { return Array.prototype.slice.call((ctx || doc).querySelectorAll(sel)); }

	/* ---------------- Hub: step 1 / step 2 picker ---------------- */
	var picker = $('[data-exm-picker]');
	if (picker) {
		var groups = $$('.exm-chips-nav', picker);
		var radios = $$('input[name="exm-sector"]', picker);
		var applyPicker = function () {
			var checked = radios.filter(function (r) { return r.checked; })[0];
			var val = checked ? checked.value : (radios[0] && radios[0].value);
			groups.forEach(function (g) { g.hidden = g.getAttribute('data-sector') !== val; });
		};
		radios.forEach(function (r) { r.addEventListener('change', applyPicker); });
		applyPicker();
	}

	/* ---------------- Example page ---------------- */
	var workspace = $('[data-exm-workspace]');
	if (!workspace) { return; }

	var inspector = $('[data-exm-inspector]');
	var activeBox = $('[data-exm-active]');
	var emptyBox = $('[data-exm-empty]');
	var recs = $('[data-exm-recs]');
	var toolbar = $('[data-exm-toolbar]');
	var tourbar = $('[data-exm-tourbar]');
	var showAllBtn = $('[data-exm-showall]');
	var tourStartBtn = $('[data-exm-tour-start]');
	var labels = $$('.exm-label', recs);
	var total = labels.length;
	var current = 0;
	var touring = false;
	var lastTrigger = null;
	var currentTab = 'why';
	var TABS = [
		{ id: 'why', label: 'Why' },
		{ id: 'how', label: 'How' },
		{ id: 'diff', label: 'SEO vs AI' },
		{ id: 'checks', label: 'Checks' },
		{ id: 'sources', label: 'Sources' }
	];

	inspector.hidden = false;
	toolbar.hidden = false;

	function markersFor(n) { return $$('.exm-marker[data-n="' + n + '"]', workspace); }
	function article(n) { return doc.getElementById('label-' + n); }

	function clearTarget() {
		$$('.exm-target', workspace).forEach(function (el) { el.classList.remove('exm-target'); });
		$$('.exm-marker.is-active', workspace).forEach(function (el) { el.classList.remove('is-active'); });
	}

	// The element a marker annotates: its parent element inside the mock, or
	// the whole strip for page-wide / URL-bar markers.
	function targetFor(marker) {
		var strip = marker.closest('.exm-pagewide, .exm-browser__bar');
		if (strip) { return strip; }
		var p = marker.parentElement;
		if (p && p.classList.contains('xm-pinli')) { p = p.parentElement; }
		if (p && p.classList.contains('exm-block')) { return p.firstElementChild && p.firstElementChild !== marker ? p.firstElementChild : p; }
		return p;
	}

	function isVisible(el) {
		var r = el.getBoundingClientRect();
		var top = 90;
		var bottom = window.innerHeight - (touring ? 110 : 20) - (mobileQuery.matches ? window.innerHeight * 0.5 : 0);
		return r.top >= top && r.bottom <= bottom;
	}

	function buildPanel(n) {
		var art = article(n);
		if (!art) { return; }
		var title = $('.exm-label__title', art).cloneNode(true);
		title.removeAttribute('id');
		var meta = $('.exm-label__meta', art).cloneNode(true);

		var html = doc.createElement('div');
		html.className = 'exm-ins';

		var head = doc.createElement('div');
		head.className = 'exm-ins__head';
		head.innerHTML =
			'<div class="exm-ins__top"><span class="exm-ins__pos">Label ' + n + ' of ' + total + '</span>' +
			'<span class="exm-ins__nav"><button type="button" data-ins-prev aria-label="Previous label">&larr;</button>' +
			'<button type="button" data-ins-next aria-label="Next label">&rarr;</button>' +
			'<button type="button" class="exm-ins__close" data-ins-close aria-label="Close inspector">&times;</button></span></div>';
		var h = doc.createElement('h2');
		h.className = 'exm-ins__title';
		h.id = 'exm-ins-title';
		h.tabIndex = -1;
		h.innerHTML = '<span class="exm-label__num" aria-hidden="true">' + n + '</span>';
		var span = doc.createElement('span');
		span.innerHTML = title.innerHTML;
		h.appendChild(span);
		head.appendChild(h);
		meta.className = 'exm-ins__meta';
		head.appendChild(meta);
		html.appendChild(head);

		var tablist = doc.createElement('div');
		tablist.className = 'exm-tabs';
		tablist.setAttribute('role', 'tablist');
		tablist.setAttribute('aria-label', 'Recommendation details');
		var panels = doc.createElement('div');
		panels.className = 'exm-tabpanels';

		TABS.forEach(function (t) {
			var pane = $('[data-pane="' + t.id + '"]', art);
			var btn = doc.createElement('button');
			btn.type = 'button';
			btn.className = 'exm-tab';
			btn.id = 'exm-tab-' + t.id;
			btn.setAttribute('role', 'tab');
			btn.setAttribute('aria-controls', 'exm-panel-' + t.id);
			btn.setAttribute('data-tab', t.id);
			btn.textContent = t.label;
			if (t.id === 'diff' && pane && !$('.exm-diff, .exm-scope', pane)) { btn.setAttribute('data-empty', ''); }
			tablist.appendChild(btn);

			var panel = doc.createElement('div');
			panel.id = 'exm-panel-' + t.id;
			panel.setAttribute('role', 'tabpanel');
			panel.setAttribute('aria-labelledby', btn.id);
			panel.tabIndex = 0;
			panel.innerHTML = pane ? pane.innerHTML : '';
			panels.appendChild(panel);
		});
		html.appendChild(tablist);
		html.appendChild(panels);

		activeBox.innerHTML = '';
		activeBox.appendChild(html);
		activeBox.setAttribute('aria-labelledby', 'exm-ins-title');
		selectTab(currentTab, false);
	}

	function selectTab(id, focus) {
		$$('.exm-tab', activeBox).forEach(function (b) {
			var on = b.getAttribute('data-tab') === id;
			b.setAttribute('aria-selected', on ? 'true' : 'false');
			b.tabIndex = on ? 0 : -1;
			if (on && focus) { b.focus(); }
		});
		$$('[role="tabpanel"]', activeBox).forEach(function (p) {
			p.hidden = p.id !== 'exm-panel-' + id;
		});
		currentTab = id;
	}

	function select(n, opts) {
		opts = opts || {};
		n = Math.max(1, Math.min(total, n));
		current = n;
		clearTarget();
		var ms = markersFor(n);
		ms.forEach(function (m) { m.classList.add('is-active', 'is-seen'); });
		$$('.exm-inspector__index a[data-n="' + n + '"]').forEach(function (a) { a.classList.add('is-seen'); });
		var primary = ms[0];
		if (primary) {
			var t = targetFor(primary);
			if (t) { t.classList.add('exm-target'); }
			if (mobileQuery.matches) {
				// Keep the annotated element above the bottom sheet.
				var top = (t || primary).getBoundingClientRect().top + window.pageYOffset - 90;
				window.scrollTo({ top: Math.max(0, top), behavior: reduceMotion ? 'auto' : 'smooth' });
			} else if (opts.scroll !== false && !isVisible(primary)) {
				primary.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
			}
		}
		buildPanel(n);
		emptyBox.hidden = true;
		activeBox.hidden = false;
		openSheet();
		if (history.replaceState) { history.replaceState(null, '', touring ? '#tour' : '#label-' + n); }
		if (touring) { updateTourbar(); }
		if (opts.focusPanel) {
			var h = $('#exm-ins-title', activeBox);
			if (h) { h.focus({ preventScroll: true }); }
		}
	}

	function openSheet() { inspector.classList.add('is-open'); }
	function closeInspector() {
		inspector.classList.remove('is-open');
		clearTarget();
		activeBox.hidden = true;
		emptyBox.hidden = false;
		if (touring) { exitTour(); }
		if (history.replaceState) { history.replaceState(null, '', location.pathname + location.search); }
		if (lastTrigger && doc.contains(lastTrigger)) { lastTrigger.focus(); }
	}

	/* Tour */
	function updateTourbar() {
		var art = article(current);
		var name = art ? $('.exm-label__title', art).textContent.replace(/^\s*Label \d+:\s*/, '').trim() : '';
		$('[data-exm-status]', tourbar).textContent = 'Label ' + current + ' of ' + total + (name ? ': ' + name : '');
		$('[data-exm-fill]', tourbar).style.width = (current / total * 100) + '%';
		$('[data-exm-prev]', tourbar).disabled = current <= 1;
		var next = $('[data-exm-next]', tourbar);
		var nextPage = $('.exm-pager__next');
		next.textContent = current >= total ? (nextPage ? 'Next page' : 'Finish') : 'Next';
	}
	function startTour() {
		touring = true;
		lastTrigger = tourStartBtn;
		doc.body.classList.add('is-touring');
		tourbar.hidden = false;
		select(current || 1, { focusPanel: false });
		updateTourbar();
		$('[data-exm-next]', tourbar).focus({ preventScroll: true });
	}
	function exitTour() {
		touring = false;
		doc.body.classList.remove('is-touring');
		tourbar.hidden = true;
		if (history.replaceState) { history.replaceState(null, '', current ? '#label-' + current : location.pathname); }
		tourStartBtn.focus({ preventScroll: true });
	}
	function step(d) {
		if (current + d > total) {
			var nextPage = $('.exm-pager__next');
			if (touring && nextPage) { location.href = nextPage.href + '#tour'; return; }
			if (touring) { exitTour(); }
			return;
		}
		if (current + d < 1) { return; }
		select(current + d);
	}

	/* Events */
	workspace.addEventListener('click', function (e) {
		var m = e.target.closest('.exm-marker');
		if (m) {
			e.preventDefault();
			lastTrigger = m;
			select(parseInt(m.getAttribute('data-n'), 10), { scroll: false, focusPanel: mobileQuery.matches });
			return;
		}
		var idx = e.target.closest('.exm-inspector__index a');
		if (idx) {
			e.preventDefault();
			lastTrigger = idx;
			select(parseInt(idx.getAttribute('data-n'), 10), { focusPanel: true });
			return;
		}
		if (e.target.closest('[data-ins-prev]')) { step(-1); return; }
		if (e.target.closest('[data-ins-next]')) { step(1); return; }
		if (e.target.closest('[data-ins-close]')) { closeInspector(); return; }
		var tab = e.target.closest('.exm-tab');
		if (tab) { selectTab(tab.getAttribute('data-tab'), true); return; }
		// Inert links inside the mock page (in-page anchors) do nothing.
		var a = e.target.closest('.xm-root a[href^="#xm-"]');
		if (a) { e.preventDefault(); }
	});

	activeBox.addEventListener('keydown', function (e) {
		var tab = e.target.closest('.exm-tab');
		if (!tab) { return; }
		var ids = TABS.map(function (t) { return t.id; });
		var i = ids.indexOf(tab.getAttribute('data-tab'));
		if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); selectTab(ids[(i + 1) % ids.length], true); }
		if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); selectTab(ids[(i - 1 + ids.length) % ids.length], true); }
		if (e.key === 'Home') { e.preventDefault(); selectTab(ids[0], true); }
		if (e.key === 'End') { e.preventDefault(); selectTab(ids[ids.length - 1], true); }
	});

	recs.addEventListener('click', function (e) {
		if (recs.classList.contains('is-expanded')) { return; }
		var art = e.target.closest('.exm-label');
		if (!art || e.target.closest('a')) { return; }
		lastTrigger = art;
		select(parseInt(art.getAttribute('data-n'), 10), { focusPanel: true });
	});

	showAllBtn.addEventListener('click', function () {
		var on = !recs.classList.contains('is-expanded');
		recs.classList.toggle('is-expanded', on);
		showAllBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
		showAllBtn.textContent = on ? 'Hide full recommendations' : 'Show all recommendations';
		if (on) { recs.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' }); }
	});

	tourStartBtn.addEventListener('click', function () { current = current || 1; startTour(); });
	$('[data-exm-prev]', tourbar).addEventListener('click', function () { step(-1); });
	$('[data-exm-next]', tourbar).addEventListener('click', function () { step(1); });
	$('[data-exm-exit]', tourbar).addEventListener('click', exitTour);

	doc.addEventListener('keydown', function (e) {
		if (e.defaultPrevented) { return; }
		var tag = (e.target.tagName || '').toLowerCase();
		if (tag === 'input' || tag === 'textarea' || tag === 'select') { return; }
		if (e.key === 'Escape') {
			if (touring) { e.preventDefault(); exitTour(); return; }
			if (inspector.classList.contains('is-open') && mobileQuery.matches) { e.preventDefault(); closeInspector(); }
			return;
		}
		if (!touring) { return; }
		if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
		if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
	});

	/* Deep links: #label-N opens a label; #tour starts the tour. */
	var hash = location.hash;
	var m = /^#label-(\d+)$/.exec(hash);
	if (m) {
		select(parseInt(m[1], 10));
	} else if (hash === '#tour') {
		current = 1;
		startTour();
	}
})();
