<?php
/**
 * URL Assessor check: checks HowTo markup (information only: no rich result).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Schema_Howto extends Tf_Assess_Check {

	public $name  = 'HowTo markup';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$h = $ctx->nodes_of( array( 'HowTo' ) );
		$steps = $h && isset( $h[0]['step'] ) ? count( (array) $h[0]['step'] ) : 0;
		return self::r( 'info', $h ? 'HowTo markup with ' . self::plural( $steps, 'step' ) : 'No HowTo markup', 'Google no longer shows HowTo rich results, so this is optional. Clear numbered steps on the page matter more.' );
	}
}
