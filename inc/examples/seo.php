<?php
/**
 * Optimised Page Examples — SEO for the section itself.
 *
 * Titles, meta descriptions, canonical, Open Graph type, breadcrumb trail
 * (consumed by the theme's breadcrumb partial and BreadcrumbList JSON-LD in
 * inc/seo.php) and per-view JSON-LD: CollectionPage (hub, sectors), FAQPage
 * (hub, matching the visible FAQs), WebPage (example pages) and
 * WebApplication (assessor).
 *
 * No Product / Offer / Review / SoftwareApplication JSON-LD is emitted for the
 * fictional brands: that markup is shown in visible "Example markup" panels.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Title + description for the current view.
 *
 * @return array{title:string,description:string}
 */
function tf_ex_meta() {
	$ctx = tf_ex_context();
	if ( ! $ctx ) {
		return array( 'title' => '', 'description' => '' );
	}
	$stats = tf_ex_stats();
	switch ( $ctx['view'] ) {
		case 'hub':
			return array(
				'title'       => __( 'Optimised Page Examples for SEO & AI Search | Alugence', 'thinkfurther' ),
				'description' => sprintf(
					/* translators: 1: pages, 2: labels */
					__( '%1$d annotated example pages and %2$d labelled elements showing SEO, AI search and AI agent best practice, with official sources and checks.', 'thinkfurther' ),
					$stats['pages'],
					$stats['labels']
				),
			);
		case 'assess':
			return array(
				'title'       => __( 'URL Assessor: Check a Page for SEO & AI Search | Alugence', 'thinkfurther' ),
				'description' => __( 'Enter a URL and check it against the SEO, AI search and AI agent recommendations for its page type, with a weighted score and manual checks.', 'thinkfurther' ),
			);
		case 'sector':
			$s = $ctx['sector'];
			return array(
				/* translators: %s sector name */
				'title'       => sprintf( __( '%s Page Examples for SEO & AI Search | Alugence', 'thinkfurther' ), $s['name'] ),
				'description' => sprintf(
					/* translators: 1: page count, 2: sector, 3: brand, 4: what */
					__( '%1$d annotated %2$s page examples from %3$s, %4$s (fictional), with SEO and AI search recommendations, sources and checks.', 'thinkfurther' ),
					count( $s['pages'] ),
					strtolower( $s['name'] ),
					$s['brand'],
					$s['what']
				),
			);
		case 'page':
			$p = $ctx['page'];
			$s = $ctx['sector'];
			$desc = sprintf(
				/* translators: 1: label count, 2: page type */
				__( '%1$d labelled elements on a fictional %2$s example: ', 'thinkfurther' ),
				$p['label_count'],
				strtolower( $p['title'] )
			);
			return array(
				/* translators: 1: page title, 2: sector */
				'title'       => sprintf( __( '%1$s Example (%2$s): SEO & AI Search | Alugence', 'thinkfurther' ), $p['title'], $s['name'] ),
				'description' => tf_ex_trim( $desc . lcfirst( $p['summary'] ), 155 ),
			);
	}
	return array( 'title' => '', 'description' => '' );
}

/**
 * Trim to a maximum length on a word boundary.
 *
 * @param string $text Text.
 * @param int    $max  Max characters.
 * @return string
 */
function tf_ex_trim( $text, $max ) {
	if ( mb_strlen( $text ) <= $max ) {
		return $text;
	}
	$cut = mb_substr( $text, 0, $max - 1 );
	$cut = preg_replace( '/[\s,;:]+\S*$/u', '', $cut );
	return rtrim( $cut, ' ,;:.' ) . '…';
}

/**
 * Breadcrumb trail for examples routes (array of [label, url]).
 *
 * @return array
 */
function tf_ex_breadcrumb_trail() {
	$ctx = tf_ex_context();
	if ( ! $ctx || '404' === $ctx['view'] ) {
		return array();
	}
	$trail = array(
		array( __( 'Home', 'thinkfurther' ), home_url( '/' ) ),
		array( __( 'Resources', 'thinkfurther' ), home_url( '/resources/' ) ),
	);
	if ( 'hub' === $ctx['view'] ) {
		$trail[] = array( __( 'Optimised page examples', 'thinkfurther' ), '' );
		return $trail;
	}
	$trail[] = array( __( 'Optimised page examples', 'thinkfurther' ), tf_ex_url() );
	if ( 'assess' === $ctx['view'] ) {
		$trail[] = array( __( 'URL Assessor', 'thinkfurther' ), '' );
	} elseif ( 'sector' === $ctx['view'] ) {
		$trail[] = array( $ctx['sector']['name'], '' );
	} else {
		$trail[] = array( $ctx['sector']['name'], tf_ex_url( $ctx['sector']['id'] ) );
		$trail[] = array( $ctx['page']['title'], '' );
	}
	return $trail;
}

/**
 * Canonical link + robots for examples routes.
 */
function tf_ex_head() {
	if ( ! tf_ex_is_route() || tf_seo_plugin_active() ) {
		return;
	}
	printf( '<link rel="canonical" href="%s">' . "\n", esc_url( tf_ex_canonical_url() ) );
}
add_action( 'wp_head', 'tf_ex_head', 3 );

/**
 * Index, follow with large previews on examples routes.
 *
 * @param array $robots Directives.
 * @return array
 */
