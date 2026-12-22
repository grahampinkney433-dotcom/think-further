/**
 * Shared front end for the Alugence tools. No dependencies, no build step.
 * Text always goes in through textContent, never as HTML.
 */

/** Build a DOM element. Children can be nodes, strings, or null to skip. */
export function el(tag, attrs = {}, ...children) {
	const node = document.createElement(tag);
	for (const [key, value] of Object.entries(attrs)) {
		if (value === null || value === undefined || value === false) continue;
		if (key === 'class') node.className = value;
		else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
		else if (key in { value: 1, checked: 1, disabled: 1, hidden: 1, indeterminate: 1 }) node[key] = value;
		else node.setAttribute(key, value === true ? '' : value);
	}
	node.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
	return node;
}

let counter = 0;
export const uid = (prefix = 'alg') => `${prefix}-${++counter}`;

/** Find this tool's mount point and settings. */
export function boot(tool, start) {
	document.querySelectorAll(`[data-alugence-tool="${tool}"]`).forEach((root) => {
		const config = JSON.parse(root.querySelector('[data-alugence-config]').textContent);
		start(root.querySelector('[data-alugence-app]'), config);
	});
}

/** Replace the screen. Moves focus to the new heading unless this is the first paint. */
export function show(app, node, { focus = true } = {}) {
	app.replaceChildren(node);
	if (!focus) return;
	const heading = app.querySelector('[data-focus]');
	if (heading) {
		heading.setAttribute('tabindex', '-1');
		heading.focus({ preventScroll: true });
	}
	const top = app.getBoundingClientRect().top;
	if (top < 0 || top > window.innerHeight * 0.6) {
		const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({ top: top + window.scrollY - 100, behavior: calm ? 'auto' : 'smooth' });
	}
}

/* ---- Server calls ---- */

export class ApiError extends Error {
	constructor(code, message, status) {
		super(message);
		this.code = code;
		this.status = status;
	}
}

export function client(config) {
	const base = config.rest.replace(/\/$/, '');
	let nonce = null;

	async function send(path, options) {
		// rest_url() has a query string already when pretty permalinks are off.
		const url = base + path;
		let response;
		try {
			response = await fetch(url + (url.includes('?') ? '&' : '?') + '_=' + Date.now(), { credentials: 'same-origin', cache: 'no-store', ...options });
		} catch (e) {
			throw new ApiError('network', "We couldn't reach the server. Check your connection and try again.", 0);
		}
		const data = await response.json().catch(() => null);
		if (!response.ok || data === null) {
			const code = data && data.code ? String(data.code).replace(/^alugence_/, '') : 'server';
			const known = data && String(data.code).startsWith('alugence_');
			throw new ApiError(code, known ? data.message : 'Something went wrong. Please try again.', response.status);
		}
		return data;
	}

	return async function api(method, path, body) {
		for (let attempt = 0; ; attempt++) {
			if (!nonce) nonce = (await send('/nonce', { method: 'GET' })).nonce;
			const headers = { 'X-Alugence-Nonce': nonce };
			const options = { method, headers };
			if (body instanceof FormData) options.body = body;
			else if (body) {
				headers['Content-Type'] = 'application/json';
				options.body = JSON.stringify(body);
			}
			try {
				return await send(path, options);
			} catch (e) {
				if (e.code !== 'nonce' || attempt) throw e;
				nonce = null;
			}
		}
	};
}

/* ---- Analytics ---- */

/**
 * Report to the site's own analytics if it is there. This never loads or creates
 * anything, so the site's cookie consent stays in charge. Only the tool name and
 * verdict band are ever sent.
 */
export function track(event, tool, band) {
	const params = { tool_name: tool };
	if (band) params.verdict_band = band;
	try {
		if (typeof window.gtag === 'function') window.gtag('event', event, params);
		else if (Array.isArray(window.dataLayer)) window.dataLayer.push({ event, ...params });
	} catch (e) { /* analytics must never break a tool */ }
}

/* ---- Shared pieces ---- */

export function errorBox() {
	const box = el('div', { class: 'alg-error', role: 'alert' });
	box.say = (message) => box.replaceChildren(...(message ? [el('div', { class: 'form-notice form-notice--error' }, el('p', {}, message))] : []));
	return box;
}

export function button(label, onclick, variant = 'solid') {
	return el('button', { type: 'button', class: `btn btn--${variant}`, onclick }, label);
}

export function copyButton(label, getText) {
	const status = el('span', { class: 'alg-copied', role: 'status' });
	const btn = button(label, async () => {
		const text = getText();
		let ok = true;
		try {
			await navigator.clipboard.writeText(text);
		} catch (e) {
			const area = el('textarea', { class: 'screen-reader-text', 'aria-hidden': 'true' });
			area.value = text;
			document.body.append(area);
			area.select();
			ok = document.execCommand('copy');
			area.remove();
			btn.focus();
		}
		status.textContent = ok ? 'Copied' : "Couldn't copy. Select the text and copy it instead.";
		setTimeout(() => { status.textContent = ''; }, 4000);
	}, 'ghost-light');
	return el('div', { class: 'alg-copy alg-noprint' }, btn, status);
}

