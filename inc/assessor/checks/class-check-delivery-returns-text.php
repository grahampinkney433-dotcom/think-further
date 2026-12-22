<?php
/**
 * URL Assessor check: checks delivery and returns information on the page.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Delivery_Returns_Text extends Tf_Assess_Check {

	public $name  = 'Delivery and returns shown';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$del = self::snippet( $ctx, '/\b(delivery|shipping|dispatch(?:ed)?|ships)\b/i', 60 );
		$ret = self::snippet( $ctx, '/\b(returns?|refunds?|exchanges?)\b/i', 60 );
		$found = ( $del ? 'Delivery: ' . self::q( $del, 50 ) : 'No delivery text' ) . ' · ' . ( $ret ? 'Returns: ' . self::q( $ret, 50 ) : 'no returns text' );
		if ( ! $del && ! $ret ) {
			return self::r( 'fail', $found, 'Show delivery costs and times and the returns policy on the page.' );
		}
		if ( ! $del || ! $ret ) {
			return self::r( 'warn', $found, 'Show both delivery and returns information.' );
		}
		return self::r( 'pass', $found, 'We found the words; check the costs, times and conditions are spelt out.' );
	}
}
