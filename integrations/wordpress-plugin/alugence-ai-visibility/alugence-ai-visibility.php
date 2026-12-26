<?php
/**
 * Plugin Name:       Alugence AI Visibility
 * Description:       Shows Alugence which visits, orders and enquiries came from AI assistants. Sets no cookies and stores no IP addresses.
 * Version:           1.0.0
 * Requires at least: 6.4
 * Requires PHP:      7.4
 * Author:            Alugence
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       alugence-ai-visibility
 *
 * @package AlugenceAIVisibility
 */

defined( 'ABSPATH' ) || exit;

const ALUGENCE_OPTION = 'alugence_ai_visibility';

/** Settings with their defaults. */
function alugence_settings(): array {
	return wp_parse_args(
		(array) get_option( ALUGENCE_OPTION, array() ),
		array(
			'app'      => 'https://app.alugence.ai',
			'key'      => '',
			'question' => 1,
			'agents'   => 0,
			'log_key'  => '',
		)
	);
}

/** The answers offered for "How did you hear about us?". */
function alugence_answers(): array {
	return array(
		'ChatGPT',
		'Google AI answers',
		'Gemini',
		'Perplexity',
		'Claude',
		'Microsoft Copilot',
		'Another AI assistant',
		__( 'Google search', 'alugence-ai-visibility' ),
		__( 'Social media', 'alugence-ai-visibility' ),
		__( 'A friend or colleague', 'alugence-ai-visibility' ),
		__( 'An advert', 'alugence-ai-visibility' ),
		__( 'Somewhere else', 'alugence-ai-visibility' ),
	);
}

// ---------- the script ----------
add_action(
	'wp_enqueue_scripts',
	function () {
		$s = alugence_settings();
		if ( ! $s['key'] || is_user_logged_in() && current_user_can( 'edit_posts' ) ) {
			return;
		}
		wp_enqueue_script( 'alugence', esc_url_raw( untrailingslashit( $s['app'] ) . '/t.js' ), array(), null, array( 'strategy' => 'async' ) ); // phpcs:ignore WordPress.WP.EnqueuedResourceParameters.MissingVersion
	}
);
add_filter(
	'wp_script_attributes',
	function ( array $attributes ): array {
		if ( 'alugence-js' === ( $attributes['id'] ?? '' ) ) {
			$attributes['data-key'] = alugence_settings()['key'];
			if ( alugence_settings()['agents'] ) {
				$attributes['data-agents'] = 'on';
			}
			// Works with consent plugins that support the WP Consent API.
			if ( function_exists( 'wp_has_consent' ) && wp_has_consent( 'statistics' ) ) {
				$attributes['data-consent'] = 'granted';
			}
		}
		return $attributes;
	}
);

// ---------- WooCommerce checkout ----------
add_filter(
	'woocommerce_checkout_fields',
	function ( array $fields ): array {
		$s = alugence_settings();
		if ( ! $s['key'] ) {
			return $fields;
		}
		$fields['order']['alugence_ref'] = array(
			'type'     => 'hidden',
			'default'  => '',
			'required' => false,
		);
		if ( $s['question'] ) {
			$answers                           = alugence_answers();
			$fields['order']['alugence_heard'] = array(
				'type'     => 'select',
				'label'    => __( 'How did you hear about us?', 'alugence-ai-visibility' ),
				'required' => false,
				'options'  => array( '' => __( 'Choose one', 'alugence-ai-visibility' ) ) + array_combine( $answers, $answers ),
			);
		}
		return $fields;
	}
);
add_action(
	'woocommerce_checkout_create_order',
	function ( $order, array $data ) {
		$ref = isset( $data['alugence_ref'] ) ? sanitize_text_field( $data['alugence_ref'] ) : '';
		if ( preg_match( '/^[\w-]{16,64}$/', $ref ) ) {
			$order->update_meta_data( '_alugence_ref', $ref );
		}
		$heard = isset( $data['alugence_heard'] ) ? sanitize_text_field( $data['alugence_heard'] ) : '';
		if ( in_array( $heard, alugence_answers(), true ) ) {
			$order->update_meta_data( '_alugence_heard', $heard );
		}
	},
	10,
	2
);
// The block checkout has no hidden fields, so those shops ask the question on the thank-you page.
add_action(
	'woocommerce_thankyou',
	function ( $order_id ) {
		$s     = alugence_settings();
		$order = wc_get_order( $order_id );
		if ( ! $s['key'] || ! $s['question'] || ! $order || $order->get_meta( '_alugence_heard' ) ) {
			return;
		}
		printf( '<div data-alugence-question data-kind="order" data-record="%s"></div>', esc_attr( (string) $order_id ) );
	}
);

