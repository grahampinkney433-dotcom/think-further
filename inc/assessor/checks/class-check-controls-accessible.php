<?php
/**
 * URL Assessor check: checks form controls and buttons with accessible names.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Controls_Accessible extends Tf_Assess_Check {

	public $name  = 'Accessible controls';
	public $badge = 'web-standard';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$total = 0;
		$named = 0;
		$fields = $ctx->q( '//input[not(@type="hidden") and not(@type="submit") and not(@type="button") and not(@type="reset") and not(@type="image")]|//select|//textarea' );
		foreach ( $fields as $f ) {
			$total++;
			$id = $f->getAttribute( 'id' );
			if ( $f->getAttribute( 'aria-label' ) || $f->getAttribute( 'aria-labelledby' ) || $f->getAttribute( 'title' )
				|| ( $id && $ctx->q( '//label[@for="' . str_replace( '"', '', $id ) . '"]' )->length )
				|| $ctx->q( 'ancestor::label', $f )->length ) {
				$named++;
			}
		}
		$btotal = 0;
		$bnamed = 0;
		foreach ( $ctx->q( '//button|//input[@type="submit" or @type="button" or @type="image"]|//*[@role="button"]' ) as $b ) {
			$btotal++;
			$name = Tf_Assess_Context::clean( $b->textContent ) . $b->getAttribute( 'aria-label' ) . $b->getAttribute( 'aria-labelledby' ) . $b->getAttribute( 'value' ) . $b->getAttribute( 'title' ) . $b->getAttribute( 'alt' );
			if ( '' === trim( $name ) ) {
				foreach ( $ctx->q( './/img[@alt!=""]|.//*[@aria-label]', $b ) as $x ) {
					$name = 'y';
				}
			}
			if ( '' !== trim( $name ) ) {
				$bnamed++;
			}
		}
		if ( ! $total && ! $btotal ) {
			return self::r( 'info', 'No form controls or buttons in the raw HTML', 'If the controls are built with JavaScript, test them with a keyboard and a screen reader.' );
		}
		$found = $named . ' of ' . self::plural( $total, 'field' ) . ' labelled · ' . $bnamed . ' of ' . self::plural( $btotal, 'button' ) . ' named';
		$all   = $total + $btotal;
		$pct   = ( $named + $bnamed ) / max( 1, $all );
		if ( $pct >= 0.98 ) {
			return self::r( 'pass', $found, 'Names look right; still test the flow with a keyboard.' );
		}
		return self::r( $pct >= 0.8 ? 'warn' : 'fail', $found, 'Give every field a <label> and every button a text name, so people using assistive technology and AI agents can use them.' );
	}
}
