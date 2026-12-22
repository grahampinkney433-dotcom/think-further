<?php
/**
 * URL Assessor check: checks an author byline and dates.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Byline_Dates extends Tf_Assess_Check {

	public $name  = 'Author and dates';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		return self::combine( array( self::run_check( 'byline', $xp, $ctx ), self::run_check( 'dates', $xp, $ctx ) ) );
	}
}
