<?php
/**
 * URL Assessor check: checks a visible last-updated date.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Last_Updated extends Tf_Assess_Check {

	public $name  = 'Last updated date';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$re   = '/\b(last updated|updated|last reviewed|reviewed|changelog|last checked|checked|effective)\b[^.]{0,30}?(\d{1,2}\s+\w{3,9}\s+\d{4}|\w{3,9}\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|\w{3,9}\s+\d{4})/i';
		$vis  = self::snippet( $ctx, $re, 70 );
		$mod  = '';
		foreach ( $ctx->nodes() as $n ) {
			if ( ! empty( $n['dateModified'] ) && is_string( $n['dateModified'] ) ) {
				$mod = $n['dateModified'];
				break;
			}
		}
		$mod   = $mod ? $mod : (string) $ctx->meta( 'article:modified_time' );
		$found = ( $vis ? 'Visible: ' . self::q( $vis, 60 ) : 'No visible "updated" date' ) . ' · dateModified ' . ( $mod ? $mod : 'missing' );
		if ( $vis ) {
			return self::r( 'pass', $found, $mod ? '' : 'Add dateModified to the markup too.' );
		}
		return self::r( $mod ? 'warn' : 'fail', $found, 'Show when the page was last updated, so people and AI tools can judge if it is current.' );
	}
}
