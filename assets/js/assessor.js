/**
 * URL Assessor front end.
 *
 * Talks to /wp-json/alugence/v1/assess (and /detect, /lead). Every value that
 * comes back from the server is written with textContent, never innerHTML.
 */
( function () {
	'use strict';

	var cfg = window.TF_ASSESS;
	var form = document.getElementById( 'exm-assess-form' );
	if ( ! cfg || ! form ) {
		return;
	}

	var $ = function ( sel, root ) {
		return ( root || document ).querySelector( sel );
	};
	var urlInput = $( '#exm-assess-url' );
	var typeSel = $( '#exm-assess-type' );
	var errorBox = $( '[data-assess-error]' );
	var suggestBox = $( '[data-assess-suggest]' );
	var progress = $( '[data-assess-progress]' );
	var statusEl = $( '[data-assess-status]' );
	var report = $( '[data-assess-report]' );
	var badgeTpl = document.getElementById( 'exm-badge-templates' );
	var defaultHint = suggestBox ? suggestBox.textContent : '';
	var current = null;
	var busy = false;
	var detectedFor = '';

	var STATUS = {
		pass: { label: 'Pass', icon: '✓' },
		warn: { label: 'Warning', icon: '!' },
		fail: { label: 'Fail', icon: '✕' },
		manual: { label: 'Manual check', icon: '?' },
		info: { label: 'Information', icon: 'i' },
		error: { label: 'Couldn’t check', icon: '–' }
	};

	function el( tag, cls, text ) {
		var n = document.createElement( tag );
		if ( cls ) {
			n.className = cls;
		}
		if ( text !== undefined && text !== null && text !== '' ) {
			n.textContent = text;
		}
		return n;
	}

	function showError( msg ) {
		errorBox.textContent = '';
		if ( msg ) {
			errorBox.appendChild( el( 'p', '', msg ) );
		}
	}

	function normaliseUrl( v ) {
		v = ( v || '' ).trim();
		if ( v && ! /^https?:\/\//i.test( v ) ) {
			v = 'https://' + v.replace( /^\/+/, '' );
		}
		try {
			var u = new URL( v );
			return /^https?:$/.test( u.protocol ) && u.hostname.indexOf( '.' ) > 0 ? u.href : '';
		} catch ( e ) {
			return '';
		}
	}

	function post( path, body ) {
		return fetch( cfg.endpoint + path, {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': cfg.nonce },
			body: JSON.stringify( body )
		} ).then( function ( res ) {
			return res.json().catch( function () {
				return {};
			} ).then( function ( data ) {
				if ( ! res.ok ) {
					var err = new Error( ( data && data.message ) || 'Something went wrong. Please try again.' );
					err.status = res.status;
					throw err;
				}
				return data;
			} );
		} );
	}

	function typeName( value ) {
		var opt = typeSel.querySelector( 'option[value="' + value + '"]' );
		return opt ? opt.textContent.replace( /\s*\(\d+\)$/, '' ) : value;
	}

	/* ---------- Page-type suggestion ---------- */

	function detect( url ) {
		detectedFor = url;
		suggestBox.textContent = 'Looking at your page…';
		return post( '/detect', { url: url, website: form.website.value } ).then( function ( d ) {
			var value = d.sector + ':' + d.page_type;
			if ( typeSel.querySelector( 'option[value="' + value + '"]' ) ) {
				typeSel.value = value;
			}
			suggestBox.textContent = 'Suggested: ' + typeName( value ) + ' (' + ( d.signals || [] ).slice( 0, 1 ).join( '' ) + '). Change it if that’s wrong.';
			return value;
		} );
	}

	$( '[data-assess-detect]' ).addEventListener( 'click', function () {
		var url = normaliseUrl( urlInput.value );
		showError( '' );
		if ( ! url ) {
			showError( 'Enter a full web address, for example https://www.example.com/page/.' );
			urlInput.focus();
			return;
		}
		detect( url ).catch( function ( e ) {
			suggestBox.textContent = defaultHint;
			showError( e.message );
		} );
	} );

	urlInput.addEventListener( 'change', function () {
		var url = normaliseUrl( urlInput.value );
		if ( url && ! typeSel.value && url !== detectedFor ) {
			detect( url ).catch( function () {
				suggestBox.textContent = defaultHint;
			} );
		}
	} );

	/* ---------- Running the check ---------- */

	var steps = [ 'Fetching your page…', 'Reading robots.txt and llms.txt…', 'Looking for your page in the sitemap…', 'Checking structured data…', 'Scoring the results…' ];
	var stepTimer = null;

	function setBusy( on ) {
		busy = on;
		progress.hidden = ! on;
		form.querySelectorAll( 'button, input, select' ).forEach( function ( n ) {
			n.disabled = on;
		} );
		clearInterval( stepTimer );
		if ( on ) {
			var i = 0;
			statusEl.textContent = steps[ 0 ];
			stepTimer = setInterval( function () {
				i = Math.min( i + 1, steps.length - 1 );
				statusEl.textContent = steps[ i ];
			}, 3500 );
		}
	}

	form.addEventListener( 'submit', function ( ev ) {
		ev.preventDefault();
		if ( busy ) {
			return;
		}
		showError( '' );
		var url = normaliseUrl( urlInput.value );
		if ( ! url ) {
			showError( 'Enter a full web address, for example https://www.example.com/page/.' );
			urlInput.setAttribute( 'aria-invalid', 'true' );
			urlInput.focus();
			return;
		}
		urlInput.removeAttribute( 'aria-invalid' );
		report.hidden = true;
		setBusy( true );
		var ready = typeSel.value ? Promise.resolve( typeSel.value ) : detect( url );
		ready.then( function ( value ) {
			var parts = value.split( ':' );
			return post( '', { url: url, sector: parts[ 0 ], page_type: parts[ 1 ], website: form.website.value } );
		} ).then( function ( data ) {
			setBusy( false );
			current = data;
			render( data );
			try {
				var q = new URLSearchParams( { url: url, type: data.sector + ':' + data.page_type } );
				history.replaceState( null, '', '?' + q.toString() + '#results' );
			} catch ( e ) {}
		} ).catch( function ( e ) {
			setBusy( false );
			showError( e.message );
			errorBox.scrollIntoView( { block: 'center' } );
		} );
	} );

	/* ---------- Rendering ---------- */

	function badge( id ) {
		var src = badgeTpl && badgeTpl.content.querySelector( '[data-badge="' + id + '"]' );
		return src ? src.firstElementChild.cloneNode( true ) : el( 'span', 'exm-badge', id );
	}

	function statusChip( s ) {
		var info = STATUS[ s ] || STATUS.error;
		var chip = el( 'span', 'exm-status exm-status--' + s );
		chip.appendChild( el( 'span', 'exm-status__icon', info.icon ) ).setAttribute( 'aria-hidden', 'true' );
		chip.appendChild( el( 'span', '', info.label ) );
		return chip;
	}

	function item( it ) {
		var li = el( 'li', 'exm-result exm-result--' + it.status );
		li.dataset.status = it.status;
		var head = el( 'div', 'exm-result__head' );
		if ( it.number ) {
			head.appendChild( el( 'span', 'exm-result__num', String( it.number ) ) );
		}
		head.appendChild( el( 'span', 'exm-result__title', it.element ) );
		head.appendChild( statusChip( it.status ) );
		head.appendChild( badge( it.badge ) );
		li.appendChild( head );
		if ( it.found ) {
			var f = el( 'p', 'exm-result__found' );
			f.appendChild( el( 'span', 'exm-result__k', 'Found: ' ) );
			f.appendChild( document.createTextNode( it.found ) );
			li.appendChild( f );
		}
		if ( it.message ) {
			li.appendChild( el( 'p', 'exm-result__msg', it.message ) );
		}
		if ( it.status === 'manual' && it.steps && it.steps.length ) {
			var how = el( 'div', 'exm-result__steps' );
			how.appendChild( el( 'p', 'exm-result__k', 'How to check it' ) );
			it.steps.forEach( function ( s ) {
				how.appendChild( el( 'p', '', s ) );
			} );
			if ( it.checks && it.checks.length ) {
				var ul = el( 'ul', 'exm-chips' );
				it.checks.forEach( function ( c ) {
					if ( ! /^https?:\/\//.test( c.url ) ) {
						return;
					}
					var a = el( 'a', '', c.title );
					a.href = c.url;
					a.rel = 'noopener';
					var lic = el( 'li' );
					lic.appendChild( a );
					ul.appendChild( lic );
				} );
				how.appendChild( ul );
			}
			li.appendChild( how );
		}
		if ( it.link ) {
			var a = el( 'a', 'exm-result__link', 'See label ' + it.number + ' on the annotated example' );
			a.href = it.link;
			li.appendChild( a );
		}
		return li;
	}

	function render( d ) {
		var score = d.score === null || d.score === undefined ? '–' : d.score;
		$( '[data-r="score"]', report ).textContent = String( score );
		$( '[data-r="score-sr"]', report ).textContent = ': score ' + score + ' out of 100';
		var ring = $( '[data-r="ring"]', report );
		var circ = 326.7;
		ring.style.strokeDashoffset = String( circ - ( circ * ( +score || 0 ) ) / 100 );
		$( '[data-r="kind"]', report ).textContent = d.sector_name + ' · ' + d.page_name;
		var link = $( '[data-r="url"]', report );
		link.textContent = d.final_url;
		link.href = /^https?:\/\//.test( d.final_url ) ? d.final_url : '#';

		var counts = $( '[data-r="counts"]', report );
		counts.textContent = '';
		[ 'pass', 'warn', 'fail', 'manual' ].forEach( function ( k ) {
			var li = el( 'li', 'exm-count-pill exm-count-pill--' + k );
			li.appendChild( el( 'b', '', String( d.counts[ k ] || 0 ) ) );
			li.appendChild( document.createTextNode( ' ' + ( k === 'pass' ? 'passed' : k === 'warn' ? 'warnings' : k === 'fail' ? 'failed' : 'manual' ) ) );
			counts.appendChild( li );
		} );
		var when = new Date( d.checked_at );
		$( '[data-r="meta"]', report ).textContent = 'Checked ' + ( isNaN( when ) ? '' : when.toLocaleString( 'en-GB', { dateStyle: 'medium', timeStyle: 'short' } ) ) + ( d.cached ? ' (saved result, up to 24 hours old)' : '' ) + ( d.page_title ? ' · ' + d.page_title : '' );
		var ex = $( '[data-r="example"]', report );
		ex.href = d.example_url;

		var labels = $( '[data-r="labels"]', report );
		var tech = $( '[data-r="tech"]', report );
		labels.textContent = '';
		tech.textContent = '';
		d.items.forEach( function ( it ) {
			( it.kind === 'label' ? labels : tech ).appendChild( item( it ) );
		} );
		setFilter( 'all' );
		report.hidden = false;
		report.focus( { preventScroll: true } );
		report.scrollIntoView( { behavior: matchMedia( '(prefers-reduced-motion: reduce)' ).matches ? 'auto' : 'smooth', block: 'start' } );
	}

	/* ---------- Filters ---------- */

	function setFilter( f ) {
		report.querySelectorAll( '[data-filter]' ).forEach( function ( b ) {
			var on = b.dataset.filter === f;
			b.classList.toggle( 'is-on', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		report.querySelectorAll( '.exm-result' ).forEach( function ( li ) {
			li.hidden = f !== 'all' && li.dataset.status !== f;
		} );
	}
	report.querySelectorAll( '[data-filter]' ).forEach( function ( b ) {
		b.addEventListener( 'click', function () {
			setFilter( b.dataset.filter );
		} );
	} );

	/* ---------- Copy and print ---------- */

	function summary( d ) {
		var lines = [
			'URL Assessor report (Alugence)',
			d.final_url,
			d.sector_name + ' · ' + d.page_name + ' · Score ' + d.score + '/100',
			d.counts.pass + ' passed, ' + d.counts.warn + ' warnings, ' + d.counts.fail + ' failed, ' + d.counts.manual + ' manual checks',
			''
		];
		var order = { fail: 0, warn: 1, pass: 2, info: 3, manual: 4, error: 5 };
		d.items.slice().sort( function ( a, b ) {
			return order[ a.status ] - order[ b.status ];
		} ).forEach( function ( it ) {
			if ( it.status === 'manual' ) {
				return;
			}
			lines.push( '[' + ( STATUS[ it.status ] || STATUS.error ).label.toUpperCase() + '] ' + ( it.number ? '#' + it.number + ' ' : '' ) + it.element + ( it.found ? ' — ' + it.found : '' ) );
		} );
		lines.push( '', 'Manual checks: ' + d.items.filter( function ( it ) {
			return it.status === 'manual';
		} ).map( function ( it ) {
			return '#' + it.number + ' ' + it.element;
		} ).join( '; ' ) );
		lines.push( '', 'Full report: ' + location.href.split( '#' )[ 0 ] );
		return lines.join( '\n' );
	}

	$( '[data-assess-copy]' ).addEventListener( 'click', function () {
		if ( ! current ) {
			return;
		}
		var text = summary( current );
		var done = function () {
			$( '[data-assess-copied]' ).textContent = 'Summary copied.';
		};
		if ( navigator.clipboard && navigator.clipboard.writeText ) {
			navigator.clipboard.writeText( text ).then( done, function () {
				fallbackCopy( text );
				done();
			} );
		} else {
			fallbackCopy( text );
			done();
		}
	} );

	function fallbackCopy( text ) {
		var ta = el( 'textarea' );
		ta.value = text;
		ta.setAttribute( 'readonly', '' );
		ta.style.position = 'fixed';
		ta.style.opacity = '0';
		document.body.appendChild( ta );
		ta.select();
		try {
			document.execCommand( 'copy' );
		} catch ( e ) {}
		ta.remove();
	}

	$( '[data-assess-print]' ).addEventListener( 'click', function () {
		setFilter( 'all' );
		document.querySelectorAll( '.exm-score-method' ).forEach( function ( d ) {
			d.open = true;
		} );
		window.print();
	} );

	/* ---------- Email-gated report (only when a CRM is connected) ---------- */

	var lead = $( '[data-assess-lead]' );
	if ( lead ) {
		lead.addEventListener( 'submit', function ( ev ) {
			ev.preventDefault();
			var msg = $( '[data-lead-msg]', lead );
			if ( ! current ) {
				return;
			}
			if ( ! lead.email.checkValidity() || ! lead.consent.checked ) {
				msg.textContent = 'Enter your email and tick the box.';
				return;
			}
			msg.textContent = 'Sending…';
			post( '/lead', {
				email: lead.email.value,
				name: lead.name.value,
				consent: lead.consent.checked ? 1 : 0,
				report_key: current.report_key,
				website: lead.website.value
			} ).then( function () {
				msg.textContent = 'Thanks. We’ll email your report shortly.';
				lead.querySelector( 'button' ).disabled = true;
			} ).catch( function ( e ) {
				msg.textContent = e.message;
			} );
		} );
	}

	/* ---------- Pre-fill from ?url=&type= ---------- */

	try {
		var params = new URLSearchParams( location.search );
		if ( params.get( 'url' ) ) {
			urlInput.value = params.get( 'url' );
			if ( params.get( 'type' ) && typeSel.querySelector( 'option[value="' + params.get( 'type' ).replace( /[^a-z:]/g, '' ) + '"]' ) ) {
				typeSel.value = params.get( 'type' ).replace( /[^a-z:]/g, '' );
			}
			if ( location.hash === '#results' ) {
				form.requestSubmit ? form.requestSubmit() : form.dispatchEvent( new Event( 'submit', { cancelable: true } ) );
			}
		}
	} catch ( e ) {}
}() );
