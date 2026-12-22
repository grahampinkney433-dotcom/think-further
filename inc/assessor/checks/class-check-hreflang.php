<?php
/**
 * URL Assessor check: checks hreflang annotations (only if present).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Hreflang extends Tf_Assess_Check {

	public $name  = 'hreflang';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$alts = array();
		foreach ( $ctx->q( '//link[@hreflang]' ) as $l ) {
			if ( false !== stripos( $l->getAttribute( 'rel' ), 'alternate' ) ) {
				$alts[] = array( trim( $l->getAttribute( 'hreflang' ) ), trim( $l->getAttribute( 'href' ) ) );
			}
		}
		if ( ! $alts ) {
			return self::r( 'info', 'No hreflang annotations', 'Only needed if you have versions of this page for other languages or countries.' );
		}
		$bad  = array();
		$rel  = 0;
		$self = false;
		$xdef = false;
		foreach ( $alts as $a ) {
			if ( 'x-default' === strtolower( $a[0] ) ) {
				$xdef = true;
			} elseif ( ! preg_match( '/^[a-z]{2,3}(-[a-z]{4})?(-([a-z]{2}|\d{3}))?$/i', $a[0] ) || preg_match( '/^en-uk$/i', $a[0] ) ) {
				$bad[] = $a[0];
			}
			if ( ! preg_match( '#^https?://#i', $a[1] ) ) {
				$rel++;
			}
			if ( Tf_Assess_Context::same_url( $ctx->absolutise( $a[1] ), $ctx->url() ) ) {
				$self = true;
			}
		}
		$found = self::plural( count( $alts ), 'alternate' ) . ': ' . Tf_Assess_Context::cut( implode( ', ', array_column( $alts, 0 ) ), 80 );
		if ( $bad ) {
			return self::r( 'fail', $found, 'Invalid codes: ' . implode( ', ', $bad ) . ' (use ISO 639-1 language and ISO 3166-1 region, for example en-GB).' );
		}
		$issues = array();
		if ( $rel ) {
			$issues[] = 'use absolute URLs';
		}
		if ( ! $self ) {
			$issues[] = 'include this page itself';
		}
		if ( ! $xdef ) {
			$issues[] = 'consider an x-default';
		}
		if ( $issues ) {
			return self::r( $rel || ! $self ? 'warn' : 'pass', $found, ucfirst( implode( ', ', $issues ) ) . '. Each version must link back to the others.' );
		}
		return self::r( 'pass', $found, 'We can\'t check the return links on the other versions from here.' );
	}
}
