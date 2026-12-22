<?php
/**
 * URL Assessor check: checks visible breadcrumbs and BreadcrumbList markup.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Check_Breadcrumbs extends Tf_Assess_Check {

	public $name  = 'Breadcrumbs';
	public $badge = 'google-guidance';

	public function run( DOMXPath $xp, Tf_Assess_Context $ctx ) {
		$vis = $ctx->q( '//nav[contains(translate(@aria-label,"BREADCRUMB","breadcrumb"),"breadcrumb")]|//*[contains(translate(@class,"BREADCRUMB","breadcrumb"),"breadcrumb")]|//*[contains(@itemtype,"BreadcrumbList")]' );
		$links = 0;
		if ( $vis->length ) {
			foreach ( $ctx->q( './/a[@href]', $vis->item( 0 ) ) as $a ) {
				$h = trim( $a->getAttribute( 'href' ) );
				if ( '' !== $h && '#' !== $h[0] ) {
					$links++;
				}
			}
		}
		$schema = $ctx->nodes_of( array( 'BreadcrumbList' ) );
		$items  = 0;
		$rel    = 0;
		if ( $schema ) {
			$list = isset( $schema[0]['itemListElement'] ) ? (array) $schema[0]['itemListElement'] : array();
			$items = count( $list );
			foreach ( $list as $li ) {
				$u = '';
				if ( isset( $li['item'] ) ) {
					$u = is_array( $li['item'] ) ? ( isset( $li['item']['@id'] ) ? $li['item']['@id'] : '' ) : $li['item'];
				}
				if ( '' !== $u && ! preg_match( '#^https?://#i', $u ) ) {
					$rel++;
				}
			}
		}
		$found = ( $vis->length ? 'Visible breadcrumbs with ' . self::plural( $links, 'link' ) : 'No visible breadcrumbs' ) . ' · ' . ( $schema ? 'BreadcrumbList with ' . self::plural( $items, 'item' ) : 'no BreadcrumbList markup' );
		if ( ! $vis->length && ! $schema ) {
			return self::r( 'fail', $found, 'Add breadcrumbs as crawlable links and mark them up with BreadcrumbList.' );
		}
		if ( ! $vis->length || ! $schema || ! $links ) {
			return self::r( 'warn', $found, $schema ? 'Show the breadcrumbs on the page as links, matching the markup.' : 'Add BreadcrumbList markup that matches the visible breadcrumbs.' );
		}
		if ( $rel ) {
			return self::r( 'warn', $found, 'Use absolute URLs for the breadcrumb items in the markup.' );
		}
		return self::r( 'pass', $found, '' );
	}
}
