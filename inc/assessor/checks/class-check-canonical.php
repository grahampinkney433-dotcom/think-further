<?php
/**
 * URL Assessor check: checks rel=canonical.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Canonical extends Tf_Assess_Check {

	public $name  = 'Canonical URL';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$c = $ctx->canonicals();
		if ( ! $c ) {
			return self::r( 'warn', 'No canonical', 'Add a self-referencing rel="canonical" so duplicates (tracking parameters, filters) consolidate here.' );
		}
		$urls = array_unique( array_column( $c, 'abs' ) );
		if ( count( $urls ) > 1 ) {
			return self::r( 'fail', count( $urls ) . ' different canonicals: ' . Tf_Assess_Context::cut( implode( ', ', $urls ), 120 ), 'Keep one canonical. Google ignores conflicting ones.' );
		}
		$url   = $urls[0];
		$raw   = $c[0]['raw'];
		$found = 'Canonical: ' . Tf_Assess_Context::cut( $url, 100 );
		if ( ! preg_match( '#^https?://#i', $raw ) ) {
			return self::r( 'warn', $found . ' (relative)', 'Use an absolute URL in the canonical.' );
		}
		if ( ! Tf_Assess_Context::same_url( $url, $ctx->url() ) ) {
			return self::r( 'warn', $found . ' (points to another URL)', 'This page asks search engines to index a different URL. That is right for duplicates, wrong for a page you want to rank.' );
		}
		return self::r( 'pass', $found . ' (self-referencing)', '' );
	}
}
