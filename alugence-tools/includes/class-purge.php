<?php
/**
 * Hourly clean-up: uploads, expired reports, old leads, hashes and cached results.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_Purge {

	const HOOK = 'alugence_tools_purge';

	public static function init() {
		add_action( self::HOOK, array( __CLASS__, 'run' ) );
		add_action(
			'init',
			function () {
				if ( ! wp_next_scheduled( self::HOOK ) ) {
					wp_schedule_event( time() + 300, 'hourly', self::HOOK );
				}
			}
		);
	}

	public static function deactivate() {
		wp_clear_scheduled_hook( self::HOOK );
	}

	public static function run() {
		global $wpdb;
		$runs = Alugence_Tools_DB::table( 'runs' );
		// phpcs:disable WordPress.DB

		// Quote jobs that never finished within the hour.
		$stuck = $wpdb->get_col( $wpdb->prepare( "SELECT id FROM $runs WHERE tool = 'quote-checker' AND status IN ('queued','running') AND created_at < %s", Alugence_Tools_DB::now( -HOUR_IN_SECONDS ) ) );
		foreach ( $stuck as $id ) {
			Alugence_Quote_Checker::fail( (int) $id, 'stuck' );
		}
		Alugence_Quote_Documents::sweep( HOUR_IN_SECONDS );

		// Expired runs. Release anything an abandoned ad spend check still had reserved.
		foreach ( $wpdb->get_results( $wpdb->prepare( "SELECT id, tool, spend_day, reserved FROM $runs WHERE expires_at < %s AND reserved > 0", Alugence_Tools_DB::now() ) ) as $row ) {
			if ( $wpdb->query( $wpdb->prepare( "UPDATE $runs SET reserved = 0 WHERE id = %d AND reserved = %d", $row->id, $row->reserved ) ) ) {
				Alugence_Tools_Limits::settle( $row->tool, $row->spend_day, $row->reserved, 0 );
			}
		}
		$wpdb->query( $wpdb->prepare( "DELETE FROM $runs WHERE expires_at < %s", Alugence_Tools_DB::now() ) );

		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Alugence_Tools_DB::table( 'serp' ) . ' WHERE checked_at < %s', Alugence_Tools_DB::now( -7 * DAY_IN_SECONDS ) ) );
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Alugence_Tools_DB::table( 'leads' ) . ' WHERE created_at < %s', Alugence_Tools_DB::now( -DAY_IN_SECONDS * (int) Alugence_Tools_Settings::get( 'retention_lead_days' ) ) ) );
		$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Alugence_Tools_DB::table( 'usage' ) . ' WHERE day < %s', Alugence_Tools_Limits::day() ) );
		$wpdb->query( $wpdb->prepare( "DELETE FROM {$wpdb->options} WHERE option_name LIKE %s AND option_name < %s", $wpdb->esc_like( 'alugence_salt_' ) . '%', 'alugence_salt_' . Alugence_Tools_Limits::day() ) );
		// phpcs:enable
	}
}
