<?php
/**
 * URL Assessor check: checks numbered steps.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Numbered_Steps extends Tf_Assess_Check {

	public $name  = 'Numbered steps';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$best = 0;
		foreach ( $ctx->q( '//body//ol[not(ancestor::nav) and not(ancestor::footer) and not(contains(@class,"breadcrumb"))]' ) as $ol ) {
			$best = max( $best, $ctx->q( './li', $ol )->length );
		}
		$howto = 0;
		foreach ( $ctx->nodes_of( array( 'HowTo' ) ) as $h ) {
			$howto = isset( $h['step'] ) ? count( (array) $h['step'] ) : 0;
		}
		$found = $best ? 'Ordered list with ' . self::plural( $best, 'step' ) : 'No ordered list';
		if ( $howto ) {
			$found .= ' · HowTo markup with ' . self::plural( $howto, 'step' );
		}
		if ( $best >= 3 ) {
			return self::r( 'pass', $found, '' );
		}
		return self::r( 'warn', $found, 'Write the steps as a numbered list (<ol>), one action per step.' );
	}
}
