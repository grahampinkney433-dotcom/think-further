<?php
/**
 * URL Assessor check: checks self-canonical and listed in the sitemap.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Canonical_Sitemap extends Tf_Assess_Check {

	public $name  = 'Self-canonical and in the sitemap';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		return self::combine( array( self::run_check( 'canonical', $xp, $ctx ), self::run_check( 'sitemap-contains', $xp, $ctx ) ) );
	}
}
