<?php
/**
 * URL Assessor: REST endpoints.
 *
 *   POST /wp-json/alugence/v1/assess         { url, sector, page_type, website (honeypot) }
 *   POST /wp-json/alugence/v1/assess/detect  { url }          → suggested sector + page type
 *   POST /wp-json/alugence/v1/assess/lead    { email, name, report_key, consent }
 *
 * All need the X-WP-Nonce header ("wp_rest"), which the assessor page prints.
 * Fetches are rate-limited per IP (10 an hour by default, filter
 * `tf_assess_rate_limit`). Reports are cached per URL and page type for 24 hours.
 *
 * CRM hook: connect your CRM with
 *   add_filter( 'tf_assess_lead_submitted', function ( $handled, $lead, $report ) { … return true; }, 10, 3 );
 * Nothing is stored or sent unless something hooks into that filter.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

add_action(
	'rest_api_init',
	function () {
		$base = array(
			'methods'             => 'POST',
			'permission_callback' => 'tf_assess_permission',
		);
		register_rest_route( 'alugence/v1', '/assess', $base + array( 'callback' => 'tf_assess_rest_run' ) );
		register_rest_route( 'alugence/v1', '/assess/detect', $base + array( 'callback' => 'tf_assess_rest_detect' ) );
		register_rest_route( 'alugence/v1', '/assess/lead', $base + array( 'callback' => 'tf_assess_rest_lead' ) );
	}
);

/** Public tool, but only from our own page: require the REST nonce. */
function tf_assess_permission( WP_REST_Request $request ) {
	$nonce = $request->get_header( 'x_wp_nonce' );
	if ( ! $nonce || ! wp_verify_nonce( $nonce, 'wp_rest' ) ) {
		return new WP_Error( 'tf_assess_nonce', __( 'Your session has expired. Reload the page and try again.', 'thinkfurther' ), array( 'status' => 403 ) );
	}
	return true;
}

/**
 * Client IP for rate limiting. REMOTE_ADDR by default; if the site is behind a
 * proxy or CDN you trust, return the forwarded address with the
 * `tf_assess_client_ip` filter (forwarded headers can be faked otherwise).
 */
function tf_assess_client_ip() {
	$ip = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '0.0.0.0';
	return (string) apply_filters( 'tf_assess_client_ip', $ip );
}

/** Records one fetch for this IP; false when the hourly limit is reached. */
function tf_assess_rate_ok() {
	$limit = (int) apply_filters( 'tf_assess_rate_limit', 10 );
	$key   = 'tf_assess_rl_' . md5( tf_assess_client_ip() . wp_salt( 'nonce' ) );
	$now   = time();
	$hits  = array_filter( (array) get_transient( $key ), function ( $t ) use ( $now ) {
		return $t > $now - HOUR_IN_SECONDS;
	} );
	if ( count( $hits ) >= $limit ) {
		return false;
	}
	$hits[] = $now;
	set_transient( $key, array_values( $hits ), HOUR_IN_SECONDS );
	return true;
}

/** Page types the assessor knows: sector => [ page_type => examples page ]. */
function tf_assess_page_types() {
	$out = array();
	foreach ( tf_ex_sectors() as $sector ) {
		foreach ( $sector['pages'] as $p ) {
			$out[ $sector['id'] ][ $p['page_type'] ] = $p;
		}
	}
	return $out;
}

function tf_assess_normalise_url( $url ) {
	$url = esc_url_raw( trim( (string) $url ), array( 'http', 'https' ) );
	return preg_replace( '/#.*$/', '', $url );
}

/**
 * The fetched bundle for a URL: from the short-lived cache, or fetched now.
 *
 * @return array|WP_Error
 */
function tf_assess_get_bundle( $url ) {
	$key    = 'tf_assess_b_' . md5( $url );
	$cached = get_transient( $key );
	if ( is_array( $cached ) ) {
		return $cached;
	}
	if ( ! tf_assess_rate_ok() ) {
		return new WP_Error( 'tf_assess_rate', __( 'You\'ve reached the limit of 10 checks an hour. Please try again later.', 'thinkfurther' ), array( 'status' => 429 ) );
	}
	$bundle = tf_assess_build_bundle( $url );
	if ( is_wp_error( $bundle ) ) {
		return $bundle;
	}
	$bundle['fetched_at'] = gmdate( 'c' );
	if ( strlen( $bundle['body'] ) < 1572864 ) {
		set_transient( $key, $bundle, 15 * MINUTE_IN_SECONDS );
	}
	return $bundle;
}

function tf_assess_honeypot( WP_REST_Request $request ) {
	return '' !== trim( (string) $request->get_param( 'website' ) );
}

