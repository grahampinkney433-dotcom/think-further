<?php
/**
 * Optimised Page Examples + URL Assessor — module bootstrap.
 *
 * Content adapted from SEOFOMO Optimized Pages Examples by Aleyda Solis
 * (https://examples.seofomo.co/), licensed CC BY 4.0. Changes made:
 * redesigned, rebranded, URL assessor added.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

require TF_THEME_DIR . '/inc/examples/data.php';
require TF_THEME_DIR . '/inc/examples/routes.php';
require TF_THEME_DIR . '/inc/examples/render.php';
require TF_THEME_DIR . '/inc/examples/seo.php';
require TF_THEME_DIR . '/inc/examples/sitemap.php';

/**
 * Assets — only on examples routes.
 */
function tf_ex_enqueue() {
	if ( ! tf_ex_is_route() ) {
		return;
	}
	wp_enqueue_style( 'tf-examples', TF_THEME_URI . '/assets/css/examples.css', array( 'tf-main' ), TF_THEME_VERSION );
	$ctx = tf_ex_context();
	if ( 'assess' !== $ctx['view'] ) {
		wp_enqueue_script( 'tf-examples', TF_THEME_URI . '/assets/js/examples.js', array(), TF_THEME_VERSION, array( 'strategy' => 'defer' ) );
	}
}
add_action( 'wp_enqueue_scripts', 'tf_ex_enqueue', 20 );
