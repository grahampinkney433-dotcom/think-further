<?php
/**
 * URL Assessor check: checks an indexable page with content in the raw HTML.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Indexable extends Tf_Assess_Check {

	public $name  = 'Indexable';
	public $badge = 'google-requirement';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$found = array( 'HTTP ' . $ctx->status() );
		if ( 200 !== $ctx->status() ) {
			return self::r( 'fail', $found[0], 'The page must answer 200 OK to be indexed.' );
		}
		if ( $ctx->is_noindex() ) {
			return self::r( 'fail', 'noindex: ' . $ctx->robots_directives(), 'Remove noindex if you want this page in search and AI answers.' );
		}
		$robots = $ctx->robots();
		if ( $robots ) {
			list( $ok, $rule ) = $robots->check( 'Googlebot', $ctx->robots_path() );
			if ( ! $ok ) {
				return self::r( 'fail', 'Blocked for Googlebot by ' . $rule, 'robots.txt stops Google crawling this URL.' );
			}
			$found[] = 'crawlable in robots.txt';
		} else {
			$found[] = 'robots.txt not readable';
		}
		$found[] = 'no noindex';
		$canon   = $ctx->canonicals();
		$status  = 'pass';
		$msg     = '';
		if ( $canon && ! Tf_Assess_Context::same_url( $canon[0]['abs'], $ctx->url() ) ) {
			$status  = 'warn';
			$found[] = 'canonical points elsewhere';
			$msg     = 'The canonical points to another URL, so this one may not be indexed. ';
		}
		$words   = $ctx->word_count();
		$found[] = self::plural( $words, 'word' ) . ' in the raw HTML';
		if ( $words < 150 ) {
			$status = 'warn';
			$msg   .= 'Little text is in the HTML before JavaScript runs; check the rendered page in Search Console\'s URL Inspection.';
		}
		if ( ! $robots ) {
			$status = 'warn';
			$msg   .= ' We couldn\'t read robots.txt, so crawl access isn\'t confirmed.';
		}
		return self::r( $status, implode( ' · ', $found ), trim( $msg ) );
	}
}
