<?php
/**
 * URL Assessor check: checks image alt text, dimensions, lazy-loading and formats.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Images extends Tf_Assess_Check {

	public $name  = 'Images';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$imgs = $ctx->q( '//body//img' );
		$n    = $imgs->length;
		if ( ! $n ) {
			return self::r( 'warn', 'No <img> elements in the raw HTML', 'Images added only by JavaScript or CSS backgrounds are hard for search engines to find. Use <img> with alt text.' );
		}
		$alt = 0;
		$dim = 0;
		$lazy_late = 0;
		$late = 0;
		$modern = 0;
		$i = 0;
		foreach ( $imgs as $img ) {
			$i++;
			if ( $img->hasAttribute( 'alt' ) ) {
				$alt++;
			}
			if ( $img->getAttribute( 'width' ) && $img->getAttribute( 'height' ) ) {
				$dim++;
			}
			if ( $i > 3 ) {
				$late++;
				if ( 'lazy' === strtolower( $img->getAttribute( 'loading' ) ) ) {
					$lazy_late++;
				}
			}
			$src = strtolower( $img->getAttribute( 'src' ) . ' ' . $img->getAttribute( 'srcset' ) );
			$pic = $img->parentNode && 'picture' === strtolower( $img->parentNode->nodeName ) ? $ctx->q( './source[@type="image/avif" or @type="image/webp"]', $img->parentNode )->length : 0;
			if ( $pic || preg_match( '/\.(webp|avif)(\?|\s|$)|format=(webp|avif)|fm=(webp|avif)|auto=format/', $src ) ) {
				$modern++;
			}
		}
		$pa    = round( $alt / $n * 100 );
		$pd    = round( $dim / $n * 100 );
		$found = self::plural( $n, 'image' ) . ' · alt on ' . $pa . '% · width and height on ' . $pd . '%' . ( $late ? ' · lazy-loaded ' . $lazy_late . ' of ' . $late . ' below the first three' : '' ) . ' · WebP/AVIF ' . $modern . ' of ' . $n;
		$issues = array();
		if ( $pa < 100 ) {
			$issues[] = 'give every image an alt attribute (alt="" for decorative ones)';
		}
		if ( $pd < 80 ) {
			$issues[] = 'set width and height to avoid layout shift';
		}
		if ( $late && $lazy_late < $late / 2 ) {
			$issues[] = 'lazy-load images further down the page';
		}
		if ( $modern < $n / 2 ) {
			$issues[] = 'consider WebP or AVIF';
		}
		if ( $pa < 50 ) {
			return self::r( 'fail', $found, ucfirst( implode( '; ', $issues ) ) . '.' );
		}
		if ( $pa < 90 || $pd < 80 ) {
			return self::r( 'warn', $found, ucfirst( implode( '; ', $issues ) ) . '.' );
		}
		return self::r( 'pass', $found, $issues ? ucfirst( implode( '; ', $issues ) ) . '.' : '' );
	}
}