export function cta(config, { title, text, label = 'Book a discovery call', url, band }) {
	return el('div', { class: 'audit-cta theme-dark alg-cta alg-noprint' },
		el('h3', { class: 'audit-cta__title' }, title),
		text ? el('p', { class: 'audit-cta__desc' }, text) : null,
		el('a', { class: 'btn btn--volt', href: url || config.contactUrl, onclick: () => track('cta_click', config.tool, band) },
			label, ' ', el('span', { 'aria-hidden': 'true' }, '→')));
}

/**
 * The lead form. payload() returns only what this tool is allowed to send.
 */
export function leadForm(config, api, { title = 'Send me a copy', text, note, submit = 'Email me a copy', band, payload, done }) {
	const id = uid('lead');
	const input = (name, label, type, required, autocomplete) => el('div', { class: 'audit-capture__field' },
		el('label', { for: `${id}-${name}` }, label, required ? null : el('span', { class: 'audit-optional' }, ' (optional)')),
		el('input', { id: `${id}-${name}`, name, type, required, autocomplete, maxlength: 120 }));
	const error = errorBox();
	const send = el('button', { type: 'submit', class: 'btn btn--solid' }, submit);
	const form = el('form', { class: 'audit-capture__form', novalidate: true },
		el('div', { class: 'audit-capture__row' },
			input('name', 'Name', 'text', true, 'name'),
			input('email', 'Work email', 'email', true, 'email')),
		input('company', 'Company', 'text', false, 'organization'),
		el('p', { class: 'contact-form__hp', 'aria-hidden': 'true' },
			el('label', { for: `${id}-website` }, 'Website'),
			el('input', { id: `${id}-website`, name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' })),
		el('label', { class: 'audit-consent' },
			el('input', { type: 'checkbox', name: 'marketing' }),
			el('span', {}, config.consent)),
		note ? el('p', { class: 'alg-small' }, note) : null,
		el('p', { class: 'alg-small' }, "We'll use your details to send this and reply to you. ", el('a', { href: config.privacyUrl }, 'Privacy policy')),
		error,
		send);

	form.addEventListener('submit', async (event) => {
		event.preventDefault();
		error.say('');
		for (const field of [form.elements.name, form.elements.email]) {
			const bad = !field.checkValidity() || !field.value.trim();
			field.setAttribute('aria-invalid', String(bad));
			if (bad) {
				error.say(field.name === 'name' ? 'Please enter your name.' : 'Please enter a valid email address.');
				field.focus();
				return;
			}
		}
		send.disabled = true;
		try {
			await api('POST', '/leads', {
				tool: config.tool,
				name: form.elements.name.value.trim(),
				email: form.elements.email.value.trim(),
				company: form.elements.company.value.trim(),
				website: form.elements.website.value,
				marketing: form.elements.marketing.checked,
				...payload(),
			});
			track('lead_submit', config.tool, band);
			const thanks = el('p', { class: 'audit-capture__desc audit-capture__desc--success', tabindex: '-1' }, done || "Thanks. We've emailed your copy. If it doesn't arrive in a few minutes, check your spam folder.");
			form.replaceWith(thanks);
			thanks.focus();
		} catch (e) {
			error.say(e.message);
			send.disabled = false;
		}
	});

	return el('section', { class: 'audit-capture alg-noprint' },
		el('h3', { class: 'audit-sub' }, title),
		text ? el('p', { class: 'audit-capture__desc' }, text) : null,
		form);
}

/** A message for daily limits and caps, with the lead form's softer sibling: a call. */
export function blocked(config, message) {
	return el('div', { class: 'audit-card' },
		el('h2', { class: 'audit-card__title alg-h2', 'data-focus': true }, 'Not right now'),
		el('p', {}, message),
		cta(config, { title: 'Want a hand instead?', text: "Tell us what you're looking at and we'll go through it with you." }));
}

/* ---- Cloudflare Turnstile ---- */

let turnstileScript = null;
function loadTurnstile() {
	if (!turnstileScript) {
		turnstileScript = new Promise((resolve, reject) => {
			if (window.turnstile) { resolve(window.turnstile); return; }
			const script = el('script', { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true });
			script.onload = () => resolve(window.turnstile);
			script.onerror = () => { turnstileScript = null; reject(new Error('blocked')); };
			document.head.append(script);
		});
	}
	return turnstileScript;
}

/**
 * Show a Turnstile check. token() gives the current token; each token works once,
 * so call reset() after every submission.
 */
export function turnstile(config, onError) {
	const holder = el('div', { class: 'alg-turnstile' });
	let token = '';
	let widget = null;
	loadTurnstile().then((api) => {
		widget = api.render(holder, {
			sitekey: config.sitekey,
			size: 'flexible',
			callback: (value) => { token = value; },
			'expired-callback': () => { token = ''; },
			'error-callback': () => { token = ''; },
		});
	}).catch(() => onError("The security check didn't load. If you use an ad blocker, allow challenges.cloudflare.com and reload the page."));
	return {
		node: holder,
		token: () => token,
		reset: () => { token = ''; if (widget !== null) window.turnstile.reset(widget); },
	};
}
