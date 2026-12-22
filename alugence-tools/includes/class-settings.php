<?php
/**
 * Settings, secrets and the admin screens.
 *
 * @package AlugenceTools
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Alugence_Tools_Settings {

	const OPTION = 'alugence_tools_settings';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_alugence_tools_save', array( __CLASS__, 'save' ) );
		add_action( 'admin_post_alugence_tools_pages', array( __CLASS__, 'create_pages' ) );
	}

	public static function defaults() {
		return array(
			'on_decision'            => 1,
			'on_quote'               => 1,
			'on_adspend'             => 1,
			'cap_quote'              => 5.0,  // US dollars a day.
			'cap_adspend'            => 5.0,
			'limit_quote'            => 3,    // Checks per visitor per day.
			'limit_adspend'          => 1,
			'retention_report_days'  => 30,
			'retention_lead_days'    => 365,
			'notify_email'           => '',
			'turnstile_sitekey'      => '',
			// Model prices are US dollars per million tokens. Check them if you change the model.
			'quote_model'            => 'claude-sonnet-5-5',
			'quote_price_in'         => 2.0,
			'quote_price_out'        => 10.0,
			// Ad spend labels: multiples of the average cost per conversion.
			'ads_test_multiplier'    => 1.5,
			'ads_review_multiplier'  => 2.0,
			// Legal review of the decision checker.
			'legal_approved'         => 0,
			'legal_reviewer'         => '',
			'legal_date'             => '',
			'legal_version'          => '',
		);
	}

	public static function all() {
		$saved = get_option( self::OPTION, array() );
		return array_merge( self::defaults(), is_array( $saved ) ? $saved : array() );
	}

	public static function get( $key ) {
		$all = self::all();
		return isset( $all[ $key ] ) ? $all[ $key ] : null;
	}

	/**
	 * Secrets come from wp-config.php only. Never log or output the return value.
	 */
	public static function secret( $name ) {
		return defined( $name ) ? trim( (string) constant( $name ) ) : '';
	}

	public static function turnstile_sitekey() {
		$constant = self::secret( 'ALUGENCE_TURNSTILE_SITEKEY' );
		return $constant ? $constant : (string) self::get( 'turnstile_sitekey' );
	}

	public static function notify_email() {
		$email = sanitize_email( (string) self::get( 'notify_email' ) );
		if ( ! $email && function_exists( 'tf_option' ) ) {
			$email = sanitize_email( tf_option( 'tf_contact_email' ) );
		}
		return $email ? $email : get_option( 'admin_email' );
	}

	/**
	 * The legal gate opens only when the approval names a reviewer and date and
	 * covers the rules version that is actually running.
	 */
	public static function legal_approved() {
		$s = self::all();
		return $s['legal_approved'] && $s['legal_reviewer'] && $s['legal_date']
			&& Alugence_Decision_Checker::rules_version() === $s['legal_version'];
	}

	public static function menu() {
		add_menu_page( 'Alugence Tools', 'Alugence Tools', 'manage_options', 'alugence-tools', array( __CLASS__, 'render' ), 'dashicons-forms', 58 );
		add_submenu_page( 'alugence-tools', 'Tool settings', 'Settings', 'manage_options', 'alugence-tools', array( __CLASS__, 'render' ) );
		add_submenu_page( 'alugence-tools', 'Tool leads', 'Leads', 'manage_options', 'alugence-tools-leads', array( 'Alugence_Tools_Leads', 'render' ) );
	}

	/**
	 * Clean submitted settings. Separate from save() so it can be tested.
	 */
	public static function sanitize( $in ) {
		$out  = self::defaults();
		$num  = function ( $key, $min, $max ) use ( $in, $out ) {
			$value = isset( $in[ $key ] ) && is_numeric( $in[ $key ] ) ? (float) $in[ $key ] : (float) $out[ $key ];
			return max( $min, min( $max, $value ) );
		};
		$text = function ( $key ) use ( $in ) {
			return isset( $in[ $key ] ) ? sanitize_text_field( (string) $in[ $key ] ) : '';
		};

		foreach ( array( 'on_decision', 'on_quote', 'on_adspend', 'legal_approved' ) as $key ) {
			$out[ $key ] = empty( $in[ $key ] ) ? 0 : 1;
		}
		foreach ( array( 'cap_quote', 'cap_adspend' ) as $key ) {
			$out[ $key ] = round( $num( $key, 0, 1000 ), 2 );
		}
		foreach ( array( 'limit_quote', 'limit_adspend' ) as $key ) {
			$out[ $key ] = (int) $num( $key, 0, 1000 );
		}
		$out['retention_report_days'] = (int) $num( 'retention_report_days', 1, 365 );
		$out['retention_lead_days']   = (int) $num( 'retention_lead_days', 1, 3650 );
		$out['quote_price_in']        = $num( 'quote_price_in', 0.01, 1000 );
		$out['quote_price_out']       = $num( 'quote_price_out', 0.01, 1000 );
		$out['ads_test_multiplier']   = $num( 'ads_test_multiplier', 1, 100 );
		$out['ads_review_multiplier'] = $num( 'ads_review_multiplier', 1, 100 );
		$out['notify_email']          = sanitize_email( $text( 'notify_email' ) );
		$out['turnstile_sitekey']     = $text( 'turnstile_sitekey' );
		$out['legal_reviewer']        = $text( 'legal_reviewer' );
		$out['legal_version']         = $text( 'legal_version' );
		$model                        = preg_replace( '/[^a-z0-9.-]/', '', strtolower( $text( 'quote_model' ) ) );
		$out['quote_model']           = $model ? $model : $out['quote_model'];
		$date                         = $text( 'legal_date' );
		$out['legal_date']            = preg_match( '/^\d{4}-\d{2}-\d{2}$/', $date ) && strtotime( $date ) ? $date : '';
		return $out;
	}

	public static function save() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Not allowed.', '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'alugence_tools_save' );
		$in = isset( $_POST['s'] ) && is_array( $_POST['s'] ) ? wp_unslash( $_POST['s'] ) : array(); // phpcs:ignore WordPress.Security.ValidatedSanitizedInput -- sanitised below.
		update_option( self::OPTION, self::sanitize( $in ), false );
		wp_safe_redirect( admin_url( 'admin.php?page=alugence-tools&saved=1' ) );
		exit;
	}

	public static function create_pages() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Not allowed.', '', array( 'response' => 403 ) );
		}
		check_admin_referer( 'alugence_tools_pages' );
		$made = Alugence_Tools::create_draft_pages();
		wp_safe_redirect( admin_url( 'admin.php?page=alugence-tools&pages=' . (int) $made ) );
		exit;
	}

	public static function render() {
		$s = self::all();
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- display flags only.
		$saved = isset( $_GET['saved'] );
		$pages = isset( $_GET['pages'] ) ? (int) $_GET['pages'] : -1;
		// phpcs:enable
		$field = function ( $key, $label, $type = 'text', $attrs = '', $help = '' ) use ( $s ) {
			printf(
				'<tr><th scope="row"><label for="s-%1$s">%2$s</label></th><td><input id="s-%1$s" name="s[%1$s]" type="%3$s" value="%4$s" class="regular-text" %5$s>%6$s</td></tr>',
				esc_attr( $key ),
				esc_html( $label ),
				esc_attr( $type ),
				esc_attr( $s[ $key ] ),
				$attrs, // phpcs:ignore WordPress.Security.EscapeOutput -- literal strings from this method.
				$help ? '<p class="description">' . esc_html( $help ) . '</p>' : ''
			);
		};
		$check = function ( $key, $label ) use ( $s ) {
			printf(
				'<p><label><input type="checkbox" name="s[%1$s]" value="1" %2$s> %3$s</label></p>',
				esc_attr( $key ),
				checked( $s[ $key ], 1, false ),
				esc_html( $label )
			);
		};
		?>
		<div class="wrap">
			<h1>Alugence Tools</h1>
			<?php if ( $saved ) : ?>
				<div class="notice notice-success"><p>Settings saved. If the site uses page caching, clear the cache so the tool pages update.</p></div>
			<?php endif; ?>
			<?php if ( $pages >= 0 ) : ?>
				<div class="notice notice-success"><p><?php echo esc_html( $pages ? $pages . ' draft page(s) created. Review them under Pages.' : 'All tool pages already exist. Nothing was changed.' ); ?></p></div>
			<?php endif; ?>

			<h2>Status</h2>
			<table class="widefat striped" style="max-width:60rem">
				<thead><tr><th scope="col">Tool</th><th scope="col">Visitors can use it?</th><th scope="col">Spent today</th><th scope="col">Reserved now</th><th scope="col">Daily cap</th></tr></thead>
				<tbody>
				<?php foreach ( Alugence_Tools::registry() as $slug => $tool ) : ?>
					<?php
					$reason = Alugence_Tools::unavailable_reason( $slug );
					$paid   = ! empty( $tool['paid'] );
					$today  = $paid ? Alugence_Tools_Limits::today( $slug ) : null;
					?>
					<tr>
						<td><?php echo esc_html( $tool['title'] ); ?></td>
						<td><?php echo esc_html( $reason ? 'No: ' . Alugence_Tools::reason_text( $reason ) : 'Yes' ); ?></td>
						<td><?php echo esc_html( $paid ? '$' . number_format( $today['spent'] / 1e6, 4 ) : 'Free to run' ); ?></td>
						<td><?php echo esc_html( $paid ? '$' . number_format( $today['reserved'] / 1e6, 4 ) : '-' ); ?></td>
						<td><?php echo esc_html( $paid ? '$' . number_format( $s[ 'cap_' . $tool['key'] ], 2 ) : '-' ); ?></td>
					</tr>
				<?php endforeach; ?>
				</tbody>
			</table>
			<p>Keys in <code>wp-config.php</code>:
				<?php foreach ( array( 'ALUGENCE_ANTHROPIC_KEY', 'ALUGENCE_DATAFORSEO_LOGIN', 'ALUGENCE_DATAFORSEO_PASSWORD', 'ALUGENCE_TURNSTILE_SECRET' ) as $name ) : ?>
					<br><code><?php echo esc_html( $name ); ?></code>: <?php echo self::secret( $name ) ? 'set' : '<strong>missing</strong>'; ?>
				<?php endforeach; ?>
			</p>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="alugence_tools_pages">
				<?php wp_nonce_field( 'alugence_tools_pages' ); ?>
				<p><button class="button">Create missing tool pages as drafts</button></p>
			</form>

			<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
				<input type="hidden" name="action" value="alugence_tools_save">
				<?php wp_nonce_field( 'alugence_tools_save' ); ?>

				<h2>Switch tools on or off</h2>
				<?php
				$check( 'on_decision', 'Automated decision checker' );
				$check( 'on_quote', 'AI quote checker' );
				$check( 'on_adspend', 'AI Overview ad spend checker' );
				?>

				<h2>Legal review: automated decision checker</h2>
				<p>The tool stays hidden and <code>noindex</code> until a UK data protection solicitor has approved the questions, logic, wording and notice template. Current rules version: <strong><?php echo esc_html( Alugence_Decision_Checker::rules_version() ); ?></strong>. If the rules change, this approval lapses.</p>
				<?php $check( 'legal_approved', 'Approved by the solicitor named below' ); ?>
				<table class="form-table" role="presentation">
					<?php
					$field( 'legal_reviewer', 'Reviewer (name and firm)' );
					$field( 'legal_date', 'Date reviewed', 'date' );
					$field( 'legal_version', 'Rules version reviewed', 'text', '', 'Must match the current rules version above.' );
					?>
				</table>

				<h2>Limits and spend</h2>
				<table class="form-table" role="presentation">
					<?php
					$field( 'cap_quote', 'Quote checker: daily cap (US$)', 'number', 'min="0" step="0.01"' );
					$field( 'limit_quote', 'Quote checker: checks per visitor per day', 'number', 'min="0" step="1"' );
					$field( 'cap_adspend', 'Ad spend checker: daily cap (US$)', 'number', 'min="0" step="0.01"' );
					$field( 'limit_adspend', 'Ad spend checker: reports per visitor per day', 'number', 'min="0" step="1"' );
					$field( 'turnstile_sitekey', 'Cloudflare Turnstile site key', 'text', '', 'The public key. The secret goes in wp-config.php.' );
					?>
				</table>

				<h2>Data and notifications</h2>
				<table class="form-table" role="presentation">
					<?php
					$field( 'notify_email', 'Send notifications to', 'email', '', 'Leave blank to use ' . ( $s['notify_email'] ? 'the theme contact email' : self::notify_email() ) . '.' );
					$field( 'retention_report_days', 'Keep quote reports for (days)', 'number', 'min="1" max="365" step="1"' );
					$field( 'retention_lead_days', 'Keep leads for (days)', 'number', 'min="1" step="1"' );
					?>
				</table>

				<h2>Advanced</h2>
				<table class="form-table" role="presentation">
					<?php
					$field( 'quote_model', 'Claude model for quotes', 'text', '', 'If you change this, update the two prices below. They drive the spend cap.' );
					$field( 'quote_price_in', 'Input price (US$ per million tokens)', 'number', 'min="0.01" step="0.01"' );
					$field( 'quote_price_out', 'Output price (US$ per million tokens)', 'number', 'min="0.01" step="0.01"' );
					$field( 'ads_test_multiplier', 'Ads: "test" above this multiple of average cost', 'number', 'min="1" step="0.1"' );
					$field( 'ads_review_multiplier', 'Ads: "review first" at this multiple of average cost', 'number', 'min="1" step="0.1"' );
					?>
				</table>
				<?php submit_button( 'Save settings' ); ?>
			</form>
		</div>
		<?php
	}
}
