<?php
/**
 * URL Assessor check: checks links to the author's profiles elsewhere.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Profile_Links extends Tf_Assess_Check {

	public $name  = 'Profiles elsewhere';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$same = array();
		foreach ( $ctx->nodes_of( array( 'Person' ) ) as $p ) {
			if ( ! empty( $p['sameAs'] ) ) {
				$same = array_merge( $same, (array) $p['sameAs'] );
			}
		}
		$me  = $ctx->q( '//a[contains(concat(" ",normalize-space(@rel)," ")," me ")]' )->length;
		$soc = 0;
		foreach ( $ctx->links() as $l ) {
			if ( ! $l['internal'] && preg_match( '#linkedin\.com/in/|github\.com/|x\.com/|twitter\.com/|bsky\.app/profile|mastodon|orcid\.org|muckrack\.com|threads\.net/@#i', $l['abs'] ) ) {
				$soc++;
			}
		}
		$found = self::plural( count( $same ), 'sameAs link' ) . ' in Person markup · ' . self::plural( $soc, 'profile link' ) . ' on the page' . ( $me ? ' · rel="me"' : '' );
		if ( $same && $soc ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $same || $soc ) {
			return self::r( 'warn', $found, $same ? 'Show the profile links on the page too.' : 'List the same profiles in sameAs on the Person markup.' );
		}
		return self::r( 'fail', $found, 'Link to the author\'s profiles elsewhere (LinkedIn, ORCID, social accounts) and list them in sameAs.' );
	}
}
