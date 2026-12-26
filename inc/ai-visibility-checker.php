<?php
/**
 * AI Visibility Checker: the free snapshot.
 *
 * The check runs in the Alugence app. This file passes the visitor's request
 * to the app from the server, so the key never reaches a browser, and reads
 * back the short result. An email address is required. The app sends the full
 * result there, keeps the address in Platform admin, Leads, and records whether
 * the visitor ticked the separate box for tips and offers. This site stores
 * the brand and website only, never the email address.
 *
 * SETTINGS (environment variable, or a constant in wp-config.php)
 *  - SNAPSHOT_API_KEY       Same value as in the app. Without it the checker
 *                           says it is unavailable. It never shows sample data.
 *  - TF_TURNSTILE_SITE_KEY  Cloudflare Turnstile site key. Same widget as the app.
 *  - TF_AVC_IP_HEADER       Only if this site sits behind a proxy or CDN that sets
 *                           the visitor's address, e.g. HTTP_CF_CONNECTING_IP for
 *                           Cloudflare. A visitor can forge a header that nothing
 *                           sets, so name one only if your proxy overwrites it.
 *
 * LIMITS: the app allows three checks a day for each visitor and each website,
 * and has its own spending cap.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Read a setting from the environment, or from a wp-config.php constant.
 *
 * @param string $name Setting name.
 * @return string
 */
function tf_avc_setting( $name ) {
	$val = getenv( $name );
	if ( is_string( $val ) && '' !== trim( $val ) ) {
		return trim( $val );
	}
	return defined( $name ) ? trim( (string) constant( $name ) ) : '';
}

/** Countries the app covers. Keep in step with config/locations.json in the app. */
function tf_avc_countries() {
	return array(
		'GB' => 'United Kingdom', 'US' => 'United States', 'IE' => 'Ireland', 'AU' => 'Australia',
		'NZ' => 'New Zealand', 'CA' => 'Canada', 'DE' => 'Germany', 'FR' => 'France', 'ES' => 'Spain',
		'IT' => 'Italy', 'NL' => 'Netherlands', 'SE' => 'Sweden', 'DK' => 'Denmark', 'PL' => 'Poland',
		'PT' => 'Portugal', 'BR' => 'Brazil', 'MX' => 'Mexico', 'IN' => 'India', 'JP' => 'Japan',
		'SG' => 'Singapore', 'ZA' => 'South Africa', 'AE' => 'United Arab Emirates',
	);
}

/** The words beside the box for tips and offers. The app stores them with each yes, so change them only here. */
function tf_avc_consent_wording() {
	return __( 'Email me tips, news and offers from Alugence. I can stop them at any time.', 'thinkfurther' );
}

/** True when the checker can be offered. */
function tf_avc_ready() {
	return '' !== tf_avc_setting( 'SNAPSHOT_API_KEY' );
}

add_action(
	'rest_api_init',
	function () {
		// Public on purpose. The app checks for people, limits and spending.
		register_rest_route(
			'alugence/v1',
			'/visibility-check',
			array(
				'methods'             => 'POST',
				'callback'            => 'tf_avc_start',
				'permission_callback' => '__return_true',
			)
		);
		register_rest_route(
			'alugence/v1',
			'/visibility-check/(?P<token>snap_[A-Za-z0-9_-]{20,64})',
			array(
				'methods'             => 'GET',
				'callback'            => 'tf_avc_status',
				'permission_callback' => '__return_true',
			)
		);
	}
);

/** The one message for anything that is our fault. */
function tf_avc_unavailable() {
	return new WP_Error( 'tf_avc_unavailable', __( 'The checker is temporarily unavailable. Please try again later.', 'thinkfurther' ), array( 'status' => 503 ) );
}

/**
 * Text from the request, trimmed to a length.
 *
 * @param WP_REST_Request $request Request.
 * @param string          $name    Field.
 * @param int             $max     Longest allowed.
 * @return string
 */
