<?php
/**
 * URL Assessor check: checks content and links in the raw HTML (not only after JavaScript).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Raw_Html_Content extends Tf_Assess_Check {

	public $name  = 'Content in the raw HTML';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$words = $ctx->word_count();
		$links = count( array_filter( $ctx->internal_links(), function ( $l ) {
			return $l['crawlable'];
		} ) );
		$bytes = max( 1, $ctx->html_bytes() );
		$ratio = round( strlen( $ctx->text() ) / $bytes * 100 );
		$shell = false;
		foreach ( array( 'root', 'app', '__next', '__nuxt', 'svelte' ) as $id ) {
			$n = $ctx->q( '//*[@id="' . $id . '"]' );
			if ( $n->length && strlen( Tf_Assess_Context::clean( $n->item( 0 )->textContent ) ) < 50 ) {
				$shell = $id;
			}
		}
		$found = self::plural( $words, 'word' ) . ', ' . self::plural( $links, 'internal link' ) . ' in the raw HTML · text is ' . $ratio . '% of the HTML' . ( $shell ? ' · empty #' . $shell . ' container' : '' );
		if ( $words < 80 || ( $shell && $words < 250 ) ) {
			return self::r( 'fail', $found, 'Most content seems to depend on JavaScript. Many AI crawlers don\'t run JavaScript, so render the main content and links on the server.' );
		}
		if ( $words < 250 || $links < 5 ) {
			return self::r( 'warn', $found, 'There is little text or few links before JavaScript runs. Check that the main content and links are server-rendered.' );
		}
		if ( $ratio < 5 ) {
			return self::r( 'warn', $found, 'The text is a small share of the HTML; heavy inline scripts can hide content behind JavaScript.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
