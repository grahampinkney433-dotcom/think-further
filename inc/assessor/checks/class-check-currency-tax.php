<?php
/**
 * URL Assessor check: checks currency, tax and billing terms.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Currency_Tax extends Tf_Assess_Check {

	public $name  = 'Currency, tax and billing terms';
	public $badge = 'mixed-evidence';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		preg_match( self::price_regex(), $ctx->text(), $cur );
		$tax  = self::snippet( $ctx, '/\b(VAT|GST|sales tax|tax(?:es)?|excl(?:uding|\.)?|incl(?:uding|\.)?)\b/i', 50 );
		$bill = self::snippet( $ctx, '/\b(per month|a month|\/mo(?:nth)?|monthly|annual(?:ly)?|per year|a year|\/yr|billed)\b/i', 50 );
		$hits = (int) (bool) $cur + (int) (bool) $tax + (int) (bool) $bill;
		$found = ( $cur ? 'Currency: ' . $cur[0] : 'No currency' ) . ' · ' . ( $tax ? 'tax: ' . self::q( $tax, 40 ) : 'no tax wording' ) . ' · ' . ( $bill ? 'billing: ' . self::q( $bill, 40 ) : 'no billing period' );
		if ( 3 === $hits ) {
			return self::r( 'pass', $found, '' );
		}
		return self::r( $hits ? 'warn' : 'fail', $found, 'State the currency, whether prices include tax, and the billing period next to the prices.' );
	}
}
