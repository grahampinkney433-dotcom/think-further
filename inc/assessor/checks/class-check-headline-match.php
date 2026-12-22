<?php
/**
 * URL Assessor check: checks a headline that matches the title and article markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Headline_Match extends Tf_Assess_Check {

	public $name  = 'Headline matches title';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$h1 = array_values( array_filter( $ctx->headings( 1 ), 'strlen' ) );
		if ( ! $h1 ) {
			return self::r( 'fail', 'H1: none', 'Add the headline as the page H1.' );
		}
		$title = (string) $ctx->title();
		$words = function ( $s ) {
			preg_match_all( '/[\p{L}\p{N}]{3,}/u', strtolower( $s ), $m );
			return array_unique( $m[0] );
		};
		$a      = $words( $h1[0] );
		$b      = $words( $title );
		$shared = $a ? count( array_intersect( $a, $b ) ) / count( $a ) : 0;
		$found  = 'H1 ' . self::q( $h1[0], 60 ) . ' · title shares ' . round( $shared * 100 ) . '% of its words';
		$schema = '';
		foreach ( $ctx->nodes_of( Tf_Assess_Schema_Check::article_types() ) as $n ) {
			if ( ! empty( $n['headline'] ) && is_string( $n['headline'] ) ) {
				$schema = $n['headline'];
				break;
			}
		}
		if ( $schema ) {
			$c      = $words( $schema );
			$found .= ' · markup headline shares ' . ( $a ? round( count( array_intersect( $a, $c ) ) / count( $a ) * 100 ) : 0 ) . '%';
		}
		if ( $shared < 0.5 ) {
			return self::r( 'warn', $found, 'The H1 and the title tell different stories. Keep the same specific headline in both.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
