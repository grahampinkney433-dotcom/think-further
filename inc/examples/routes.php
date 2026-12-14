<?php
/**
 * Optimised Page Examples — routes.
 *
 *   /examples/                    hub
 *   /examples/assess/             URL Assessor
 *   /examples/{sector}/           sector landing
 *   /examples/{sector}/{page}/    annotated example page
 *
 * Custom rewrite rules (no plugin). Rules are flushed on theme activation,
 * by Appearance → Theme Setup, and once automatically whenever
 * TF_EX_REWRITE_VERSION changes (WP Pusher deploys don't re-activate the
 * theme, so this keeps new routes working after a push).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'TF_EX_REWRITE_VERSION', '1' );

/**
 * Register rewrite rules.
 */
function tf_ex_rewrite_rules() {
	add_rewrite_rule( '^examples/?$', 'index.php?tf_ex=hub', 'top' );
	add_rewrite_rule( '^examples/assess/?$', 'index.php?tf_ex=assess', 'top' );
	add_rewrite_rule( '^examples/([a-z0-9-]+)/?$', 'index.php?tf_ex=sector&tf_ex_sector=$matches[1]', 'top' );
	add_rewrite_rule( '^examples/([a-z0-9-]+)/([a-z0-9-]+)/?$', 'index.php?tf_ex=page&tf_ex_sector=$matches[1]&tf_ex_page=$matches[2]', 'top' );
}
add_action( 'init', 'tf_ex_rewrite_rules' );

/**
 * Flush once when the rule set changes (cheap option check otherwise).
 */
function tf_ex_maybe_flush() {
	if ( get_option( 'tf_ex_rewrite_version' ) !== TF_EX_REWRITE_VERSION ) {
		flush_rewrite_rules( false );
		update_option( 'tf_ex_rewrite_version', TF_EX_REWRITE_VERSION, true );
	}
}
add_action( 'init', 'tf_ex_maybe_flush', 99 );

/**
 * Flush on theme activation.
 */
function tf_ex_flush_on_activate() {
	tf_ex_rewrite_rules();
	flush_rewrite_rules();
	update_option( 'tf_ex_rewrite_version', TF_EX_REWRITE_VERSION, true );
}
add_action( 'after_switch_theme', 'tf_ex_flush_on_activate' );

/**
 * Query vars.
 *
 * @param array $vars Vars.
 * @return array
 */
function tf_ex_query_vars( $vars ) {
	$vars[] = 'tf_ex';
	$vars[] = 'tf_ex_sector';
	$vars[] = 'tf_ex_page';
	return $vars;
}
add_filter( 'query_vars', 'tf_ex_query_vars' );

/**
 * Resolve the current examples view once per request.
 *
 * @return array|null { view: hub|assess|sector|page|404, sector?: array, page?: array }
 */
function tf_ex_context() {
	static $ctx = false;
	if ( false !== $ctx ) {
		return $ctx;
	}
	if ( ! did_action( 'parse_query' ) ) {
		return null; // Too early: don't cache a miss.
	}
	$view = get_query_var( 'tf_ex' );
	if ( ! $view ) {
		$ctx = null;
		return $ctx;
	}
	$ctx = array( 'view' => $view );
	if ( 'sector' === $view || 'page' === $view ) {
		$sector = tf_ex_sector( (string) get_query_var( 'tf_ex_sector' ) );
		if ( ! $sector ) {
			$ctx['view'] = '404';
			return $ctx;
		}
		$ctx['sector'] = $sector;
		if ( 'page' === $view ) {
			$page = tf_ex_page( $sector['id'], (string) get_query_var( 'tf_ex_page' ) );
			if ( ! $page ) {
				$ctx['view'] = '404';
				return $ctx;
			}
			$ctx['page'] = $page;
		}
	} elseif ( ! in_array( $view, array( 'hub', 'assess' ), true ) ) {
		$ctx['view'] = '404';
	}
	return $ctx;
}

/**
 * True on any (valid) examples route.
 *
 * @return bool
 */
