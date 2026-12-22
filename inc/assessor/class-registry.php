<?php
/**
 * URL Assessor: loads the check library and runs it for a page type.
 *
 * Scoring (explained on the results page): each scored item is weighted by its
 * badge. For labels that's the label's main badge from the examples data; for
 * technical checks it's the check's own badge. pass = 1, warn = 0.5, fail = 0.
 * manual, info and error results are listed but not scored.
 *
 * @package ThinkFurther
 */

if ( ! defined( 'ABSPATH' ) && ! defined( 'TF_ASSESS_TESTING' ) ) {
	exit;
}

class Tf_Assess_Registry {

	/** @var Tf_Assess_Check[] */
	private static $checks = null;

	/** Technical checks run on every page, unless a label on the page already uses them. */
	const TECHNICAL = array( 'https-status', 'robots-meta', 'canonical', 'html-lang', 'hreflang', 'og-twitter', 'jsonld-valid', 'images', 'internal-links', 'raw-html-content', 'robots-ai', 'sitemap-contains', 'llms-txt', 'performance-basics' );

	public static function weights() {
		return array(
			'google-requirement' => 3,
			'web-standard'       => 2,
			'law-regulation'     => 2,
			'google-guidance'    => 2,
			'practice'           => 1,
			'mixed-evidence'     => 0.5,
		);
	}

	public static function dir() {
		return __DIR__ . '/checks';
	}

	/** @return Tf_Assess_Check[] id => check */
	public static function all() {
		if ( null !== self::$checks ) {
			return self::$checks;
		}
		self::$checks = array();
		$files        = glob( self::dir() . '/class-check-*.php' );
		sort( $files );
		foreach ( $files as $file ) {
			require_once $file;
		}
		foreach ( $files as $file ) {
			$id    = substr( basename( $file, '.php' ), strlen( 'class-check-' ) );
			$class = 'Tf_Assess_Check_' . str_replace( ' ', '_', ucwords( str_replace( '-', ' ', $id ) ) );
			if ( class_exists( $class ) ) {
				$check     = new $class();
				$check->id = $id;
				self::$checks[ $id ] = $check;
			}
		}
		return self::$checks;
	}

	public static function get( $id ) {
		$all = self::all();
		return isset( $all[ $id ] ) ? $all[ $id ] : null;
	}

	/**
	 * Run every label of an examples page plus the technical checks.
	 *
	 * @param Tf_Assess_Context $ctx  Context for the fetched page.
	 * @param array             $page Examples page data (labels[] with check_id, badge, checks[] …).
	 * @return array Report.
	 */
	public static function run( Tf_Assess_Context $ctx, array $page ) {
		$weights = self::weights();
		$items   = array();
		$used    = array();
		foreach ( $page['labels'] as $l ) {
			$res = null;
			if ( ! empty( $l['assessable'] ) && ! empty( $l['check_id'] ) ) {
				$check = self::get( $l['check_id'] );
				if ( $check ) {
					$res          = self::safe_run( $check, $ctx );
					$used[ $l['check_id'] ] = true;
				}
			}
			if ( ! $res ) {
				$res = array(
					'status'  => 'manual',
					'found'   => '',
					'message' => 'This needs a person to check. Use the steps below.',
				);
			}
			$items[] = array(
				'kind'     => 'label',
				'number'   => (int) $l['number'],
				'element'  => $l['element'],
				'badge'    => $l['badge'],
				'check_id' => ! empty( $l['assessable'] ) ? $l['check_id'] : null,
				'status'   => $res['status'],
				'found'    => $res['found'],
				'message'  => $res['message'],
				'steps'    => 'manual' === $res['status'] ? array_values( array_filter( array( $l['how'] ) ) ) : array(),
				'checks'   => isset( $l['checks'] ) ? $l['checks'] : array(),
			);
		}
		foreach ( self::TECHNICAL as $id ) {
			if ( isset( $used[ $id ] ) ) {
				continue;
			}
			$check = self::get( $id );
			if ( ! $check || ! $check->applies( $ctx ) ) {
				continue;
			}
			$res     = self::safe_run( $check, $ctx );
			$items[] = array(
				'kind'     => 'technical',
				'number'   => 0,
				'element'  => $check->name,
				'badge'    => $check->badge,
				'check_id' => $id,
				'status'   => $res['status'],
				'found'    => $res['found'],
				'message'  => $res['message'],
				'steps'    => array(),
				'checks'   => array(),
			);
		}

		$counts = array( 'pass' => 0, 'warn' => 0, 'fail' => 0, 'manual' => 0, 'info' => 0, 'error' => 0 );
		$num    = 0;
		$den    = 0;
		$points = array( 'pass' => 1, 'warn' => 0.5, 'fail' => 0 );
		foreach ( $items as $it ) {
			$counts[ $it['status'] ] = isset( $counts[ $it['status'] ] ) ? $counts[ $it['status'] ] + 1 : 1;
			if ( isset( $points[ $it['status'] ] ) ) {
				$w    = isset( $weights[ $it['badge'] ] ) ? $weights[ $it['badge'] ] : 1;
				$num += $w * $points[ $it['status'] ];
				$den += $w;
			}
		}
		return array(
			'score'  => $den > 0 ? (int) round( $num / $den * 100 ) : null,
			'counts' => $counts,
			'items'  => $items,
		);
	}

	/** A failing check must never break the whole report. */
	private static function safe_run( Tf_Assess_Check $check, Tf_Assess_Context $ctx ) {
		try {
			$res = $check->run( $ctx->xp, $ctx );
		} catch ( Throwable $e ) {
			return array( 'status' => 'error', 'found' => '', 'message' => 'This check could not run on your page.' );
		}
		return $res + array( 'status' => 'error', 'found' => '', 'message' => '' );
	}
}
