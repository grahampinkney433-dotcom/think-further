<?php
/**
 * URL Assessor check: checks price and availability shown as text.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Price_Text extends Tf_Assess_Check {

	public $name  = 'Price and stock as text';
	public $badge = 'mixed-evidence';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		preg_match_all( self::price_regex(), $ctx->text(), $m );
		$prices = array_values( array_unique( $m[0] ) );
		$stock  = self::snippet( $ctx, '/\b(in stock|out of stock|sold out|available now|available to (?:order|ship)|currently unavailable|unavailable|pre-?order|back ?order(?:ed)?|only \d+ left|low stock|ships in|dispatched within)\b/i', 50 );
		$found  = ( $prices ? 'Price text: ' . Tf_Assess_Context::cut( implode( ', ', array_slice( $prices, 0, 4 ) ), 60 ) : 'No price in the text' ) . ' · ' . ( $stock ? 'stock: ' . self::q( $stock, 40 ) : 'no stock text' );
		if ( ! $prices ) {
			return self::r( 'fail', $found, 'Show the price as text in the HTML so search engines and shopping agents can read it.' );
		}
		if ( ! $stock ) {
			return self::r( 'warn', $found, 'Say whether it is in stock as text, not only with a colour or icon.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
