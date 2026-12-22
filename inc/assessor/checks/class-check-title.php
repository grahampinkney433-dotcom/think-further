<?php
/**
 * URL Assessor check: checks the title element.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Title extends Tf_Assess_Check {

	public $name  = 'Title';
	public $badge = 'google-guidance';
	public $parts = array( 'title' );

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$out = array();
		if ( in_array( 'title', $this->parts, true ) ) {
			$out[] = self::check_title( $ctx );
		}
		if ( in_array( 'meta', $this->parts, true ) ) {
			$out[] = self::check_meta( $ctx );
		}
		if ( in_array( 'h1', $this->parts, true ) ) {
			$out[] = self::check_h1( $ctx );
		}
		return self::combine( $out );
	}

	public static function check_title( Tf_Assess_Context $ctx ) {
		$t = $ctx->title();
		if ( null === $t || '' === $t ) {
			return self::r( 'fail', 'Title: missing', 'Add a <title> that describes the page.' );
		}
		$n     = Tf_Assess_Context::len( $t );
		$found = 'Title (' . $n . ' chars): ' . self::q( $t );
		$msg   = '';
		if ( $ctx->title_count() > 1 ) {
			return self::r( 'warn', $found, 'The page has ' . $ctx->title_count() . ' <title> elements. Keep one.' );
		}
		$site = $ctx->meta( 'og:site_name' );
		if ( $site && false === stripos( $t, $site ) && 'home' !== $ctx->page_type ) {
			$msg = 'Consider ending the title with your brand (' . Tf_Assess_Context::cut( $site, 30 ) . ').';
		}
		if ( $n < 15 ) {
			return self::r( 'warn', $found, 'The title is very short. Say what the page is about.' );
		}
		if ( $n > 70 ) {
			return self::r( 'warn', $found, 'The title is long and may be cut off in results. Put the important words first.' );
		}
		return self::r( 'pass', $found, $msg );
	}

	public static function check_meta( Tf_Assess_Context $ctx ) {
		$d = $ctx->meta( 'description' );
		if ( null === $d || '' === $d ) {
			return self::r( 'warn', 'Meta description: missing', 'Add a meta description that summarises the page. Google may use it as the snippet.' );
		}
		$n     = Tf_Assess_Context::len( $d );
		$found = 'Description (' . $n . ' chars): ' . self::q( $d, 70 );
		if ( $n < 50 ) {
			return self::r( 'warn', $found, 'The meta description is short. Summarise what people will find.' );
		}
		if ( $n > 170 ) {
			return self::r( 'warn', $found, 'The meta description is long and will probably be cut off.' );
		}
		return self::r( 'pass', $found, '' );
	}

	public static function check_h1( Tf_Assess_Context $ctx ) {
		$h1 = array_values( array_filter( $ctx->headings( 1 ), 'strlen' ) );
		if ( ! $h1 ) {
			return self::r( 'fail', 'H1: none', 'Add one H1 that names the page.' );
		}
		$found = 'H1: ' . self::q( $h1[0], 70 );
		if ( count( $h1 ) > 1 ) {
			return self::r( 'warn', count( $h1 ) . ' H1s, first ' . self::q( $h1[0], 60 ), 'Use one H1 for the main topic and H2s for sections.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