function tf_ex_is_route() {
	$ctx = tf_ex_context();
	return $ctx && '404' !== $ctx['view'];
}

/**
 * Keep the main query light and the conditional tags honest.
 *
 * @param WP_Query $q Query.
 */
function tf_ex_pre_get_posts( $q ) {
	if ( is_admin() || ! $q->is_main_query() || ! $q->get( 'tf_ex' ) ) {
		return;
	}
	$q->is_home       = false;
	$q->is_archive    = false;
	$q->is_posts_page = false;
	$q->set( 'posts_per_page', 1 );
	$q->set( 'no_found_rows', true );
}
add_action( 'pre_get_posts', 'tf_ex_pre_get_posts' );

/**
 * Skip the posts query entirely on our routes.
 *
 * @param array|null $posts Pre-empted posts.
 * @param WP_Query   $q     Query.
 * @return array|null
 */
function tf_ex_posts_pre_query( $posts, $q ) {
	if ( $q->is_main_query() && $q->get( 'tf_ex' ) ) {
		return array();
	}
	return $posts;
}
add_filter( 'posts_pre_query', 'tf_ex_posts_pre_query', 10, 2 );

/**
 * 404 for unknown sectors/pages; correct status for valid routes.
 */
function tf_ex_template_redirect() {
	$ctx = tf_ex_context();
	if ( ! $ctx ) {
		return;
	}
	global $wp_query;
	if ( '404' === $ctx['view'] ) {
		$wp_query->set_404();
		status_header( 404 );
		nocache_headers();
		return;
	}
	$wp_query->is_404 = false;
	status_header( 200 );

	// Enforce the trailing-slash canonical form.
	$path = isset( $_SERVER['REQUEST_URI'] ) ? (string) wp_parse_url( wp_unslash( $_SERVER['REQUEST_URI'] ), PHP_URL_PATH ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized
	if ( $path && '/' !== substr( $path, -1 ) ) {
		wp_safe_redirect( tf_ex_canonical_url(), 301 );
		exit;
	}
}
add_action( 'template_redirect', 'tf_ex_template_redirect', 1 );

/**
 * WP's own canonical redirect guesses wrongly on virtual routes.
 *
 * @param string $redirect_url Proposed redirect.
 * @return string|false
 */
function tf_ex_no_canonical_redirect( $redirect_url ) {
	return get_query_var( 'tf_ex' ) ? false : $redirect_url;
}
add_filter( 'redirect_canonical', 'tf_ex_no_canonical_redirect' );

/**
 * Canonical URL of the current examples view.
 *
 * @return string
 */
function tf_ex_canonical_url() {
	$ctx = tf_ex_context();
	if ( ! $ctx ) {
		return '';
	}
	switch ( $ctx['view'] ) {
		case 'assess':
			return tf_ex_assess_url();
		case 'sector':
			return tf_ex_url( $ctx['sector']['id'] );
		case 'page':
			return tf_ex_url( $ctx['sector']['id'], $ctx['page']['slug'] );
		default:
			return tf_ex_url();
	}
}

/**
 * Route → template.
 *
 * @param string $template Template.
 * @return string
 */
function tf_ex_template_include( $template ) {
	$ctx = tf_ex_context();
	if ( ! $ctx || '404' === $ctx['view'] ) {
		return $template;
	}
	$file = TF_THEME_DIR . '/templates/examples/' . $ctx['view'] . '.php';
	return is_readable( $file ) ? $file : $template;
}
add_filter( 'template_include', 'tf_ex_template_include', 99 );

/**
 * Body classes.
 *
 * @param array $classes Classes.
 * @return array
 */
function tf_ex_body_class( $classes ) {
	$ctx = tf_ex_context();
	if ( $ctx && '404' !== $ctx['view'] ) {
		$classes   = array_diff( $classes, array( 'home', 'blog' ) );
		$classes[] = 'tf-examples';
		$classes[] = 'tf-examples--' . $ctx['view'];
		$classes[] = 'tf-arm-search';
	}
	return $classes;
}
add_filter( 'body_class', 'tf_ex_body_class' );
