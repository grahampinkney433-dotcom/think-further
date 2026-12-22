<?php
/**
 * URL Assessor check: checks structured data that matches the visible prices.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Offers_Match extends Tf_Assess_Check {

	public $name  = 'Price markup matches the page';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$apps = $ctx->nodes_of( array_merge( Tf_Assess_Schema_Check::software_types(), array( 'Product', 'Service' ) ) );
		if ( ! $apps ) {
			return self::r( 'warn', 'No SoftwareApplication or Product markup', 'Add SoftwareApplication (or Product) markup with Offers matching each visible plan price.' );
		}
		require_once __DIR__ . '/class-check-schema-product-consistency.php';
		$res = ( new Tf_Assess_Check_Schema_Product_Consistency() )->run( $xp, $ctx );
		return self::r( $res['status'], implode( '/', Tf_Assess_Context::types_of( $apps[0] ) ) . ' · ' . $res['found'], 'fail' === $res['status'] ? 'The prices in the markup don\'t match the visible prices.' : ( 'pass' === $res['status'] ? '' : $res['message'] ) );
	}
}
