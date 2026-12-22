<?php
/**
 * Database tables.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_DB {

	const TABLES = array( 'usage', 'spend', 'runs', 'leads', 'serp' );

	public static function init() {
		// Plugin updates pushed from Git don't fire the activation hook.
		add_action( 'init', array( __CLASS__, 'maybe_install' ), 1 );
	}

	public static function table( $name ) {
		global $wpdb;
		return $wpdb->prefix . 'alugence_' . $name;
	}

	public static function maybe_install() {
		if ( get_option( 'alugence_tools_db' ) !== ALUGENCE_TOOLS_DB_VERSION ) {
			self::install();
		}
	}

	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$charset = $wpdb->get_charset_collate();

		// Checks used per visitor per day. visitor is a hash with a salt that rotates daily.
		dbDelta( 'CREATE TABLE ' . self::table( 'usage' ) . " (
			day date NOT NULL,
			tool varchar(32) NOT NULL,
			visitor char(64) NOT NULL,
			used smallint unsigned NOT NULL DEFAULT 0,
			PRIMARY KEY  (day,tool,visitor)
		) $charset;" );

		// Spend per tool per day, in millionths of a US dollar.
		dbDelta( 'CREATE TABLE ' . self::table( 'spend' ) . " (
			day date NOT NULL,
			tool varchar(32) NOT NULL,
			reserved bigint NOT NULL DEFAULT 0,
			spent bigint NOT NULL DEFAULT 0,
			notified tinyint NOT NULL DEFAULT 0,
			PRIMARY KEY  (day,tool)
		) $charset;" );

		// Quote checks and ad spend checks in progress. Only a hash of the private token is kept.
		dbDelta( 'CREATE TABLE ' . self::table( 'runs' ) . " (
			id bigint unsigned NOT NULL AUTO_INCREMENT,
			token_hash char(64) NOT NULL,
			tool varchar(32) NOT NULL,
			status varchar(16) NOT NULL,
			error varchar(32) NOT NULL DEFAULT '',
			data longtext NOT NULL,
			result longtext NOT NULL,
			notify text NOT NULL,
			file varchar(255) NOT NULL DEFAULT '',
			reserved bigint NOT NULL DEFAULT 0,
			spend_day date NOT NULL,
			created_at datetime NOT NULL,
			started_at datetime DEFAULT NULL,
			expires_at datetime NOT NULL,
			PRIMARY KEY  (id),
			UNIQUE KEY token_hash (token_hash),
			KEY expires_at (expires_at)
		) $charset;" );

		dbDelta( 'CREATE TABLE ' . self::table( 'leads' ) . " (
			id bigint unsigned NOT NULL AUTO_INCREMENT,
			created_at datetime NOT NULL,
			tool varchar(32) NOT NULL,
			name varchar(190) NOT NULL,
			email varchar(190) NOT NULL,
			company varchar(190) NOT NULL DEFAULT '',
			verdict varchar(64) NOT NULL DEFAULT '',
			details text NOT NULL,
			marketing tinyint NOT NULL DEFAULT 0,
			consent_version varchar(32) NOT NULL,
			PRIMARY KEY  (id),
			KEY created_at (created_at)
		) $charset;" );

		// Search result cache: a keyed hash of the term, never the term itself.
		dbDelta( 'CREATE TABLE ' . self::table( 'serp' ) . " (
			term_hash char(64) NOT NULL,
			device varchar(8) NOT NULL,
			aio tinyint NOT NULL,
			aio_rank smallint DEFAULT NULL,
			ad_rank smallint DEFAULT NULL,
			checked_at datetime NOT NULL,
			PRIMARY KEY  (term_hash,device),
			KEY checked_at (checked_at)
		) $charset;" );

		update_option( 'alugence_tools_db', ALUGENCE_TOOLS_DB_VERSION );
	}

	/** Current UTC time in MySQL format, optionally offset by seconds. */
	public static function now( $offset = 0 ) {
		return gmdate( 'Y-m-d H:i:s', time() + $offset );
	}
}
