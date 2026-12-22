<?php
/**
 * Plugin Name:       Alugence Tools
 * Description:       Free tools for alugence.ai: automated decision checker, AI quote checker and AI Overview ad spend checker.
 * Version:           1.0.0
 * Requires at least: 6.5
 * Requires PHP:      7.4
 * Author:            Alugence
 * License:           GPL-3.0-or-later
 * Text Domain:       alugence-tools
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'ALUGENCE_TOOLS_VERSION', '1.0.0' );
define( 'ALUGENCE_TOOLS_DB_VERSION', '1' );
define( 'ALUGENCE_TOOLS_FILE', __FILE__ );
define( 'ALUGENCE_TOOLS_DIR', __DIR__ . '/' );

// Action Scheduler registers itself and defers to a newer copy if another plugin ships one.
require_once ALUGENCE_TOOLS_DIR . 'vendor/action-scheduler/action-scheduler.php';

require_once ALUGENCE_TOOLS_DIR . 'includes/class-db.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-settings.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-tools.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-limits.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-rest.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-leads.php';
require_once ALUGENCE_TOOLS_DIR . 'includes/class-purge.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/decision-checker/class-decision-checker.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/quote-checker/class-quote-scoring.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/quote-checker/class-quote-documents.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/quote-checker/class-quote-claude.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/quote-checker/class-quote-checker.php';
require_once ALUGENCE_TOOLS_DIR . 'tools/ad-spend-checker/class-ad-spend-checker.php';

Alugence_Tools_DB::init();
Alugence_Tools_Settings::init();
Alugence_Tools::init();
Alugence_Tools_Rest::init();
Alugence_Tools_Leads::init();
Alugence_Tools_Purge::init();
Alugence_Quote_Checker::init();
Alugence_Ad_Spend_Checker::init();

register_activation_hook( __FILE__, array( 'Alugence_Tools_DB', 'install' ) );
register_deactivation_hook( __FILE__, array( 'Alugence_Tools_Purge', 'deactivate' ) );

/**
 * Tools a visitor can use right now, as slug => [ title, summary, url ].
 * The theme uses this so it never links to a draft, gated or switched-off tool.
 *
 * @param string $path Optional site path; limits the list to tools promoted on that page.
 * @return array
 */
function alugence_tools_live( $path = '' ) {
	return Alugence_Tools::live( $path );
}
