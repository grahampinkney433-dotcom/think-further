<?php
/**
 * URL Assessor check: checks code examples as text.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Code_Text extends Tf_Assess_Check {

	public $name  = 'Code as text';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$pre  = $ctx->q( '//pre' )->length;
		$code = $ctx->q( '//code' )->length;
		$found = self::plural( $pre, '<pre> block' ) . ' · ' . self::plural( $code, '<code> element' );
		if ( $pre ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $code ) {
			return self::r( 'warn', $found, 'Put longer examples in <pre><code> blocks people can copy.' );
		}
		return self::r( 'warn', $found, 'No code found. If the article has examples, give them as text, not screenshots.' );
	}
}
