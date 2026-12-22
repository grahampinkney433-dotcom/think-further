<?php
/**
 * URL Assessor check: checks basic speed signals (Core Web Vitals need field data).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Performance_Basics extends Tf_Assess_Check {

	public $name  = 'Speed signals';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$blocking = 0;
		foreach ( $ctx->q( '//head/script[@src]' ) as $s ) {
			if ( ! $s->hasAttribute( 'async' ) && ! $s->hasAttribute( 'defer' ) && 'module' !== strtolower( $s->getAttribute( 'type' ) ) ) {
				$blocking++;
			}
		}
		$css   = $ctx->q( '//head/link[@rel="stylesheet"]' )->length;
		$kb    = round( $ctx->html_bytes() / 1024 );
		$found = 'Response ' . number_format( (int) $ctx->bundle['time_ms'] ) . ' ms · HTML ' . number_format( $kb ) . ' KB · ' . self::plural( $blocking, 'render-blocking script' ) . ' · ' . self::plural( $css, 'stylesheet' );
		return self::r( 'info', $found, 'Core Web Vitals (LCP, INP, CLS) need real-user data: check PageSpeed Insights or the Core Web Vitals report in Search Console. These figures are only hints.' );
	}
}
