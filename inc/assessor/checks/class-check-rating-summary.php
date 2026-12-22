<?php
/**
 * URL Assessor check: checks a rating summary on the page and in markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Rating_Summary extends Tf_Assess_Check {

	public $name  = 'Rating summary';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$agg = null;
		foreach ( $ctx->nodes_of( array( 'Product', 'ProductGroup' ) ) as $p ) {
			if ( ! empty( $p['aggregateRating'] ) ) {
				$agg = $p['aggregateRating'];
				break;
			}
		}
		if ( ! $agg ) {
			foreach ( $ctx->nodes_of( array( 'AggregateRating' ) ) as $a ) {
				$agg = $a;
				break;
			}
		}
		$vis   = self::snippet( $ctx, '/\b\d(?:[.,]\d)?\s*(?:\/\s*5|out of 5|stars?)\b|★/u', 40 );
		$count = self::snippet( $ctx, '/\b\d[\d,]*\s+(?:reviews?|ratings?)\b/i', 30 );
		$found = ( $vis ? 'Visible rating: ' . self::q( $vis, 30 ) : 'No visible rating' ) . ( $count ? ' · ' . self::q( $count, 25 ) : '' ) . ' · ' . ( $agg ? 'AggregateRating ' . ( isset( $agg['ratingValue'] ) ? $agg['ratingValue'] : '?' ) . ' from ' . ( isset( $agg['reviewCount'] ) ? $agg['reviewCount'] : ( isset( $agg['ratingCount'] ) ? $agg['ratingCount'] : '?' ) ) : 'no AggregateRating' );
		if ( $vis && $agg ) {
			return self::r( 'pass', $found, 'Check the markup matches the visible numbers.' );
		}
		if ( $vis || $agg ) {
			return self::r( 'warn', $found, $agg ? 'Show the rating and number of reviews on the page, matching the markup.' : 'Add AggregateRating to the Product markup.' );
		}
		return self::r( 'fail', $found, 'Show the average rating and number of reviews, and mark them up.' );
	}
}
