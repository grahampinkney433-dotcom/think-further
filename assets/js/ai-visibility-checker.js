/**
 * Alugence: free AI visibility check (front-end).
 *
 * Sends the form to the theme's REST endpoint (inc/ai-visibility-checker.php),
 * which starts a check in the Alugence app, then asks every few seconds whether
 * it has finished. An email address is needed before anything runs. Shows the
 * short result here; the app emails the full one.
 *
 * Every number shown comes from the app's reply. There is no sample data.
 * Settings arrive in window.tfAvcSettings (see tf_enqueue_assets).
 */
(function () {
	'use strict';

	var mount = document.querySelector('[data-avc]');
	if (!mount) { return; }

	var S = window.tfAvcSettings || {};
	var GIVE_UP_AFTER = 180000;
	var EVERY = 3000;
	var UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];

	function el(tag, attrs, kids) {
		var n = document.createElement(tag);
		Object.keys(attrs || {}).forEach(function (k) {
			var v = attrs[k];
			if (k === 'class') { n.className = v; }
			else if (k === 'text') { n.textContent = v; }
			else if (k.indexOf('on') === 0) { n.addEventListener(k.slice(2), v); }
			else if (v !== null && v !== undefined && v !== false) { n.setAttribute(k, v === true ? '' : v); }
		});
		(kids || []).forEach(function (c) {
			if (c) { n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
		});
		return n;
	}
	function show(node) {
		while (mount.firstChild) { mount.removeChild(mount.firstChild); }
		mount.appendChild(node);
	}
	function utm() {
		var q = new URLSearchParams(window.location.search), out = {};
		UTM.forEach(function (k) { if (q.get(k)) { out[k] = q.get(k).slice(0, 100); } });
		return out;
	}
	function ask(url, options) {
		return fetch(url, options).then(function (res) {
			return res.json().catch(function () { return {}; }).then(function (data) {
				if (res.ok) { return data; }
				var e = new Error(data.message || 'Something went wrong. Please try again.');
				e.status = res.status;
				throw e;
			});
		});
	}

	/* ---- Turnstile, Cloudflare's check that a person is using the form ---- */
	var human = '';
	var widget = null;
	function turnstile(box) {
		if (!S.turnstile) { return; }
		human = '';
		function draw() {
			widget = window.turnstile.render(box, {
				sitekey: S.turnstile,
				callback: function (t) { human = t; },
				'expired-callback': function () { human = ''; }
			});
		}
		if (window.turnstile) { draw(); return; }
		var s = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true });
		s.onload = function () { window.turnstile.ready(draw); };
		s.onerror = function () { box.textContent = 'The “I am human” check could not load. Please turn off any blocker for this page and reload.'; };
		document.head.appendChild(s);
	}

	/* ---- 1. Form ---- */
	function form(was, error) {
		was = was || {};
		function field(id, label, input, hint) {
			input.id = 'avc-' + id;
			input.name = id;
			if (hint) { input.setAttribute('aria-describedby', 'avc-' + id + '-hint'); }
			return el('div', { 'class': 'avc-field' }, [
				el('label', { 'for': input.id, text: label }), input,
				hint ? el('span', { 'class': 'avc-hint', id: 'avc-' + id + '-hint', text: hint }) : null
			]);
		}
		var brand = el('input', { type: 'text', required: true, maxlength: 120, autocomplete: 'organization', value: was.brand || '' });
		var domain = el('input', { type: 'text', required: true, maxlength: 253, inputmode: 'url', autocomplete: 'url', placeholder: 'example.com', value: was.domain || '' });
		var sells = el('input', { type: 'text', required: true, maxlength: 80, value: was.sells || '' });
		var email = el('input', { type: 'email', required: true, maxlength: 254, autocomplete: 'email', value: was.email || '' });
		// Always starts empty, even after an error.
		var consent = el('input', { type: 'checkbox', id: 'avc-consent', name: 'marketing_consent' });
		var country = el('select', {}, Object.keys(S.countries || {}).map(function (c) {
			return el('option', { value: c, selected: c === (was.country || 'GB'), text: S.countries[c] });
		}));
		var honey = el('input', { type: 'text', name: 'company_url', tabindex: '-1', autocomplete: 'off', 'aria-label': 'Leave this empty' });
		var errorBox = el('div', { 'class': 'avc-error', role: 'alert' });
		var check = el('div', { 'class': 'avc-human' });
		function fail(message) {
			errorBox.textContent = '';
			errorBox.appendChild(el('p', { text: message }));
		}

		show(el('form', {
			'class': 'avc-form', novalidate: true, onsubmit: function (e) {
				e.preventDefault();
				var v = { email: email.value.trim(), consent: consent.checked, brand: brand.value.trim(), domain: domain.value.trim(), sells: sells.value.trim(), country: country.value, company_url: honey.value };
				var empty = [[brand, 'Please enter your brand name.'], [domain, 'Please enter your website address.'], [email, 'Please enter your email address. We send the result there.'], [sells, 'Please tell us what you sell.']].filter(function (f) { return !f[0].value.trim(); })[0];
				if (!empty && !email.checkValidity()) { empty = [email, 'Please enter a valid email address.']; }
				if (empty) { fail(empty[1]); empty[0].focus({ preventScroll: true }); errorBox.scrollIntoView({ block: 'center' }); return; }
				if (S.turnstile && !human) { fail('Please complete the “I am human” check.'); return; }
				start(v);
			}
		}, [
			errorBox,
			el('div', { 'class': 'avc-form__grid' }, [
				field('brand', 'Brand name', brand),
				field('domain', 'Website', domain),
				field('email', 'Work email', email, 'We email you the full result.'),
				field('sells', 'What do you sell?', sells, 'A few words, like “coffee subscriptions”.'),
				field('country', 'Country', country)
			]),
			el('label', { 'class': 'avc-consent', 'for': 'avc-consent' }, [consent, el('span', { text: S.consent })]),
			el('div', { 'class': 'avc-hp', 'aria-hidden': 'true' }, [honey]),
			check,
			el('div', { 'class': 'avc-form__actions' }, [
				el('button', { type: 'submit', 'class': 'btn btn--solid btn--lg' }, ['Check my brand ', el('span', { 'aria-hidden': 'true', text: '→' })]),
				el('p', { 'class': 'avc-form__note' }, [
					'Free, no card. A one-off snapshot, up to three a day. ',
					el('a', { href: S.privacyUrl, text: 'How we use your email' }), '.'
				])
			])
		]));
		turnstile(check);
		if (error) { fail(error); }
	}

	/* ---- 2. Start, then wait ---- */
	function start(v) {
		var token = human;
		waiting(v.brand);
		ask(S.restUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ email: v.email, marketing_consent: v.consent, brand: v.brand, domain: v.domain, sells: v.sells, country: v.country, company_url: v.company_url, turnstile_token: token, utm: utm() })
		}).then(function (r) {
			poll(r, v, Date.now(), 0);
		}).catch(function (e) {
			if (e.status === 503) { unavailable(); return; }
			form(v, e.status ? e.message : 'We could not reach the checker. Please check your connection and try again.');
		});
	}
	function poll(r, v, began, misses) {
		setTimeout(function () {
			ask(S.restUrl.replace(/\/$/, '') + '/' + encodeURIComponent(r.token)).then(function (d) {
				if (d.status === 'done' && d.checked > 0) { result(d, r, v); }
				else if (d.status === 'done' || d.status === 'failed') { unavailable('The AI assistants did not answer this time, so there is nothing to show. Please try again later.'); }
				else if (Date.now() - began > GIVE_UP_AFTER) { slow(r); }
				else { poll(r, v, began, 0); }
			}).catch(function () {
				// One dropped request is not a failed check.
				if (misses < 4) { poll(r, v, began, misses + 1); } else { slow(r); }
			});
		}, EVERY);
	}
	function waiting(brand) {
		show(el('div', { 'class': 'avc-loading', role: 'status' }, [
			el('div', { 'class': 'avc-loading__ring', 'aria-hidden': 'true' }),
			el('p', { 'class': 'avc-loading__title', text: 'Asking about ' + brand }),
			el('p', { 'class': 'avc-loading__step', text: 'We are putting three customer questions to ChatGPT and Google AI Mode. This takes about a minute.' })
		]));
	}
	function message(title, text, actions, stay) {
		var h = el('h2', { 'class': 'avc-message__title', tabindex: '-1', text: title });
		show(el('div', { 'class': 'avc-card avc-message' }, [h, el('p', { text: text }), el('div', { 'class': 'avc-cta__actions' }, actions)]));
		if (!stay) { h.focus(); }
	}
	function unavailable(text, onLoad) {
		message('The checker is temporarily unavailable', text || 'Sorry about that. Please try again later, or talk to us about a full audit.', [
			onLoad ? null : el('button', { type: 'button', 'class': 'btn btn--solid', onclick: function () { form(); }, text: 'Try again' }),
			el('a', { 'class': 'btn btn--ghost', href: S.ctaUrl, text: 'Talk to us' })
		], onLoad);
	}
	function slow(r) {
		message('This is taking longer than usual', 'Your check is still running. We will email you the result, and it will also appear on this page when it is ready.', [
			el('a', { 'class': 'btn btn--solid', href: r.result_url, text: 'Open your result page' })
		]);
	}

	/* ---- 3. Short result ---- */
	function result(d, r, v) {
		var none = d.mentioned === 0;
		var title = none ? d.brand + ' was not named' : d.brand + ' was named in ' + d.mentioned + ' of ' + d.checked + ' answers';
		var h = el('h2', { 'class': 'avc-scorecard__brand', tabindex: '-1', text: title });
		var engines = (d.engines || []).join(' and ');
		var others = d.others || [];
		show(el('div', { 'class': 'avc-dash' }, [
			el('div', { 'class': 'avc-scorecard' }, [
				d.score === null ? null : ring(d.score),
				el('div', { 'class': 'avc-scorecard__body' }, [
					el('p', { 'class': 'avc-eyebrow', text: 'Measured just now' }),
					h,
					el('p', { 'class': 'avc-scorecard__blurb', text: 'We put three questions to ' + engines + ' and read ' + d.checked + (d.checked === 1 ? ' answer. ' : ' answers. ') + (none ? '' : 'The score also counts how early you were named and whether they linked to your site.') }),
					others.length ? el('p', { 'class': 'avc-scorecard__blurb' }, [el('strong', { text: none ? 'Named instead: ' : 'Also named: ' }), others.join(', ') + '.']) : null,
					el('p', { 'class': 'avc-card__explain', text: 'This is a small sample from one day. Answers change, so track them over time before you act on them.' })
				])
			]),
			el('div', { 'class': 'avc-cta theme-dark' }, [
				el('div', { 'class': 'avc-cta__grid', 'aria-hidden': 'true' }),
				el('div', { 'class': 'avc-cta__body' }, [
					el('h3', { 'class': 'avc-cta__title', text: 'See how this changes every day' }),
					el('p', { 'class': 'avc-cta__text', text: S.trial }),
					el('div', { 'class': 'avc-cta__actions' }, [
						el('a', { 'class': 'btn btn--volt btn--lg', href: r.signup_url }, ['Start 7-day free trial ', el('span', { 'aria-hidden': 'true', text: '→' })]),
						el('a', { 'class': 'btn btn--ghost', href: r.result_url, text: 'Read every answer' })
					]),
					el('p', { 'class': 'avc-cta__small' }, ['We have emailed the full result to ' + v.email + '. ', el('button', { type: 'button', 'class': 'avc-link', onclick: function () { form({ country: v.country, email: v.email }); }, text: 'Check another brand' })])
				])
			])
		]));
		h.focus();
	}
	function ring(score) {
		var NS = 'http://www.w3.org/2000/svg', R = 52, C = 2 * Math.PI * R;
		var svg = document.createElementNS(NS, 'svg');
		svg.setAttribute('viewBox', '0 0 120 120');
		svg.setAttribute('aria-hidden', 'true');
		['track', 'fill'].forEach(function (part) {
			var c = document.createElementNS(NS, 'circle');
			c.setAttribute('class', 'avc-ring__' + part);
			c.setAttribute('cx', 60); c.setAttribute('cy', 60); c.setAttribute('r', R);
			if (part === 'fill') {
				c.setAttribute('transform', 'rotate(-90 60 60)');
				c.setAttribute('stroke-dasharray', C);
				c.setAttribute('stroke-dashoffset', C * (1 - Math.max(0, Math.min(100, score)) / 100));
			}
			svg.appendChild(c);
		});
		return el('div', { 'class': 'avc-ring' }, [svg, el('div', { 'class': 'avc-ring__num' }, [
			el('span', { 'class': 'screen-reader-text', text: 'Visibility score: ' }),
			el('span', { 'class': 'avc-ring__score', text: String(score) }),
			el('span', { 'class': 'avc-ring__of', text: '/100' })
		])]);
	}

	// Off until the key is set. Do not move focus on page load, or offer a retry that cannot work.
	if (S.ready) { form(); } else { unavailable(null, true); }
})();
