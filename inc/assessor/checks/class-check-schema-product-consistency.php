<?php
/**
 * URL Assessor check: checks the same price in the page and the Product markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Product_Consistency extends Tf_Assess_Check {

	public $name  = 'Markup matches the page';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$offers = array();
		foreach ( $ctx->nodes_of( array( 'Offer', 'AggregateOffer' ) ) as $o ) {
			$offers[] = $o;
		}
		if ( ! $offers ) {
			return self::r( 'fail', 'No Offer markup', 'Add Product markup with an Offer (price, priceCurrency, availability) that matches the page.' );
		}
		$text    = $ctx->text();
		$numbers = array();
		preg_match_all( '/\d[\d.,]*/', $text, $m );
		foreach ( $m[0] as $raw ) {
			$numbers[] = self::num( $raw );
		}
		$checked = array();
		$miss    = array();
		foreach ( $offers as $o ) {
			foreach ( array( 'price', 'lowPrice' ) as $k ) {
				if ( isset( $o[ $k ] ) && is_scalar( $o[ $k ] ) ) {
					$p           = self::num( (string) $o[ $k ] );
					$checked[]   = (string) $o[ $k ] . ( isset( $o['priceCurrency'] ) ? ' ' . $o['priceCurrency'] : '' );
					if ( ! in_array( $p, $numbers, true ) ) {
						$miss[] = (string) $o[ $k ];
					}
				}
			}
		}
		if ( ! $checked ) {
			return self::r( 'warn', 'Offer has no price', 'Add price and priceCurrency to the Offer.' );
		}
		$found = 'Markup price ' . Tf_Assess_Context::cut( implode( ', ', array_unique( $checked ) ), 50 ) . ( $miss ? ' · not found in the page text: ' . implode( ', ', array_unique( $miss ) ) : ' · also in the page text' );
		if ( $miss ) {
			return self::r( 'fail', $found, 'The price in the markup doesn\'t match the visible price. Google can drop the listing for mismatches.' );
		}
		return self::r( 'pass', $found, 'Also keep your Merchant Center feed in step (we can\'t check feeds).' );
	}

	public static function num( $s ) {
		$s = preg_replace( '/[^\d.,]/', '', $s );
		if ( preg_match( '/,\d{2}$/', $s ) && false === strpos( $s, '.' ) ) {
			$s = str_replace( ',', '.', $s );
		}
		$s = str_replace( ',', '', $s );
		return number_format( (float) $s, 2, '.', '' );
	}
}
