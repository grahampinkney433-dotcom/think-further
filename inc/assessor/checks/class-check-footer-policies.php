<?php
/**
 * URL Assessor check: checks seller details and policy links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Footer_Policies extends Tf_Assess_Check {

	public $name  = 'Policies and contact details';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$groups = array(
			'privacy'  => '/privacy|cookie/i',
			'terms'    => '/terms|conditions|legal/i',
			'contact'  => '/contact|help|support|customer service/i',
			'returns'  => '/return|refund|deliver|shipping/i',
			'about'    => '/about|who we are|company|our story/i',
		);
		$hit = array();
		foreach ( $ctx->links() as $l ) {
			foreach ( $groups as $g => $re ) {
				if ( ! isset( $hit[ $g ] ) && ( preg_match( $re, $l['text'] ) || preg_match( $re, (string) parse_url( $l['abs'], PHP_URL_PATH ) ) ) ) {
					$hit[ $g ] = true;
				}
			}
		}
		$need = 'ecommerce' === $ctx->sector ? array_keys( $groups ) : array( 'privacy', 'terms', 'contact', 'about' );
		$miss = array_diff( $need, array_keys( $hit ) );
		$found = 'Links found: ' . ( $hit ? implode( ', ', array_keys( $hit ) ) : 'none' ) . ( $miss ? ' · missing ' . implode( ', ', $miss ) : '' );
		if ( count( $miss ) >= count( $need ) - 1 ) {
			return self::r( 'fail', $found, 'Link to your policies and contact details from every page, usually in the footer.' );
		}
		if ( $miss ) {
			return self::r( 'warn', $found, 'Add links to: ' . implode( ', ', $miss ) . '.' );
		}
		return self::r( 'pass', $found, 'Check the company name and address are shown too.' );
	}
}
