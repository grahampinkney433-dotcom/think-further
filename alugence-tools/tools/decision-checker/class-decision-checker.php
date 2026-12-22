<?php
/**
 * Automated decision checker: server side. The questions run entirely in the
 * browser; this only supplies wording and builds the emailed copy from codes.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Decision_Checker {

	private static $content = null;

	public static function content() {
		if ( null === self::$content ) {
			self::$content = json_decode( file_get_contents( __DIR__ . '/content.json' ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions
		}
		return self::$content;
	}

	/**
	 * Version a reviewer signs off. Includes a fingerprint of the rules and wording,
	 * so any change to either lapses the approval, even if nobody bumps the number.
	 */
	public static function rules_version() {
		static $version = null;
		if ( null === $version ) {
			$raw = '';
			foreach ( array( 'rules.js', 'content.json' ) as $file ) {
				$raw .= str_replace( "\r\n", "\n", file_get_contents( __DIR__ . '/' . $file ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions
			}
			$version = self::content()['version'] . '-' . substr( hash( 'sha256', $raw ), 0, 8 );
		}
		return $version;
	}

	public static function config() {
		$date = (string) Alugence_Tools_Settings::get( 'legal_date' );
		return array(
			'content'  => self::content(),
			'reviewed' => Alugence_Tools_Settings::legal_approved() ? date_i18n( 'j F Y', strtotime( $date ) ) : '',
		);
	}

	/** Accept only known codes. Raw answers are never sent. */
	public static function lead( WP_REST_Request $request ) {
		if ( Alugence_Tools::unavailable_reason( 'decision-checker' ) ) {
			return Alugence_Tools_Rest::error( 'unavailable', "This tool isn't available right now.", 503 );
		}
		$content = self::content();
		$verdict = (string) $request->get_param( 'verdict' );
		if ( ! isset( $content['verdicts'][ $verdict ] ) ) {
			return Alugence_Tools_Rest::error( 'verdict', 'Please run the check again.', 422 );
		}
		$known   = function ( $param, $list ) use ( $request ) {
			$given = array_filter( (array) $request->get_param( $param ), 'is_string' );
			return array_values( array_intersect( array_keys( $list ), $given ) );
		};
		$stops   = $known( 'stops', $content['stops'] );
		$actions = $known( 'actions', $content['actions'] );

		$body = "Here's your copy of the automated decision check.\n\n" . $content['verdicts'][ $verdict ]['heading'] . "\n" . $content['verdicts'][ $verdict ]['reason'] . "\n";
		foreach ( $stops as $code ) {
			$body .= "\nSTOP: " . $content['stops'][ $code ] . "\n";
		}
		if ( $actions ) {
			$body .= "\nWhat to do next:\n";
			foreach ( $actions as $i => $code ) {
				$body .= "\n" . ( $i + 1 ) . '. ' . $content['actions'][ $code ][0] . "\n   " . $content['actions'][ $code ][1] . "\n";
			}
		}
		$body .= "\n" . $content['disclaimer'];

		return array(
			'verdict' => $verdict,
			'details' => array_merge( $stops, $actions ),
			'subject' => 'Your automated decision check',
			'body'    => $body,
		);
	}
}