function tf_avc_field( $request, $name, $max ) {
	$v = $request->get_param( $name );
	return is_scalar( $v ) ? mb_substr( sanitize_text_field( (string) $v ), 0, $max ) : '';
}

/**
 * Start a check.
 *
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response|WP_Error
 */
function tf_avc_start( WP_REST_Request $request ) {
	// Honeypot: people never see this field.
	if ( '' !== tf_avc_field( $request, 'company_url', 200 ) ) {
		return new WP_Error( 'tf_avc_spam', __( 'Request rejected.', 'thinkfurther' ), array( 'status' => 400 ) );
	}
	if ( ! tf_avc_ready() ) {
		return tf_avc_unavailable();
	}

	$utm = array();
	$raw = $request->get_param( 'utm' );
	foreach ( array( 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term' ) as $k ) {
		if ( is_array( $raw ) && ! empty( $raw[ $k ] ) && is_scalar( $raw[ $k ] ) ) {
			$utm[ $k ] = mb_substr( sanitize_text_field( (string) $raw[ $k ] ), 0, 100 );
		}
	}

	$body = array(
		'email'             => sanitize_email( tf_avc_field( $request, 'email', 254 ) ),
		'marketing_consent' => true === $request->get_param( 'marketing_consent' ),
		'consent_wording'   => tf_avc_consent_wording(),
		'brand'             => tf_avc_field( $request, 'brand', 120 ),
		'domain'            => tf_avc_field( $request, 'domain', 253 ),
		'sells'             => tf_avc_field( $request, 'sells', 80 ),
		'country'           => tf_avc_field( $request, 'country', 2 ),
		'turnstile_token'   => tf_avc_field( $request, 'turnstile_token', 4000 ),
		'visitor_ip'        => tf_avc_client_ip(),
		'utm'               => (object) $utm,
	);
	if ( '' === $body['brand'] || '' === $body['domain'] || '' === $body['sells'] ) {
		return new WP_Error( 'tf_avc_fields', __( 'Please fill in your brand, website and what you sell.', 'thinkfurther' ), array( 'status' => 422 ) );
	}
	if ( ! is_email( $body['email'] ) ) {
		return new WP_Error( 'tf_avc_email', __( 'Please enter a valid email address. We send the result there.', 'thinkfurther' ), array( 'status' => 422 ) );
	}
	if ( ! isset( tf_avc_countries()[ $body['country'] ] ) ) {
		$body['country'] = 'GB';
	}

	$res = wp_remote_post(
		tf_app_url( '/api/v1/snapshots' ),
		array(
			'timeout'     => 15,
			'redirection' => 0,
			'headers'     => array(
				'Authorization' => 'Bearer ' . tf_avc_setting( 'SNAPSHOT_API_KEY' ),
				'Content-Type'  => 'application/json',
			),
			'body'        => wp_json_encode( $body ),
		)
	);
	$out = tf_avc_read( $res );
	if ( is_wp_error( $out ) ) {
		return $out;
	}
	if ( empty( $out['token'] ) || empty( $out['signup_url'] ) || empty( $out['result_url'] ) ) {
		return tf_avc_unavailable();
	}
	tf_avc_log_check( $body['brand'], $body['domain'] );
	return tf_avc_reply(
		array(
			'token'      => $out['token'],
			'result_url' => esc_url_raw( $out['result_url'] ),
			'signup_url' => esc_url_raw( add_query_arg( array_map( 'rawurlencode', $utm ), $out['signup_url'] ) ),
		)
	);
}

/**
 * The short result, or how far the check has got.
 *
 * @param WP_REST_Request $request Request.
 * @return WP_REST_Response|WP_Error
 */
function tf_avc_status( WP_REST_Request $request ) {
	if ( ! tf_avc_ready() ) {
		return tf_avc_unavailable();
	}
	$token = $request['token'];
	$key   = 'tf_avc_' . md5( $token );
	$out   = get_transient( $key );
	if ( ! is_array( $out ) ) {
		$out = tf_avc_read( wp_remote_get( tf_app_url( '/api/v1/snapshots/' . $token ), array( 'timeout' => 10, 'redirection' => 0 ) ) );
		if ( is_wp_error( $out ) ) {
			return $out;
		}
		$out  = array(
			'status'    => isset( $out['status'] ) ? sanitize_key( $out['status'] ) : 'failed',
			'brand'     => isset( $out['brand'] ) ? sanitize_text_field( $out['brand'] ) : '',
			'score'     => isset( $out['score'] ) ? (int) $out['score'] : null,
			'mentioned' => isset( $out['mentioned'] ) ? (int) $out['mentioned'] : 0,
			'checked'   => isset( $out['checked'] ) ? (int) $out['checked'] : 0,
			'engines'   => isset( $out['engines'] ) && is_array( $out['engines'] ) ? array_map( 'sanitize_text_field', $out['engines'] ) : array(),
			'others'    => isset( $out['others'] ) && is_array( $out['others'] ) ? array_map( 'sanitize_text_field', array_slice( $out['others'], 0, 5 ) ) : array(),
		);
		$over = in_array( $out['status'], array( 'done', 'failed' ), true );
		set_transient( $key, $out, $over ? HOUR_IN_SECONDS : 2 );
	}
	return tf_avc_reply( $out );
}

/** A response that no cache should keep. */
function tf_avc_reply( $data ) {
	$r = rest_ensure_response( $data );
	$r->header( 'Cache-Control', 'no-store' );
	return $r;
}

/**
 * Read the app's reply. Its own messages are written for visitors, so those
 * about the form or the daily limit are passed on. Anything else is ours to
 * fix: it goes to the error log, and the visitor sees "unavailable".
 *
 * @param array|WP_Error $res Response.
 * @return array|WP_Error
 */
function tf_avc_read( $res ) {
	$code = is_wp_error( $res ) ? 0 : (int) wp_remote_retrieve_response_code( $res );
	$data = is_wp_error( $res ) ? null : json_decode( wp_remote_retrieve_body( $res ), true );
	if ( $code >= 200 && $code < 300 && is_array( $data ) ) {
		return $data;
	}
	if ( in_array( $code, array( 400, 404, 422, 429 ), true ) && ! empty( $data['error']['message'] ) ) {
		return new WP_Error( 'tf_avc_app', sanitize_text_field( $data['error']['message'] ), array( 'status' => $code ) );
	}
	// Never the key, the address or what the visitor typed.
	error_log( 'AI Visibility Checker: the app replied ' . ( is_wp_error( $res ) ? $res->get_error_code() : $code ) ); // phpcs:ignore WordPress.PHP.DevelopmentFunctions.error_log_error_log
	return tf_avc_unavailable();
}

/**
 * The visitor's address, used for the daily limit.
 *
 * @return string
 */
function tf_avc_client_ip() {
	$valid = function ( $v, $flags = 0 ) {
		return filter_var( trim( (string) $v ), FILTER_VALIDATE_IP, $flags );
	};
	$read  = function ( $k ) {
		return isset( $_SERVER[ $k ] ) ? sanitize_text_field( wp_unslash( $_SERVER[ $k ] ) ) : '';
	};

	$named = tf_avc_setting( 'TF_AVC_IP_HEADER' );
	if ( $named && $valid( explode( ',', $read( $named ) )[0] ) ) {
		return $valid( explode( ',', $read( $named ) )[0] );
	}
	$direct = $valid( $read( 'REMOTE_ADDR' ) );
	// A private address means our own proxy passed the request on. The last
	// entry is the one that proxy added; earlier ones come from the visitor.
	if ( $direct && ! $valid( $direct, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE ) ) {
		$chain = explode( ',', $read( 'HTTP_X_FORWARDED_FOR' ) );
		$last  = $valid( end( $chain ) );
		if ( $last ) {
			return $last;
		}
	}
	return $direct ? $direct : 'unknown';
}

/* ===========================================================================
 * Log: Tools → AI Visibility Log. Brand and website only. Older rows also
 * hold the email and IP address that the earlier checker asked for.
 * ========================================================================= */
function tf_avc_log_table() {
	global $wpdb;
	return $wpdb->prefix . 'tf_avc_log';
}

/** Create the log table (safe to re-run). */
function tf_avc_maybe_create_table() {
	global $wpdb;
	$table   = tf_avc_log_table();
	$charset = $wpdb->get_charset_collate();
	require_once ABSPATH . 'wp-admin/includes/upgrade.php';
	dbDelta(
		"CREATE TABLE {$table} (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			created_at DATETIME NOT NULL,
			email VARCHAR(191) NOT NULL DEFAULT '',
			brand VARCHAR(191) NOT NULL DEFAULT '',
			ip VARCHAR(64) NOT NULL DEFAULT '',
			score TINYINT UNSIGNED NOT NULL DEFAULT 0,
			summary TEXT NULL,
			PRIMARY KEY  (id),
			KEY created_at (created_at),
			KEY email (email),
			KEY ip (ip)
		) {$charset};"
	);
}
add_action( 'after_switch_theme', 'tf_avc_maybe_create_table' );

