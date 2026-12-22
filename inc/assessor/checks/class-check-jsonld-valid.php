<?php
/**
 * URL Assessor check: checks JSON-LD blocks parse as JSON.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Jsonld_Valid extends Tf_Assess_Check {

	public $name  = 'Valid JSON-LD';
	public $badge = 'google-requirement';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$blocks = $ctx->jsonld_blocks();
		if ( ! $blocks ) {
			return self::r( 'info', 'No JSON-LD on the page', 'No structured data in JSON-LD (Microdata or RDFa are not checked here).' );
		}
		$bad = array_filter( $blocks, function ( $b ) {
			return ! $b['ok'];
		} );
		$types = $ctx->types();
		$found = self::plural( count( $blocks ), 'JSON-LD block' ) . ( $types ? ': ' . Tf_Assess_Context::cut( implode( ', ', $types ), 110 ) : '' );
		if ( $bad ) {
			$first = reset( $bad );
			return self::r( 'fail', $found . ' · ' . count( $bad ) . ' invalid (' . $first['error'] . ')', 'Fix the invalid JSON. Search engines skip blocks they can\'t parse.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
