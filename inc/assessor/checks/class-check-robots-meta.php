<?php
/**
 * URL Assessor check: checks meta robots and X-Robots-Tag.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Robots_Meta extends Tf_Assess_Check {

	public $name  = 'Robots meta and X-Robots-Tag';
	public $badge = 'google-requirement';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$d = $ctx->robots_directives();
		if ( '' === $d ) {
			return self::r( 'pass', 'No robots directives (indexable by default)', '' );
		}
		$found = 'Directives: ' . Tf_Assess_Context::cut( $d, 100 );
		if ( $ctx->is_noindex() ) {
			if ( 'checkout' === $ctx->page_type ) {
				return self::r( 'pass', $found, 'Checkout is correctly kept out of the index.' );
			}
			return self::r( 'fail', $found, 'The page is set to noindex, so it can\'t appear in Google or in AI search answers that rely on it.' );
		}
		if ( preg_match( '/\bnofollow\b/', $d ) ) {
			return self::r( 'warn', $found, 'nofollow stops search engines following every link on the page.' );
		}
		if ( preg_match( '/\bnosnippet\b|max-snippet:\s*0\b/', $d ) ) {
			return self::r( 'warn', $found, 'nosnippet also keeps your text out of AI Overviews and AI Mode.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