function tf_ex_robots( $robots ) {
	if ( tf_ex_is_route() ) {
		unset( $robots['noindex'] );
		$robots['max-image-preview'] = 'large';
	}
	return $robots;
}
add_filter( 'wp_robots', 'tf_ex_robots', 20 );

/**
 * JSON-LD for the current examples view.
 */
function tf_ex_structured_data() {
	if ( ! tf_ex_is_route() || tf_seo_plugin_active() ) {
		return;
	}
	$ctx  = tf_ex_context();
	$meta = tf_ex_meta();
	$url  = tf_ex_canonical_url();
	$base = array(
		'@context'   => 'https://schema.org',
		'@id'        => $url . '#webpage',
		'url'        => $url,
		'name'       => $meta['title'],
		'description'=> $meta['description'],
		'inLanguage' => 'en-GB',
		'isPartOf'   => array( '@id' => home_url( '/#website' ) ),
		'publisher'  => array( '@id' => home_url( '/#organization' ) ),
		'isBasedOn'  => array(
			'@type'   => 'CreativeWork',
			'name'    => 'SEOFOMO Optimized Pages Examples',
			'url'     => 'https://examples.seofomo.co/',
			'author'  => array( '@type' => 'Person', 'name' => 'Aleyda Solis', 'url' => 'https://www.aleydasolis.com/en/' ),
			'license' => 'https://creativecommons.org/licenses/by/4.0/',
		),
		'license'    => 'https://creativecommons.org/licenses/by/4.0/',
	);

	if ( 'hub' === $ctx['view'] || 'sector' === $ctx['view'] ) {
		$items = array();
		$pos   = 0;
		if ( 'hub' === $ctx['view'] ) {
			foreach ( tf_ex_sectors() as $s ) {
				$items[] = array( '@type' => 'ListItem', 'position' => ++$pos, 'name' => $s['name'] . ' examples', 'url' => tf_ex_url( $s['id'] ) );
			}
		} else {
			foreach ( $ctx['sector']['pages'] as $p ) {
				$items[] = array( '@type' => 'ListItem', 'position' => ++$pos, 'name' => $p['title'] . ' example', 'url' => tf_ex_url( $ctx['sector']['id'], $p['slug'] ) );
			}
		}
		tf_jsonld(
			array_merge(
				$base,
				array(
					'@type'      => 'CollectionPage',
					'mainEntity' => array( '@type' => 'ItemList', 'itemListElement' => $items ),
				)
			)
		);
	}

	if ( 'hub' === $ctx['view'] ) {
		$faq = array( '@context' => 'https://schema.org', '@type' => 'FAQPage', 'mainEntity' => array() );
		foreach ( tf_ex_hub()['faqs'] as $f ) {
			$faq['mainEntity'][] = array(
				'@type'          => 'Question',
				'name'           => $f['q'],
				'acceptedAnswer' => array( '@type' => 'Answer', 'text' => wp_strip_all_tags( tf_ex_faq_html( $f['a_html'] ) ) ),
			);
		}
		tf_jsonld( $faq );
	}

	if ( 'page' === $ctx['view'] ) {
		$p = $ctx['page'];
		tf_jsonld(
			array_merge(
				$base,
				array(
					'@type'    => 'WebPage',
					'about'    => array(
						'@type' => 'Thing',
						'name'  => $p['title'] . ' optimisation for SEO and AI search',
					),
					'isPartOf' => array( '@id' => tf_ex_url() . '#webpage' ),
					'mentions' => array(
						'@type'       => 'CreativeWork',
						'name'        => $p['brand']['name'] . ' (fictional example brand)',
						'description' => 'Fictional brand used for illustration only; not a real business.',
					),
				)
			)
		);
	}

	if ( 'assess' === $ctx['view'] ) {
		tf_jsonld(
			array(
				'@context'            => 'https://schema.org',
				'@type'               => 'WebApplication',
				'name'                => 'Alugence URL Assessor',
				'url'                 => $url,
				'applicationCategory' => 'BusinessApplication',
				'operatingSystem'     => 'Any (web browser)',
				'isAccessibleForFree' => true,
				'offers'              => array( '@type' => 'Offer', 'price' => '0', 'priceCurrency' => 'GBP' ),
				'publisher'           => array( '@id' => home_url( '/#organization' ) ),
			)
		);
	}
}
add_action( 'wp_head', 'tf_ex_structured_data', 7 );

/**
 * Lines for /llms.txt.
 *
 * @param array $lines Lines.
 * @return array
 */
function tf_ex_llms_lines( $lines ) {
	$lines[] = '## Optimised page examples (SEO, AI search and AI agents)';
	$lines[] = '';
	$lines[] = sprintf( '- [Optimised page examples](%s): annotated fictional example pages with sourced recommendations (adapted from SEOFOMO Optimized Pages Examples by Aleyda Solis, CC BY 4.0).', tf_ex_url() );
	foreach ( tf_ex_sectors() as $s ) {
		$lines[] = sprintf( '- [%s examples](%s): %s', $s['name'], tf_ex_url( $s['id'] ), $s['what'] );
	}
	$lines[] = sprintf( '- [URL Assessor](%s): check a URL against the recommendations for its page type.', tf_ex_assess_url() );
	$lines[] = '';
	return $lines;
}
add_filter( 'tf_llms_lines', 'tf_ex_llms_lines' );
