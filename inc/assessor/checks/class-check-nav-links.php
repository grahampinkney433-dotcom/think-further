<?php
/**
 * URL Assessor check: checks main navigation with crawlable links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Nav_Links extends Tf_Assess_Check {

	public $name  = 'Crawlable navigation';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$navs = $ctx->q( '//nav|//*[@role="navigation"]|//header//ul' );
		if ( ! $navs->length ) {
			return self::r( 'warn', 'No <nav> element found', 'Wrap the main menu in <nav> with ordinary <a href> links.' );
		}
		$ok  = 0;
		$bad = 0;
		foreach ( $navs as $nav ) {
			foreach ( $ctx->q( './/a', $nav ) as $a ) {
				$h = trim( $a->getAttribute( 'href' ) );
				if ( '' === $h || '#' === $h || preg_match( '#^javascript:#i', $h ) ) {
					$bad++;
				} else {
					$ok++;
				}
			}
			$bad += $ctx->q( './/button[not(ancestor::a)]', $nav )->length > 0 && 0 === $ctx->q( './/a', $nav )->length ? 1 : 0;
		}
		$found = self::plural( $navs->length, 'navigation block' ) . ' · ' . self::plural( $ok, 'crawlable link' ) . ( $bad ? ' · ' . self::plural( $bad, 'link', 'links' ) . ' without a real href' : '' );
		if ( $ok < 3 ) {
			return self::r( 'fail', $found, 'The navigation has few crawlable links. Use <a href> links, not buttons or JavaScript handlers.' );
		}
		if ( $bad > $ok / 4 ) {
			return self::r( 'warn', $found, 'Some menu items have no real href, so crawlers can\'t follow them.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
