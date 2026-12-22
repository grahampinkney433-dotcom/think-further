<?php
/**
 * URL Assessor check: checks pricing and trial information on the page.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Pricing_Mention extends Tf_Assess_Check {

	public $name  = 'Pricing upfront';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		preg_match( self::price_regex(), $ctx->text(), $m );
		$trial = self::snippet( $ctx, '/\b(free trial|try (?:it )?free|free plan|no credit card|start free|cancel anytime)\b/i', 50 );
		$link  = false;
		foreach ( $ctx->internal_links() as $l ) {
			if ( preg_match( '#/pricing|/plans#i', $l['abs'] ) ) {
				$link = true;
				break;
			}
		}
		$found = ( $m ? 'Price: ' . $m[0] : 'No price' ) . ' · ' . ( $trial ? 'trial: ' . self::q( $trial, 40 ) : 'no trial text' ) . ' · ' . ( $link ? 'links to pricing' : 'no pricing link' );
		if ( $m && ( $trial || $link ) ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $m || $trial || $link ) {
			return self::r( 'warn', $found, 'Show a starting price and the trial terms as text, with a link to the pricing page.' );
		}
		return self::r( 'fail', $found, 'Say what it costs and how to try it.' );
	}
}
