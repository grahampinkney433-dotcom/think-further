<?php
/**
 * URL Assessor check: checks checkout reachable but kept out of the index.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Noindex_Expected extends Tf_Assess_Check {

	public $name  = 'Kept out of the index';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$robots = $ctx->robots();
		$blocked = false;
		if ( $robots ) {
			list( $ok, $rule ) = $robots->check( 'Googlebot', $ctx->robots_path() );
			$blocked           = ! $ok;
		}
		$found = 'HTTP ' . $ctx->status() . ' · ' . ( $ctx->is_noindex() ? 'noindex' : 'indexable' ) . ( $blocked ? ' · blocked in robots.txt' : '' );
		if ( $ctx->status() >= 400 ) {
			return self::r( 'warn', $found, 'The page didn\'t load for us. People and agents need to reach it.' );
		}
		if ( $ctx->is_noindex() && ! $blocked ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $blocked ) {
			return self::r( 'warn', $found, 'robots.txt blocks it, so Google can\'t see a noindex and may still index the bare URL. Allow crawling and use noindex instead.' );
		}
		return self::r( 'warn', $found, 'Add noindex: checkout steps shouldn\'t appear in search results.' );
	}
}
