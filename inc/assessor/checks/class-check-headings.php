<?php
/**
 * URL Assessor check: checks one H1 and a heading outline without skipped levels.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

require_once __DIR__ . '/class-check-title.php';

class Tf_Assess_Check_Headings extends Tf_Assess_Check {

	public $name  = 'Heading structure';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$h1 = Tf_Assess_Check_Title::check_h1( $ctx );
		$levels = array();
		foreach ( $ctx->q( '//body//*[self::h1 or self::h2 or self::h3 or self::h4 or self::h5 or self::h6]' ) as $h ) {
			$levels[] = (int) substr( $h->nodeName, 1 );
		}
		$skips = 0;
		$prev  = 0;
		foreach ( $levels as $l ) {
			if ( $prev && $l > $prev + 1 ) {
				$skips++;
			}
			$prev = $l;
		}
		$h2    = count( $ctx->headings( 2 ) );
		$found = $h1['found'] . ' · ' . self::plural( $h2, 'H2' ) . ( $skips ? ' · ' . self::plural( $skips, 'skipped level' ) : '' );
		if ( 'fail' === $h1['status'] ) {
			return self::r( 'fail', $found, $h1['message'] );
		}
		if ( 'warn' === $h1['status'] || $skips || ! $h2 ) {
			return self::r( 'warn', $found, $skips ? 'Headings jump levels (for example H2 to H4). Keep the outline in order.' : ( $h2 ? $h1['message'] : 'Break the page into sections with descriptive H2s.' ) );
		}
		return self::r( 'pass', $found, '' );
	}
}
