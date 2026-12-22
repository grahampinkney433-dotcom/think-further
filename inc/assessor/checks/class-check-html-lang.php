<?php
/**
 * URL Assessor check: checks the lang attribute.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Html_Lang extends Tf_Assess_Check {

	public $name  = 'Language attribute';
	public $badge = 'web-standard';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$n    = $ctx->q( '//html' );
		$lang = $n->length ? trim( $n->item( 0 )->getAttribute( 'lang' ) ) : '';
		if ( '' === $lang ) {
			return self::r( 'fail', '<html> has no lang', 'Add lang (for example lang="en-GB") so browsers, screen readers and translation tools use the right language.' );
		}
		if ( ! preg_match( '/^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i', $lang ) ) {
			return self::r( 'warn', 'lang="' . Tf_Assess_Context::cut( $lang, 20 ) . '"', 'That doesn\'t look like a valid BCP 47 language tag.' );
		}
		return self::r( 'pass', 'lang="' . $lang . '"', '' );
	}
}
