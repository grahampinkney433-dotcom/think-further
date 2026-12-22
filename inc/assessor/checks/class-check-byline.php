<?php
/**
 * URL Assessor check: checks a visible author byline linked to an author page.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Byline extends Tf_Assess_Check {

	public $name  = 'Author byline';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$name   = '';
		$linked = false;
		$nodes  = $ctx->q( '//a[contains(concat(" ",normalize-space(@rel)," ")," author ")]|//*[@itemprop="author"]|//*[contains(@class,"author") or contains(@class,"byline")]' );
		foreach ( $nodes as $n ) {
			$t = Tf_Assess_Context::clean( $n->textContent );
			if ( '' !== $t && Tf_Assess_Context::len( $t ) < 120 ) {
				$name = $t;
				$a    = 'a' === strtolower( $n->nodeName ) ? $n : $ctx->q( './/a[@href]', $n )->item( 0 );
				if ( $a && preg_match( '#/(author|authors|people|staff|team|profile|contributors?|writers?)/#i', $a->getAttribute( 'href' ) ) || ( $a && false !== strpos( ' ' . strtolower( $a->getAttribute( 'rel' ) ) . ' ', ' author ' ) ) ) {
					$linked = true;
				}
				break;
			}
		}
		if ( '' === $name && preg_match( '/\b(?:By|Written by|Reviewed by)\s+([A-Z][\p{L}\'-]+(?:\s+[A-Z][\p{L}\'-]+){0,3})/u', $ctx->text(), $m ) ) {
			$name = $m[0];
		}
		if ( ! $linked ) {
			foreach ( $ctx->links() as $l ) {
				if ( preg_match( '#/(author|authors|people|staff|contributors?|writers?)/[^/]+#i', $l['abs'] ) ) {
					$linked = true;
					break;
				}
			}
		}
		$schema = '';
		foreach ( $ctx->nodes_of( Tf_Assess_Schema_Check::article_types() ) as $a ) {
			if ( ! empty( $a['author'] ) ) {
				$au     = isset( $a['author'][0] ) ? $a['author'][0] : $a['author'];
				$schema = is_array( $au ) && isset( $au['name'] ) ? $au['name'] : ( is_string( $au ) ? $au : 'yes' );
				break;
			}
		}
		$found = ( $name ? 'Byline: ' . self::q( $name, 60 ) : 'No visible byline' ) . ' · ' . ( $linked ? 'links to an author page' : 'no author page link' ) . ' · ' . ( $schema ? 'author in markup' : 'no author in markup' );
		if ( '' === $name && ! $schema ) {
			return self::r( 'fail', $found, 'Show who wrote it, linked to an author page with their expertise.' );
		}
		if ( '' === $name || ! $linked ) {
			return self::r( 'warn', $found, '' === $name ? 'Show the author on the page, not only in markup.' : 'Link the byline to an author page.' );
		}
		return self::r( 'pass', $found, $schema ? '' : 'Add the author to the Article markup too.' );
	}
}