/** [alugence_question] asks the question anywhere, such as an enquiry thank-you page. */
add_shortcode(
	'alugence_question',
	function ( $atts ): string {
		$a = shortcode_atts(
			array(
				'kind'   => 'lead',
				'record' => '',
			),
			$atts
		);
		return sprintf( '<div data-alugence-question data-kind="%s" data-record="%s"></div>', esc_attr( $a['kind'] ), esc_attr( $a['record'] ) );
	}
);

// ---------- settings ----------
add_action(
	'admin_init',
	function () {
		register_setting(
			ALUGENCE_OPTION,
			ALUGENCE_OPTION,
			array(
				'sanitize_callback' => function ( $in ): array {
					$in  = (array) $in;
					$app = esc_url_raw( trim( (string) ( $in['app'] ?? '' ) ), array( 'https', 'http' ) );
					return array(
						'app'      => $app ? untrailingslashit( $app ) : 'https://app.alugence.ai',
						'key'      => preg_match( '/^pk_[a-f0-9]{32}$/', (string) ( $in['key'] ?? '' ) ) ? $in['key'] : '',
						'question' => empty( $in['question'] ) ? 0 : 1,
						'agents'   => empty( $in['agents'] ) ? 0 : 1,
						'log_key'  => sanitize_text_field( (string) ( $in['log_key'] ?? '' ) ),
					);
				},
			)
		);
	}
);
add_action(
	'admin_menu',
	function () {
		add_options_page( 'Alugence AI Visibility', 'Alugence', 'manage_options', 'alugence', 'alugence_settings_page' );
	}
);
/** One short settings page. */
function alugence_settings_page(): void {
	if ( ! current_user_can( 'manage_options' ) ) {
		return;
	}
	$s     = alugence_settings();
	$field = fn( string $k ): string => ALUGENCE_OPTION . '[' . $k . ']';
	?>
	<div class="wrap">
		<h1>Alugence AI Visibility</h1>
		<p><?php esc_html_e( 'Copy your keys from Settings, Connections in the app. Nothing is sent until you add a key.', 'alugence-ai-visibility' ); ?></p>
		<form method="post" action="options.php">
			<?php settings_fields( ALUGENCE_OPTION ); ?>
			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><label for="alugence-key"><?php esc_html_e( 'Website key', 'alugence-ai-visibility' ); ?></label></th>
					<td><input id="alugence-key" class="regular-text" name="<?php echo esc_attr( $field( 'key' ) ); ?>" value="<?php echo esc_attr( $s['key'] ); ?>" placeholder="pk_…"></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'Question', 'alugence-ai-visibility' ); ?></th>
					<td><label><input type="checkbox" name="<?php echo esc_attr( $field( 'question' ) ); ?>" value="1" <?php checked( $s['question'] ); ?>> <?php esc_html_e( 'Ask “How did you hear about us?” at checkout', 'alugence-ai-visibility' ); ?></label></td>
				</tr>
				<tr>
					<th scope="row"><?php esc_html_e( 'AI agents', 'alugence-ai-visibility' ); ?></th>
					<td><label><input type="checkbox" name="<?php echo esc_attr( $field( 'agents' ) ); ?>" value="1" <?php checked( $s['agents'] ); ?>> <?php esc_html_e( 'Count visits that behave like an AI agent using a browser. Switch it on in the app too, under Site, AI crawler visits.', 'alugence-ai-visibility' ); ?></label></td>
				</tr>
				<tr>
					<th scope="row"><label for="alugence-log"><?php esc_html_e( 'Bot log key (optional)', 'alugence-ai-visibility' ); ?></label></th>
					<td>
						<input id="alugence-log" type="password" autocomplete="off" class="regular-text" name="<?php echo esc_attr( $field( 'log_key' ) ); ?>" value="<?php echo esc_attr( $s['log_key'] ); ?>">
						<p class="description"><?php esc_html_e( 'Reports which AI crawlers read your pages. Only visits from bots are sent, never your visitors.', 'alugence-ai-visibility' ); ?></p>
					</td>
				</tr>
				<tr>
					<th scope="row"><label for="alugence-app"><?php esc_html_e( 'App address', 'alugence-ai-visibility' ); ?></label></th>
					<td><input id="alugence-app" class="regular-text" name="<?php echo esc_attr( $field( 'app' ) ); ?>" value="<?php echo esc_attr( $s['app'] ); ?>"></td>
				</tr>
			</table>
			<?php submit_button(); ?>
		</form>
	</div>
	<?php
}

