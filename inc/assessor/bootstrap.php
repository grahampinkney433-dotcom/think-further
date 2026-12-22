<?php
/**
 * URL Assessor: module bootstrap.
 *
 * Checks a visitor's page against the recommendations for the matching
 * example page type. See inc/assessor/rest.php for the endpoints and the
 * CRM filter, and inc/assessor/checks/ for the check library.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require TF_THEME_DIR . '/inc/assessor/class-robots.php';
require TF_THEME_DIR . '/inc/assessor/class-context.php';
require TF_THEME_DIR . '/inc/assessor/class-check.php';
require TF_THEME_DIR . '/inc/assessor/class-registry.php';
require TF_THEME_DIR . '/inc/assessor/agents.php';
require TF_THEME_DIR . '/inc/assessor/detect.php';
require TF_THEME_DIR . '/inc/assessor/fetcher.php';
require TF_THEME_DIR . '/inc/assessor/rest.php';

/**
 * Assets for the assessor page.
 */
function tf_assess_enqueue() {
	if ( ! function_exists( 'tf_ex_is_route' ) || ! tf_ex_is_route() ) {
		return;
	}
	$ctx = tf_ex_context();
	if ( 'assess' !== $ctx['view'] ) {
		return;
	}
	wp_enqueue_script( 'tf-assessor', TF_THEME_URI . '/assets/js/assessor.js', array(), TF_THEME_VERSION, array( 'strategy' => 'defer' ) );
	wp_localize_script(
		'tf-assessor',
		'TF_ASSESS',
		array(
			'endpoint' => esc_url_raw( rest_url( 'alugence/v1/assess' ) ),
			'nonce'    => wp_create_nonce( 'wp_rest' ),
			'types'    => tf_assess_page_types_for_js(),
			'leadOn'   => (bool) has_filter( 'tf_assess_lead_submitted' ),
		)
	);
}
add_action( 'wp_enqueue_scripts', 'tf_assess_enqueue', 21 );

function tf_assess_page_types_for_js() {
	$out = array();
	foreach ( tf_ex_sectors() as $s ) {
		$pages = array();
		foreach ( $s['pages'] as $p ) {
			$pages[] = array( 'type' => $p['page_type'], 'title' => $p['title'], 'labels' => $p['labels'] );
		}
		$out[] = array( 'id' => $s['id'], 'name' => $s['name'], 'pages' => $pages );
	}
	return $out;
}

/** REST responses from the assessor should never be cached by proxies. */
add_filter(
	'rest_post_dispatch',
	function ( $response, $server, $request ) {
		if ( 0 === strpos( $request->get_route(), '/alugence/v1/assess' ) && $response instanceof WP_HTTP_Response ) {
			$response->header( 'Cache-Control', 'no-store' );
			$response->header( 'X-Robots-Tag', 'noindex' );
		}
		return $response;
	},
	10,
	3
);
