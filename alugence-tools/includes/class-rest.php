<?php
/**
 * REST plumbing shared by every tool: nonces, no-store headers and errors.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_Rest {

	const NS     = 'alugence-tools/v1';
	const ACTION = 'alugence_tools_rest';

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
		add_filter( 'rest_post_dispatch', array( __CLASS__, 'no_store' ), 10, 3 );
	}

	public static function routes() {
		// Fetched at runtime, because a cached page would carry a stale nonce.
		// A separate action from wp_rest, so signed-in editors aren't rejected.
		register_rest_route(
			self::NS,
			'/nonce',
			array(
				'methods'             => 'GET',
				'permission_callback' => '__return_true',
				'callback'            => function () {
					return array( 'nonce' => wp_create_nonce( self::ACTION ) );
				},
			)
		);
	}

	/** Register a nonce-protected route. */
	public static function route( $path, $method, $callback, $tool = '' ) {
		register_rest_route(
			self::NS,
			$path,
			array(
				'methods'             => $method,
				'callback'            => $callback,
				'permission_callback' => function ( WP_REST_Request $request ) use ( $tool ) {
					if ( ! wp_verify_nonce( (string) $request->get_header( 'X-Alugence-Nonce' ), self::ACTION ) ) {
						return self::error( 'nonce', 'This page has been open for a while. Please try again.', 403 );
					}
					if ( $tool && Alugence_Tools::unavailable_reason( $tool ) ) {
						return self::error( 'unavailable', "This tool isn't available right now.", 503 );
					}
					return true;
				},
			)
		);
	}

	public static function error( $code, $message, $status ) {
		return new WP_Error( 'alugence_' . $code, $message, array( 'status' => $status ) );
	}

	public static function cap_error() {
		return self::error( 'cap', "We've reached today's limit for free checks. Please try again tomorrow, or leave your details and we'll help.", 429 );
	}

	public static function visitor_limit_error() {
		return self::error( 'limit', "You've used today's free checks. Please come back tomorrow, or book a call and we'll go through it with you.", 429 );
	}

	/** Keep results and nonces out of every cache. */
	public static function no_store( $response, $server, $request ) {
		if ( 0 === strpos( $request->get_route(), '/' . self::NS ) && $response instanceof WP_HTTP_Response ) {
			$response->header( 'Cache-Control', 'no-store, private, max-age=0' );
			$response->header( 'X-Robots-Tag', 'noindex' );
			$response->header( 'Referrer-Policy', 'no-referrer' );
		}
		return $response;
	}
}
