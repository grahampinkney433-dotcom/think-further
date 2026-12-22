<?php
/**
 * URL Assessor check: checks an affiliate or funding disclosure and rel="sponsored" links.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Affiliate_Disclosure extends Tf_Assess_Check {

	public $name  = 'Affiliate disclosure';
	public $badge = 'mixed-evidence';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$disc = self::snippet( $ctx, '/\b(affiliate links?|we (?:may )?earn (?:a )?commission|earn(?:s)? (?:a )?commission|paid partnership|sponsored by|advertis(?:ing|er) disclosure|we may get paid|when you buy through)\b/i', 70 );
		$aff  = 0;
		$sp   = 0;
		$out  = 0;
		foreach ( $ctx->links() as $l ) {
			if ( ! $l['crawlable'] || $l['internal'] ) {
				continue;
			}
			$out++;
			$marked = (bool) preg_match( '/\bsponsored\b/', $l['rel'] );
			$is_aff = $marked || preg_match( '#[?&](tag|affid|aff_id|affiliate|aff|ref|irgwc|clickref|subid)=|utm_medium=(affiliate|aff)|awin1\.com|skimresources|go\.redirectingat|prf\.hn|linksynergy|shareasale|sjv\.io|amzn\.to|pntra\.com|anrdoezrs|dpbolvw|tkqlhce|jdoqocy|kqzyfj|webgains|tradedoubler|partnerize#i', $l['abs'] );
			if ( $is_aff ) {
				$aff++;
				if ( $marked ) {
					$sp++;
				}
			}
		}
		$found = ( $disc ? 'Disclosure: ' . self::q( $disc, 60 ) : 'No disclosure wording' ) . ' · ' . self::plural( $aff, 'affiliate-style link' ) . ' (' . $sp . ' marked rel="sponsored") of ' . self::plural( $out, 'outbound link' );
		if ( ! $aff ) {
			return self::r( $disc ? 'pass' : 'info', $found, $disc ? '' : 'No affiliate links detected. If you earn from links on this page, disclose it near them and use rel="sponsored".' );
		}
		if ( $disc && $sp >= $aff ) {
			return self::r( 'pass', $found, '' );
		}
		if ( $disc || $sp ) {
			return self::r( 'warn', $found, $disc ? 'Mark every paid or affiliate link with rel="sponsored".' : 'Add a visible disclosure near the affiliate links.' );
		}
		return self::r( 'fail', $found, 'Disclose that you earn from these links, near them, and mark them rel="sponsored".' );
	}
}
