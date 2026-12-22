<?php
/**
 * URL Assessor check: checks /llms.txt (information only).
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Llms_Txt extends Tf_Assess_Check {

	public $name  = 'llms.txt';
	public $badge = 'mixed-evidence';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$l = $ctx->llms();
		if ( (int) $l['status'] < 200 || (int) $l['status'] >= 300 ) {
			return self::r( 'info', '/llms.txt: ' . ( $l['status'] ? 'HTTP ' . $l['status'] : 'not reachable' ), 'No llms.txt. It is an informal proposal: no major search or AI engine has said it uses one.' );
		}
		$body  = (string) $l['body'];
		$md    = (bool) preg_match( '/^#\s+\S/m', $body );
		$links = preg_match_all( '/\[[^\]]+\]\(https?:\/\/[^)]+\)/', $body );
		if ( preg_match( '/<html|<!doctype/i', substr( $body, 0, 500 ) ) ) {
			return self::r( 'info', '/llms.txt returns an HTML page', 'The URL answers with HTML rather than a Markdown file.' );
		}
		return self::r( 'info', '/llms.txt found (' . number_format( isset( $l['bytes'] ) ? $l['bytes'] : strlen( $body ) ) . ' bytes' . ( $md ? ', Markdown heading' : '' ) . ', ' . self::plural( $links, 'link' ) . ')', 'Present. Evidence that AI engines use llms.txt is mixed, so this isn\'t scored.' );
	}
}
