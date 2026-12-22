<?php
/**
 * URL Assessor check: checks a data table with headers.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Data_Table extends Tf_Assess_Check {

	public $name  = 'Table with headers';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$tables = $ctx->q( '//body//table' );
		$good   = 0;
		$rows   = 0;
		foreach ( $tables as $t ) {
			if ( $ctx->q( './/th', $t )->length ) {
				$good++;
				$rows = max( $rows, $ctx->q( './/tr', $t )->length );
			}
		}
		$found = $tables->length ? self::plural( $tables->length, 'table' ) . ', ' . $good . ' with header cells' . ( $rows ? ' (largest ' . self::plural( $rows, 'row' ) . ')' : '' ) : 'No HTML table';
		if ( $good ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $tables->length ) {
			return self::r( 'warn', $found, 'Use <th> header cells so the table can be read row by row.' );
		}
		return self::r( 'fail', $found, 'Put the comparison or specifications in an HTML <table>, not an image or a list of divs.' );
	}
}
