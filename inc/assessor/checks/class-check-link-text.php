<?php
/**
 * URL Assessor check: checks descriptive link text.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Link_Text extends Tf_Assess_Check {

	public $name  = 'Descriptive link text';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$links = array_filter( $ctx->internal_links(), function ( $l ) {
			return $l['crawlable'];
		} );
		$n = count( $links );
		if ( ! $n ) {
			return self::r( 'fail', 'No internal links in the raw HTML', 'Link to your main categories with ordinary links.' );
		}
		$vague = 0;
		$empty = 0;
		foreach ( $links as $l ) {
			if ( '' === $l['text'] ) {
				$empty++;
			} elseif ( preg_match( '/^(click here|here|read more|more|learn more|shop now|see more|view( all| more)?|discover|explore|details|go|›|»|→)$/i', trim( $l['text'] ) ) ) {
				$vague++;
			}
		}
		$found = self::plural( $n, 'internal link' ) . ' · ' . $vague . ' vague ("read more"), ' . $empty . ' with no text';
		$share = ( $vague + $empty ) / $n;
		if ( $share <= 0.1 ) {
			return self::r( 'pass', $found, '' );
		}
		return self::r( $share > 0.3 ? 'fail' : 'warn', $found, 'Use link text that names the destination ("Hoodies", "Gift guides"), not "click here".' );
	}
}
