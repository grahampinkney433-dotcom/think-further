<?php
/**
 * URL Assessor check: checks plan prices as text in the HTML.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Pricing_In_Html extends Tf_Assess_Check {

	public $name  = 'Prices in the HTML';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$text = $ctx->text();
		preg_match_all( self::price_regex(), $text, $m, PREG_OFFSET_CAPTURE );
		$prices = array();
		$first  = null;
		foreach ( $m[0] as $hit ) {
			$prices[ $hit[0] ] = true;
			if ( null === $first ) {
				$first = $hit[1];
			}
		}
		$n     = count( $prices );
		$pos   = null === $first ? null : round( $first / max( 1, strlen( $text ) ) * 100 );
		$found = $n ? self::plural( $n, 'distinct price' ) . ': ' . Tf_Assess_Context::cut( implode( ', ', array_slice( array_keys( $prices ), 0, 5 ) ), 70 ) . ' · first price ' . $pos . '% down the text' : 'No prices in the raw HTML';
		if ( ! $n ) {
			return self::r( 'fail', $found, 'Put the prices in the HTML as text. Prices loaded by JavaScript or shown only in images are invisible to many crawlers.' );
		}
		if ( $n < 2 ) {
			return self::r( 'warn', $found, 'Only one price found. Show each plan\'s price as text.' );
		}
		if ( $pos > 40 ) {
			return self::r( 'warn', $found, 'Move the starting price nearer the top.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
