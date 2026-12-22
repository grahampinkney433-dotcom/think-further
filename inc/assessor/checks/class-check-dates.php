<?php
/**
 * URL Assessor check: checks visible published and updated dates.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Dates extends Tf_Assess_Check {

	public $name    = 'Published and updated dates';
	public $badge   = 'google-guidance';
	public $need_tz = false;

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$times = array();
		foreach ( $ctx->q( '//time[@datetime]' ) as $t ) {
			$times[] = trim( $t->getAttribute( 'datetime' ) );
		}
		$pub = '';
		$mod = '';
		foreach ( $ctx->nodes() as $n ) {
			if ( ! $pub && ! empty( $n['datePublished'] ) && is_string( $n['datePublished'] ) ) {
				$pub = $n['datePublished'];
			}
			if ( ! $mod && ! empty( $n['dateModified'] ) && is_string( $n['dateModified'] ) ) {
				$mod = $n['dateModified'];
			}
		}
		$pub = $pub ? $pub : (string) $ctx->meta( 'article:published_time' );
		$mod = $mod ? $mod : (string) $ctx->meta( 'article:modified_time' );
		$date_re = '(\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+\d{4}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}-\d{2}-\d{2})';
		// A labelled date anywhere, or any full date near the top of the text (where bylines sit).
		$visible = $times || self::text_has( $ctx, '/\b(published|updated|posted|last (?:updated|reviewed))\b[^.]{0,40}\b' . $date_re . '/i' )
			|| preg_match( '/\b' . $date_re . '/i', substr( $ctx->text(), 0, 4000 ) );
		$found = ( $visible ? 'Visible date' . ( $times ? ' (' . self::plural( count( $times ), '<time> element' ) . ')' : '' ) : 'No visible date' ) . ' · datePublished ' . ( $pub ? $pub : 'missing' ) . ' · dateModified ' . ( $mod ? $mod : 'missing' );
		if ( ! $visible && ! $pub ) {
			return self::r( 'fail', $found, 'Show when it was published and updated, and add datePublished and dateModified to the markup.' );
		}
		if ( ! $visible || ! $pub || ! $mod ) {
			return self::r( 'warn', $found, ! $visible ? 'Show the dates on the page, not only in markup.' : 'Add datePublished and dateModified to the markup.' );
		}
		if ( $this->need_tz ) {
			$tz = '/(Z|[+-]\d{2}:?\d{2})$/';
			if ( ! preg_match( $tz, $pub ) || ! preg_match( $tz, $mod ) ) {
				return self::r( 'warn', $found, 'Include the time and time zone (for example 2026-12-10T09:14:00+00:00) for news.' );
			}
		}
		return self::r( 'pass', $found, '' );
	}
}