function tf_assess_rest_detect( WP_REST_Request $request ) {
	if ( tf_assess_honeypot( $request ) ) {
		return new WP_Error( 'tf_assess_bad', __( 'Something went wrong. Please try again.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	$url    = tf_assess_normalise_url( $request->get_param( 'url' ) );
	$bundle = tf_assess_get_bundle( $url );
	if ( is_wp_error( $bundle ) ) {
		return tf_assess_error( $bundle );
	}
	$ctx = new Tf_Assess_Context( $bundle );
	$s   = tf_assess_detect( $ctx );
	return rest_ensure_response(
		array(
			'url'       => $bundle['final_url'],
			'sector'    => $s['sector'],
			'page_type' => $s['page_type'],
			'signals'   => $s['signals'],
			'title'     => (string) $ctx->title(),
		)
	);
}

function tf_assess_rest_run( WP_REST_Request $request ) {
	if ( tf_assess_honeypot( $request ) ) {
		return new WP_Error( 'tf_assess_bad', __( 'Something went wrong. Please try again.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	$url    = tf_assess_normalise_url( $request->get_param( 'url' ) );
	$sector = sanitize_key( (string) $request->get_param( 'sector' ) );
	$type   = sanitize_key( (string) $request->get_param( 'page_type' ) );
	$types  = tf_assess_page_types();
	if ( ! isset( $types[ $sector ][ $type ] ) ) {
		return new WP_Error( 'tf_assess_type', __( 'Choose a sector and page type.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	if ( '' === $url ) {
		return new WP_Error( 'tf_assess_url', __( 'Enter the URL of the page you want to check.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	$report_key = md5( $url . '|' . $sector . '|' . $type );
	$cached     = get_transient( 'tf_assess_r_' . $report_key );
	if ( is_array( $cached ) ) {
		$cached['cached'] = true;
		return rest_ensure_response( $cached );
	}
	$bundle = tf_assess_get_bundle( $url );
	if ( is_wp_error( $bundle ) ) {
		return tf_assess_error( $bundle );
	}
	$info = $types[ $sector ][ $type ];
	$page = tf_ex_page( $sector, $info['slug'] );
	$ctx  = new Tf_Assess_Context( $bundle, $sector, $type );
	$run  = Tf_Assess_Registry::run( $ctx, $page );

	$example = tf_ex_url( $sector, $info['slug'] );
	foreach ( $run['items'] as &$it ) {
		$it['link'] = 'label' === $it['kind'] ? $example . '#label-' . $it['number'] : '';
	}
	unset( $it );

	$report = array(
		'report_key'  => $report_key,
		'url'         => $bundle['url'],
		'final_url'   => $bundle['final_url'],
		'page_title'  => Tf_Assess_Context::cut( (string) $ctx->title(), 120 ),
		'sector'      => $sector,
		'sector_name' => tf_ex_sector( $sector )['name'],
		'page_type'   => $type,
		'page_name'   => $info['title'],
		'example_url' => $example,
		'score'       => $run['score'],
		'counts'      => $run['counts'],
		'items'       => $run['items'],
		'checked_at'  => isset( $bundle['fetched_at'] ) ? $bundle['fetched_at'] : gmdate( 'c' ),
		'cached'      => false,
	);
	$report = apply_filters( 'tf_assess_report', $report, $ctx );
	set_transient( 'tf_assess_r_' . $report_key, $report, DAY_IN_SECONDS );
	return rest_ensure_response( $report );
}

/**
 * Email-gated full report. Hand the lead to your CRM with the
 * `tf_assess_lead_submitted` filter; return true once it's handled.
 */
function tf_assess_rest_lead( WP_REST_Request $request ) {
	if ( tf_assess_honeypot( $request ) ) {
		return rest_ensure_response( array( 'ok' => true ) );
	}
	$email = sanitize_email( (string) $request->get_param( 'email' ) );
	if ( ! is_email( $email ) ) {
		return new WP_Error( 'tf_assess_email', __( 'Enter a valid email address.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	if ( ! $request->get_param( 'consent' ) ) {
		return new WP_Error( 'tf_assess_consent', __( 'Please confirm we can email you the report.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	$key    = preg_replace( '/[^a-f0-9]/', '', (string) $request->get_param( 'report_key' ) );
	$report = $key ? get_transient( 'tf_assess_r_' . $key ) : false;
	if ( ! is_array( $report ) ) {
		return new WP_Error( 'tf_assess_report', __( 'That report has expired. Run the check again.', 'thinkfurther' ), array( 'status' => 404 ) );
	}
	$lead = array(
		'email'      => $email,
		'name'       => sanitize_text_field( (string) $request->get_param( 'name' ) ),
		'url'        => $report['final_url'],
		'page_type'  => $report['sector'] . '-' . $report['page_type'],
		'score'      => $report['score'],
		'consent'    => true,
		'created_at' => gmdate( 'c' ),
	);
	$handled = (bool) apply_filters( 'tf_assess_lead_submitted', false, $lead, $report );
	return rest_ensure_response( array( 'ok' => true, 'handled' => $handled ) );
}

function tf_assess_error( WP_Error $e ) {
	$data = $e->get_error_data();
	if ( ! is_array( $data ) || empty( $data['status'] ) ) {
		$e->add_data( array( 'status' => 422 ) );
	}
	return $e;
}
