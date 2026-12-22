<?php
/**
 * Runs when the plugin is deleted. Leads are kept on purpose, so removing the
 * plugin can't destroy customer records by accident.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;
foreach ( array( 'usage', 'spend', 'runs', 'serp' ) as $alugence_table ) {
	$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}alugence_$alugence_table" ); // phpcs:ignore WordPress.DB
}
$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE 'alugence\\_salt\\_%'" ); // phpcs:ignore WordPress.DB
delete_option( 'alugence_tools_db' );
wp_clear_scheduled_hook( 'alugence_tools_purge' );
