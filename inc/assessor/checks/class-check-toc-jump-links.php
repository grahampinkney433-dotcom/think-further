<?php
/**
 * URL Assessor check: checks in-page navigation with working jump links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Toc_Jump_Links extends Tf_Assess_Check {

	public $name  = 'Jump links';
	public $badge = 'practice';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$ok = 0;
		$broken = 0;
		foreach ( $ctx->q( '//a[starts-with(@href,"#") and string-length(@href) > 1]' ) as $a ) {
			$id = substr( $a->getAttribute( 'href' ), 1 );
			if ( preg_match( '/^(top|main|content|maincontent|main-content)$/i', $id ) ) {
				continue;
			}
			$target = $ctx->q( '//*[@id=' . self::xq( rawurldecode( $id ) ) . ']' );
			$target->length ? $ok++ : $broken++;
		}
		$found = self::plural( $ok, 'jump link' ) . ( $broken ? ' · ' . self::plural( $broken, 'broken jump link' ) : '' );
		if ( $ok >= 3 ) {
			return self::r( $broken ? 'warn' : 'pass', $found, $broken ? 'Fix jump links that point to missing ids.' : '' );
		}
		return self::r( $ok ? 'warn' : 'fail', $found, 'Add a table of contents with links to the section headings (each heading needs an id).' );
	}

	private static function xq( $s ) {
		if ( false === strpos( $s, "'" ) ) {
			return "'" . $s . "'";
		}
		return 'concat(\'' . str_replace( "'", "',\"'\",'", $s ) . '\')';
	}
}