// ---------- which AI crawlers read the site ----------
const ALUGENCE_BOTS = '/(GPTBot|OAI-SearchBot|ChatGPT-User|PerplexityBot|Perplexity-User|ClaudeBot|Claude-User|Claude-SearchBot|Google-Extended|GoogleOther|Googlebot|bingbot|Applebot|Amazonbot|meta-externalagent|meta-externalfetcher|Bytespider|CCBot|MistralAI-User|DuckAssistBot|YouBot|cohere-ai|DeepSeekBot|PetalBot)/i';
add_action(
	'shutdown',
	function () {
		$s  = alugence_settings();
		$ua = isset( $_SERVER['HTTP_USER_AGENT'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) ) : '';
		if ( ! $s['log_key'] || ! preg_match( ALUGENCE_BOTS, $ua ) || is_admin() ) {
			return;
		}
		$queue   = (array) get_option( 'alugence_bot_queue', array() );
		$queue[] = array(
			'time'       => gmdate( 'c' ),
			'user_agent' => substr( $ua, 0, 300 ),
			'ip'         => isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '', // A crawler's address, needed to check it is genuine. It is not kept.
			'path'       => isset( $_SERVER['REQUEST_URI'] ) ? substr( strtok( esc_url_raw( wp_unslash( $_SERVER['REQUEST_URI'] ) ), '?' ), 0, 500 ) : '/',
			'status'     => http_response_code(),
		);
		if ( count( $queue ) > 500 ) {
			$queue = array_slice( $queue, -500 );
		}
		update_option( 'alugence_bot_queue', $queue, false );
		if ( ! wp_next_scheduled( 'alugence_send_bots' ) ) {
			wp_schedule_single_event( time() + 300, 'alugence_send_bots' );
		}
	}
);
add_action(
	'alugence_send_bots',
	function () {
		$s     = alugence_settings();
		$queue = (array) get_option( 'alugence_bot_queue', array() );
		if ( ! $s['log_key'] || ! $queue ) {
			return;
		}
		$sent = wp_remote_post(
			untrailingslashit( $s['app'] ) . '/api/logs',
			array(
				'timeout' => 15,
				'headers' => array(
					'Content-Type'  => 'application/json',
					'Authorization' => 'Bearer ' . $s['log_key'],
				),
				'body'    => wp_json_encode( $queue ),
			)
		);
		if ( ! is_wp_error( $sent ) && wp_remote_retrieve_response_code( $sent ) < 300 ) {
			update_option( 'alugence_bot_queue', array(), false );
		}
	}
);

register_deactivation_hook(
	__FILE__,
	function () {
		delete_option( 'alugence_bot_queue' );
		wp_clear_scheduled_hook( 'alugence_send_bots' );
	}
);