/** True when the log table is there. */
function tf_avc_has_table() {
	global $wpdb;
	return $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $wpdb->esc_like( tf_avc_log_table() ) ) ) === tf_avc_log_table();
}

/** Note that a check was started. */
function tf_avc_log_check( $brand, $domain ) {
	global $wpdb;
	if ( ! tf_avc_has_table() ) {
		tf_avc_maybe_create_table();
	}
	$wpdb->insert( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
		tf_avc_log_table(),
		array(
			'created_at' => current_time( 'mysql', true ),
			'brand'      => $brand,
			'summary'    => $domain,
		),
		array( '%s', '%s', '%s' )
	);
}

add_action(
	'admin_menu',
	function () {
		add_management_page(
			__( 'AI Visibility Log', 'thinkfurther' ),
			__( 'AI Visibility Log', 'thinkfurther' ),
			'manage_options',
			'tf-avc-log',
			'tf_avc_render_log_page'
		);
	}
);

function tf_avc_render_log_page() {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	global $wpdb;
	$table = tf_avc_log_table();
	$rows  = tf_avc_has_table() ? $wpdb->get_results( "SELECT * FROM {$table} ORDER BY created_at DESC LIMIT 200" ) : array(); // phpcs:ignore
	echo '<div class="wrap"><h1>' . esc_html__( 'AI Visibility Log', 'thinkfurther' ) . '</h1>';
	if ( ! tf_avc_ready() ) {
		echo '<div class="notice notice-warning inline"><p>' . esc_html__( 'The checker is off for visitors: set SNAPSHOT_API_KEY in wp-config.php, with the same value as in the app.', 'thinkfurther' ) . '</p></div>';
	}
	echo '<p>' . esc_html__( 'The last 200 checks. Email addresses, consent and trial status are in the app, under Platform admin, Leads.', 'thinkfurther' ) . '</p>';
	echo '<table class="widefat striped"><thead><tr>';
	foreach ( array( __( 'When (UTC)', 'thinkfurther' ), __( 'Brand', 'thinkfurther' ), __( 'Website or summary', 'thinkfurther' ), __( 'Email (older checks)', 'thinkfurther' ) ) as $h ) {
		echo '<th scope="col">' . esc_html( $h ) . '</th>';
	}
	echo '</tr></thead><tbody>';
	foreach ( $rows as $row ) {
		echo '<tr><td>' . esc_html( $row->created_at ) . '</td><td>' . esc_html( $row->brand ) . '</td><td>' . esc_html( (string) $row->summary ) . '</td><td>' . esc_html( $row->email ) . '</td></tr>';
	}
	if ( ! $rows ) {
		echo '<tr><td colspan="4">' . esc_html__( 'No checks yet.', 'thinkfurther' ) . '</td></tr>';
	}
	echo '</tbody></table></div>';
}
